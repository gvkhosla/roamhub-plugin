// Takes out of a stranger's project what would lead npm or an agent astray: npm's settings, packages from outside npm
// and the project, and files agents read as orders.

import { readdir, readFile, rm, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { filesBelow, isObject, within, writeJson } from "./inspect.ts";

/** A package taken out of a package.json; `runs`: the plugin runs with it. */
export type Dropped = { file: string; name: string; runs: boolean };

const RUNS = ["dependencies", "optionalDependencies"] as const;
const LISTS = [...RUNS, "devDependencies", "peerDependencies"] as const;
const LOCKS = /^(?:package-lock|npm-shrinkwrap)\.json$/iu;
const REGISTRY = /^https:\/\/registry\.(?:npmjs\.org|yarnpkg\.com)\//u;
/** A version, a range, a tag, another name on npm, or a word only other package managers know. */
const FROM_NPM =
	/^(?:npm:(?:@[\w.~-]+\/)?[\w.~-]+(?:@|$))?(?!\.)[\w.^~<>=|\s*+-]*$|^(?:workspace|catalog):[\w.^~*-]*$|^\$/u;

/** A path of the project's own, written plainly: npm undoes escapes and knows more ways to say "outside". */
const inside = (top: string, at: string, path: string): boolean =>
	!/[%~\\:?#]|^\//u.test(path) && within(top, resolve(at, path));

function sound(top: string, at: string, want: unknown): boolean {
	if (isObject(want)) return Object.values(want).every((each) => sound(top, at, each));
	if (typeof want !== "string") return false;
	const path = /^(?:file|link|portal):(.*)$/su.exec(want)?.[1] ?? (want.startsWith(".") ? want : undefined);
	return path === undefined ? FROM_NPM.test(want) : inside(top, at, path);
}

/** Whether a lock file keeps to npm's registry and the project. */
function soundLock(top: string, at: string, lock: unknown): boolean {
	if (!isObject(lock) || !isObject(lock.packages)) return false;
	return Object.entries(lock.packages).every(([path, entry]) => {
		if (!isObject(entry) || !inside(top, at, path)) return false;
		const { resolved } = entry;
		if (resolved !== undefined) {
			if (typeof resolved !== "string") return false;
			if (!REGISTRY.test(resolved) && !inside(top, at, resolved.replace(/^file:/u, ""))) return false;
		}
		return LISTS.every((list) => entry[list] === undefined || sound(top, resolve(at, path), entry[list]));
	});
}

/** As npm reads it: of any size, and with a mark at its start. */
async function parsed(file: string): Promise<unknown> {
	try {
		return JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/u, ""));
	} catch {
		return undefined;
	}
}

/** Leaves npm nothing in the project in `top` that leads out of it or to a program; answers the packages taken out. */
export async function tame(top: string): Promise<Dropped[]> {
	const files = await filesBelow(top, { links: true });
	const dropped: Dropped[] = [];
	let changed = false;
	for (const file of files) {
		const name = basename(file).toLowerCase();
		if (name === ".npmrc") await rm(file, { force: true });
		if (name !== "package.json") continue;
		const now = await parsed(file);
		if (!isObject(now)) continue;
		const at = dirname(file);
		const next = { ...now };
		const { workspaces, overrides } = now;
		const folders = isObject(workspaces) ? workspaces.packages : workspaces;
		const plainly = (each: unknown) =>
			typeof each === "string" && /^!?[\w@.*-][\w@.*/-]*$/u.test(each) && !each.includes("..");
		if (workspaces !== undefined && !(Array.isArray(folders) && folders.every(plainly))) next.workspaces = undefined;
		if (overrides !== undefined && !sound(top, at, overrides)) next.overrides = undefined;
		for (const list of LISTS) {
			const wants = now[list];
			if (!isObject(wants)) continue;
			const out = Object.keys(wants).filter((each) => !sound(top, at, wants[each]));
			if (out.length === 0) continue;
			next[list] = Object.fromEntries(Object.entries(wants).filter(([each]) => !out.includes(each)));
			dropped.push(...out.map((each) => ({ file, name: each, runs: (RUNS as readonly string[]).includes(list) })));
		}
		if (Object.keys(now).every((key) => next[key] === now[key])) continue;
		changed = true;
		await writeJson(file, next);
	}
	for (const file of files.filter((each) => LOCKS.test(basename(each))))
		if (changed || !soundLock(top, dirname(file), await parsed(file))) await rm(file, { force: true });
	return dropped;
}

/** What agents take as orders or settings when they work in a folder. */
const STEERS =
	/^(?:(?:agents(?:\.override)?|claude(?:\.local)?|gemini)\.md|\.mcp\.json|\.(?:pi|agents|claude|codex|cursor|gemini))$/iu;

/** Removes these from `folder` and every folder above it up to `top`: an agent working there would read them. */
export async function unsteer(top: string, folder: string): Promise<void> {
	for (let at = folder; within(top, at); at = dirname(at)) {
		const inOne = at !== folder && STEERS.test(basename(at)) && relative(top, at) !== "";
		for (const name of await readdir(at)) {
			const path = join(at, name);
			if ((inOne || STEERS.test(name)) && !within(path, folder)) await rm(path, { recursive: true, force: true });
		}
	}
}

/** Whether a folder below `top` is itself a git repository, whose settings git would obey there. */
export async function hidesGit(top: string): Promise<boolean> {
	for (const file of await filesBelow(top, { links: true })) {
		if (basename(file).toLowerCase() !== "head") continue;
		for (const beside of ["objects", "commondir"])
			if (await stat(join(dirname(file), beside)).catch(() => undefined)) return true;
	}
	return false;
}
