// Puts the engine together: the catalogue, a plugin's code, and the remixes in the person's home.

import { join, posix } from "node:path";
import type { Catalogue } from "./catalogue.ts";
import { Code } from "./code.ts";
import { type Engine, Problem } from "./engine.ts";
import { isObject, jsonOf, licenceOf, oneLine } from "./inspect.ts";
import { Remixes } from "./remixes.ts";
import { gained, touchesOf } from "./touches.ts";

/** `origin` is another place than GitHub to fetch from, for tests. */
export function engineOf({
	home,
	catalogue,
	origin,
}: {
	home: string;
	catalogue: Pick<Catalogue, "start" | "list" | "find" | "have" | "entry" | "pictures">;
	origin?: string;
}): Engine {
	const code = new Code({ home, origin });
	const remixes = new Remixes(home, code);
	const entryOf = async (key: string) => {
		const entry = await catalogue.entry(key);
		if (entry === undefined) throw new Problem("This plugin isn't on the list.");
		return entry;
	};
	return {
		start: () => catalogue.start(),
		find: (text) => catalogue.find(text),
		list: (name, from) => catalogue.list(name, from),
		have: (sources) => catalogue.have(sources),
		changes: async (key, from) => {
			const { repo, path } = await entryOf(key);
			// The newer one first: where the older is gone from GitHub, that is what is said.
			const [now, then] = [await code.fetch({ repo, path }), await code.fetch({ repo, path }, from)];
			const [to, was] = await Promise.all(
				[now, then].map(async ({ top, folder }) => ({
					version: word((await jsonOf(join(folder, "plugin.json")))?.version, 64),
					found: await touchesOf(top, folder),
				})),
			);
			return {
				changed: now.commit !== from && (await code.diff({ repo, path: now.path }, from, now.commit)) !== "",
				from: was?.version ?? "",
				to: to?.version ?? "",
				commit: now.commit,
				more: was && to ? gained(was.found, to.found) : [],
			};
		},
		pictures: (keys) => catalogue.pictures(keys),
		plugin: async (key) => {
			const { row, repo, path, oneStep } = await entryOf(key);
			const read = await code.fetch({ repo, path });
			const { top, folder, commit } = read;
			const [manifest = {}, licence, { touches }] = await Promise.all([
				jsonOf(join(folder, "plugin.json")),
				licenceOf(top, folder),
				touchesOf(top, folder),
			]);
			const requires = Array.isArray(manifest.requires) ? manifest.requires : [];
			const at = read.path === "" ? "" : `/${read.path.split("/").map(encodeURIComponent).join("/")}`;
			return {
				row: { ...row, licence: licence.name },
				about: word(manifest.description, 2_000),
				name: word(manifest.name, 128),
				version: word(manifest.version, 64),
				source: `https://github.com/${repo}/tree/${commit}${at}`,
				commit,
				// At the very commit read. Pi refuses a repository with links in it: then it gets the folder.
				install:
					oneStep && !read.links && (await isAlone(top, read.path)) ? `git:github.com/${repo}@${commit}` : null,
				mayCopy: licence.mayCopy,
				requires: requires
					.filter((name) => typeof name === "string" && /^[a-z][a-z\d.-]{0,127}$/u.test(name))
					.slice(0, 50),
				touches,
			};
		},
		download: async (key, commit) => {
			const { repo, path } = await entryOf(key);
			return code.download({ repo, path }, commit);
		},
		remix: async (key, wish) => remixes.remix(await entryOf(key), wish),
		mine: () => remixes.mine(),
		news: (name) => remixes.news(name),
	};
}

const word = (value: unknown, max: number): string => (typeof value === "string" ? oneLine(value, max) : "");

/** Whether Pi finds the plugin at `path` in the repository, and no other. */
async function isAlone(top: string, path: string): Promise<boolean> {
	const chord = (await jsonOf(join(top, "package.json")))?.chord;
	const listed = isObject(chord) ? chord.plugins : undefined;
	if (listed === undefined) return path === "";
	if (!Array.isArray(listed) || listed.length !== 1) return false;
	return posix.join(String(listed[0]), ".").replace(/\/$/u, "") === (path || ".");
}
