// What a plugin's code can touch, in the site's own words: its reader (reader/) goes through the files Pi loads and what
// they import, on this computer. Nothing of them runs. Finding nothing is no promise.

import { readFileSync } from "node:fs";
import { lstat, readdir, readlink } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { type Line, REACHES, type Touches } from "./contract.ts";
import { oneLine } from "./inspect.ts";
import { Project, type Read, reach, wanted } from "./reader/read.mjs";
import { gaps, lines } from "./reader/words.mjs";

const FILE_MAX = 2_000_000;

/** The texts of a project's files, each read from the disk once the reader comes to it. */
class Texts extends Map<string, string> {
	readonly #top: string;
	readonly #sizes: ReadonlyMap<string, number>;

	constructor(top: string, sizes: ReadonlyMap<string, number>) {
		super();
		this.#top = top;
		this.#sizes = sizes;
	}

	/** Undefined for what is too large or no text: the reader then says that it couldn't read it. */
	override get(path: string): string | undefined {
		const size = this.#sizes.get(path);
		if (size === undefined || size > FILE_MAX || !wanted(path)) return undefined;
		const text = readFileSync(join(this.#top, path), "utf8");
		return text.includes("\0") ? undefined : text;
	}
}

async function projectOf(top: string): Promise<Project> {
	const sizes = new Map<string, number>();
	const links = new Map<string, string>();
	const folders = [top];
	for (let at = folders.pop(); at !== undefined; at = folders.pop()) {
		for (const entry of await readdir(at, { withFileTypes: true })) {
			const file = join(at, entry.name);
			const path = relative(top, file).split(sep).join("/");
			if (entry.isDirectory()) {
				if (entry.name !== "node_modules" && entry.name !== ".git") folders.push(file);
			} else if (entry.isSymbolicLink()) links.set(path, await readlink(file));
			else if (entry.isFile()) sizes.set(path, wanted(path) ? (await lstat(file)).size : 0);
		}
	}
	const files = new Texts(top, sizes);
	// Only the packages' own descriptions are asked for before the code is.
	for (const path of sizes.keys())
		if (path === "package.json" || path.endsWith("/package.json")) {
			const text = files.get(path);
			if (text !== undefined) files.set(path, text);
		}
	return new Project({ files, sizes, links });
}

/** What was found, kept for a comparison, beside what people read of it. */
export type Found = { touches: Touches; read: Read };

const NOTHING: Read = { reach: ["unclear"], at: {} };
const clean = ([sign, what, more = ""]: readonly [string, string, string?]): Line => ({
	sign: oneLine(sign, 20),
	what: oneLine(what, 100),
	more: oneLine(more, 300),
});

/** What the plugin in `folder` (a folder of the repository in `top`) can touch, as far as reading its code shows. */
export async function touchesOf(top: string, folder: string): Promise<Found> {
	const project = await projectOf(top);
	const read = reach(project, relative(top, folder).split(sep).join("/")) ?? NOTHING;
	return {
		touches: {
			reach: REACHES.filter((each) => read.reach.includes(each)),
			says: lines(read).map(clean),
			gap: gaps(read),
		},
		read,
	};
}

/** What the newer one touches that the older one didn't, also where it goes that the older one didn't name. */
export function gained(before: Found, now: Found): Line[] {
	const had = new Set(before.touches.says.map(({ what }) => what));
	const hosts = (now.read.hosts ?? []).filter((host) => !before.read.hosts?.includes(host));
	const more = now.touches.says
		.filter(({ sign }) => sign !== "inside")
		.flatMap((line): Line[] => {
			if (!had.has(line.what)) return [line];
			return line.sign === "network" && hosts.length > 0
				? [{ ...line, more: oneLine(hosts.slice(0, 3).join(", "), 300) }]
				: [];
		});
	const gap = now.touches.gap;
	return gap === "" || gap === before.touches.gap ? more : [...more, { sign: "unclear", what: gap, more: "" }];
}
