// Small git repositories standing in for GitHub, and an engine with a home of its own.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { type Engine, Problem } from "../engine.ts";
import { engineOf } from "../make-engine.ts";

export const MIT = `MIT License

Copyright (c) 2026 Ada

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files, to deal in the Software without restriction. The above copyright notice and this permission notice
shall be included in all copies or substantial portions of the Software.
`;

const temp = mkdtempSync(join(tmpdir(), "khosla-remix-"));
after(() => rmSync(temp, { recursive: true, force: true }));
let count = 0;
// Never the person's own npm cache.
process.env.npm_config_cache = join(temp, "npm-cache");

export type Files = Record<string, string>;
export const json = (value: object) => `${JSON.stringify(value, null, "\t")}\n`;

/** A plugin called `name` that uses its name the ways plugins do. */
export const pluginFiles = (name: string, extra: Files = {}): Files => ({
	"plugin.json": json({ name, version: "1.4.0", title: "Polls", description: "Polls in a workspace." }),
	"plugin.ts": `import { plugin } from "@earendil-works/pi-roam/v1";\n\nexport const pollsPlugin = plugin("${name}");\n`,
	"server.ts": `// Serves ${name}.poll.\nexport const kind = "${name}.poll";\nexport default () => kind;\n`,
	"README.md": "# Polls\n\nAsk a question, see the votes.\n",
	...extra,
});

/** A repository on the stand-in for GitHub, and a way to commit to it. */
export function repository(origin: string, repo: string) {
	const folder = join(origin, `${repo}.git`);
	mkdirSync(folder, { recursive: true });
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=Ada", "-c", "user.email=ada@localhost", "-c", "commit.gpgSign=false", ...args],
			{
				cwd: folder,
				encoding: "utf8",
				env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
			},
		).trim();
	git("init", "-q", "-b", "main");
	const commit = (files: Files, links: Files = {}) => {
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(dirname(join(folder, name)), { recursive: true });
			writeFileSync(join(folder, name), text);
		}
		for (const [name, to] of Object.entries(links)) symlinkSync(to, join(folder, name));
		git("add", "-A", "-f");
		git("commit", "-q", "-m", "work");
		return git("rev-parse", "HEAD");
	};
	return { commit };
}

/** An engine with a home of its own, whose map has every key asked for. */
export function world(oneStep = false) {
	const home = join(temp, String(++count), "home");
	const origin = join(temp, String(count), "origin");
	mkdirSync(home, { recursive: true });
	const catalogue = {
		start: () => Promise.reject(new Error("not asked here")),
		find: () => Promise.reject(new Error("not asked here")),
		list: () => Promise.reject(new Error("not asked here")),
		have: () => Promise.resolve([]),
		pictures: () => Promise.resolve([]),
		entry: async (key: string) => {
			const [owner = "", name = "", ...path] = key.split("/");
			const about = { title: "Polls", text: "Polls in a workspace.", maker: owner, kind: "Other" };
			const row = {
				key,
				...about,
				stars: 0,
				gain: 0,
				licence: "",
				found: "",
				begun: "",
				tested: false,
				touches: null,
				says: "",
			};
			return { row, repo: `${owner}/${name}`, path: path.join("/"), oneStep };
		},
	};
	const engine: Engine = engineOf({ home, catalogue, origin: `file://${origin}/` });
	return { home, origin, engine };
}

export const inPlugins = (folder: string, files: Files): Files =>
	Object.fromEntries(Object.entries(files).map(([name, text]) => [`${folder}/${name}`, text]));
export const read = (...path: string[]) => readFileSync(join(...path), "utf8");
export const gitOf = (folder: string, ...args: string[]) =>
	execFileSync("git", args, {
		cwd: folder,
		encoding: "utf8",
		env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
	});
export const problem = (words: RegExp) => (error: unknown) => error instanceof Problem && words.test(error.message);
