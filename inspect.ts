// Reads a plugin's files, never running them: what it needs beside its folder, and what its licence allows.

import { readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";

const FILE_MAX = 2_000_000;
const FILES_MAX = 4_000;
/** The code of one plugin read at most: strangers' files must not keep the server busy. */
const CODE_MAX = 20_000_000;
const CODE = /\.(?:[cm]?[jt]sx?)$/u;
/** Files a plugin takes in that do nothing by themselves. */
const PLAIN = /\.(?:json|css|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm|md|txt|html)$/iu;
const TEST_FOLDER = /^(?:tests?|__tests__|e2e|fixtures)$/u;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/u;
/** Folders beside the plugin that Pi never loads by themselves; what the plugin imports from them is still read. */
const ASIDE = /^(?:docs?|examples?|scripts?|dist-test)$/u;

type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether `path` is `folder` or lies in it. */
export const within = (folder: string, path: string): boolean => path === folder || path.startsWith(folder + sep);

/** A file's text; undefined when it isn't there, is too large or is no text. */
export async function textOf(file: string): Promise<string | undefined> {
	const info = await stat(file).catch(() => undefined);
	if (!info?.isFile() || info.size > FILE_MAX) return undefined;
	const text = await readFile(file, "utf8").catch(() => undefined);
	return text?.includes("\0") ? undefined : text;
}

export async function jsonOf(file: string): Promise<Json | undefined> {
	try {
		const value: unknown = JSON.parse((await textOf(file)) ?? "");
		return isObject(value) ? value : undefined;
	} catch {
		return undefined;
	}
}

/** Writes JSON indented as the file was. */
export async function writeJson(file: string, value: object): Promise<void> {
	const before = await readFile(file, "utf8").catch(() => "");
	const indent = /^\{\r?\n([ \t]+)/u.exec(before)?.[1] ?? "\t";
	await writeFile(file, `${JSON.stringify(value, null, indent)}\n`);
}

/** A stranger's words on one line, without signs that can't be seen; the joints of one emoji out of several stay. */
export const oneLine = (words: string, max: number): string =>
	words
		// More than could be shown is not even looked at.
		.slice(0, max * 4)
		.replace(
			/(?:(?<!\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]?)\u200D|[\p{Cc}\s]|(?!\u200D)\p{Cf})+/gu,
			" ",
		)
		.trim()
		.slice(0, max);

type Below = { skip?: (name: string) => boolean; links?: boolean };

/** Every plain file below `folder`, without node_modules and .git; `links`: links too, by their own names. */
export async function filesBelow(folder: string, { skip = () => false, links = false }: Below = {}): Promise<string[]> {
	const found: string[] = [];
	const folders = [folder];
	for (let at = folders.pop(); at !== undefined; at = folders.pop()) {
		for (const entry of await readdir(at, { withFileTypes: true })) {
			if (entry.isDirectory()) {
				if (entry.name !== "node_modules" && entry.name !== ".git" && !skip(entry.name))
					folders.push(join(at, entry.name));
			} else if (entry.isFile() || (links && entry.isSymbolicLink())) found.push(join(at, entry.name));
		}
	}
	return found.sort();
}

/** Every link below `folder`. Not readdir's own recursion: that follows links to folders, out of `folder` too. */
export async function linksBelow(folder: string): Promise<string[]> {
	const found: string[] = [];
	const folders = [folder];
	for (let at = folders.pop(); at !== undefined; at = folders.pop()) {
		for (const entry of await readdir(at, { withFileTypes: true })) {
			if (entry.isDirectory()) folders.push(join(at, entry.name));
			else if (entry.isSymbolicLink()) found.push(join(at, entry.name));
		}
	}
	return found;
}

const isPiRoam = (name: string): boolean => name.startsWith("@earendil-works/");
const isReact = (name: string): boolean => /^react(?:-dom)?(?:\/|$)/u.test(name);

/** What a file imports, as it is written. */
export function importsOf(text: string): string[] {
	// A type alone is gone once the plugin is built; `import type from` takes a thing called type.
	const code = text.replace(
		/\b(?:import|export)\s{1,9}type\s(?!\s{0,9}from\s{0,9}["'])[^;"'`]{0,1000}?\bfrom\s{0,9}["'][^"'\n]+["']/gu,
		"",
	);
	const found = code.matchAll(/\b(?:from|import|require)\s*(?:\(\s*)?(["'`])([^"'`\n]+)\1/gu);
	return [...new Set([...found].map(([, , name]) => name ?? ""))];
}

/** The file a relative import means, as a bundler finds it. */
async function imported(from: string, name: string): Promise<string | undefined> {
	const path = resolve(dirname(from), name.replace(/[?#].*$/u, ""));
	const bare = path.replace(/\.[cm]?jsx?$/u, "");
	const endings = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
	for (const file of [...endings.map((end) => path + end), `${bare}.ts`, `${bare}.tsx`]) {
		if ((await stat(file).catch(() => undefined))?.isFile()) return file;
	}
	return undefined;
}

/** `text` is undefined for a file that can't be read as code; `packages`: what it imports by name. */
type Source = { file: string; text: string | undefined; packages: string[] };

/** The plugin's own code: its folder's files but the tests, and whatever these import from elsewhere in `top`. */
async function sourcesOf(top: string, folder: string): Promise<Source[]> {
	const skipped = (name: string) => name.startsWith(".") || TEST_FOLDER.test(name) || ASIDE.test(name);
	const files = await filesBelow(folder, { skip: skipped, links: true });
	const waiting = files.filter((file) => CODE.test(file) && !TEST_FILE.test(file));
	const seen = new Set(waiting);
	const found: Source[] = [];
	let size = 0;
	for (let file = waiting.shift(); file !== undefined; file = waiting.shift()) {
		const text = found.length < FILES_MAX && size < CODE_MAX ? await textOf(file) : undefined;
		const names = importsOf(text ?? "");
		found.push({ file, text, packages: names.filter((name) => !name.startsWith(".")) });
		if (found.length > FILES_MAX) break;
		size += text?.length ?? 0;
		for (const name of names.filter((each) => each.startsWith("."))) {
			const next = await imported(file, name);
			if (next === undefined || seen.has(next) || PLAIN.test(next)) continue;
			seen.add(next);
			const own = within(top, next) && !relative(top, next).split(sep).includes("node_modules");
			if (own && CODE.test(next)) waiting.push(next);
			else found.push({ file: next, text: undefined, packages: [] });
		}
	}
	return found;
}

/** Whether the plugin's code or packages reach outside its folder, so that the folder alone wouldn't work. */
export async function reachesOut(top: string, folder: string): Promise<boolean> {
	if (top === folder) return false;
	if (await linksOut(folder)) return true;
	const own = await jsonOf(join(folder, "package.json"));
	const needs = [own?.dependencies, own?.devDependencies].filter(isObject).flatMap((list) => Object.values(list));
	if (needs.some((want) => /^(?:(?:workspace|catalog):|(?:file|link|portal):\.\.)/u.test(String(want)))) return true;
	for (const { file, text } of await sourcesOf(top, folder)) {
		if (!within(folder, file)) return true;
		for (const name of importsOf(text ?? "")) {
			if (name.startsWith(".")) {
				if (!within(folder, resolve(dirname(file), name))) return true;
			} else if (own === undefined && !isBuiltin(name) && !isPiRoam(name) && !isReact(name)) {
				// A package named by a package.json further up.
				if (await listed(top, dirname(folder), name)) return true;
			}
		}
	}
	return false;
}

/** Whether the plugin's tests use files outside its folder; it works without them. */
export async function testsReachOut(folder: string): Promise<boolean> {
	for (const file of (await filesBelow(folder)).filter((each) => CODE.test(each))) {
		const names = importsOf((await textOf(file)) ?? "").filter((name) => name.startsWith("."));
		if (names.some((name) => !within(folder, resolve(dirname(file), name)))) return true;
	}
	return false;
}

async function listed(top: string, folder: string, name: string): Promise<boolean> {
	for (let at = folder; within(top, at); at = dirname(at)) {
		const { dependencies, optionalDependencies } = (await jsonOf(join(at, "package.json"))) ?? {};
		const names = [dependencies, optionalDependencies].filter(isObject).flatMap((list) => Object.keys(list));
		if (names.some((each) => name === each || name.startsWith(`${each}/`))) return true;
	}
	return false;
}

async function linksOut(folder: string): Promise<boolean> {
	const real = await realpath(folder);
	for (const link of await linksBelow(folder)) {
		const to = await realpath(link).catch(() => undefined);
		if (to !== undefined && !within(real, to)) return true;
	}
	return false;
}

export type Licence = { name: string; mayCopy: boolean };

/** Files that say who made something and on what terms; they stay with every copy. */
export const NOTICES =
	/^(?:licen[cs]es?|copying|notices?|unlicense|copyright|authors|third[-_ ]?party[\w-]*)(?:[.-][\w.-]+)?$/iu;
const TERMS = /^(?:licen[cs]e|copying|unlicense)(?:[.-][\w.-]+)?$/iu;

const OPEN =
	/^(?:MIT(?:-0)?|ISC|BSD(?:-[234]-Clause)?|Apache(?:-| )?2(?:\.0)?|0BSD|Unlicense|CC0(?:-1\.0)?|MPL-2\.0|[AL]?GPL-?[23](?:\.[01])?(?:-only|-or-later|\+)?)$/iu;

/** Whether an SPDX expression lets anyone change and share. */
function opens(expression: string): boolean {
	const plain = expression.replace(/[()]/gu, " ").replace(/\sWITH\s+\S+/giu, "");
	return plain.split(/\s+OR\s+/iu).some((choice) => choice.split(/\s+AND\s+/iu).every((one) => OPEN.test(one.trim())));
}

/** The licence a file's text is; undefined when it is none we know. */
export function licenceIn(text: string): Licence | undefined {
	const flat = text.replace(/[\s>*#_=-]+/gu, " ");
	const head = flat.slice(0, 700);
	const closed =
		/commons clause/iu.exec(flat) ??
		/business source license|polyform|elastic license|server side public license|functional source license|fair source|sustainable use license|creative commons [\w ]*(?:noncommercial|noderivatives)|cc by (?:nc|nd)/iu.exec(
			head,
		);
	if (closed !== null) return { name: closed[0], mayCopy: false };
	const open = (name: string): Licence => ({ name, mayCopy: true });
	if (/permission is hereby granted, free of charge, to any person obtaining a copy/iu.test(head))
		return open(/shall be included in all/iu.test(flat) ? "MIT" : "MIT-0");
	if (/permission to use, copy, modify, and(?:\/| )or distribute this software for any purpose/iu.test(head))
		return open(/provided that the above copyright notice/iu.test(flat) ? "ISC" : "0BSD");
	if (/redistribution and use in source and binary forms/iu.test(head))
		return open(/neither the name/iu.test(flat) ? "BSD-3-Clause" : "BSD-2-Clause");
	if (/this is free and unencumbered software released into the public domain/iu.test(head)) return open("Unlicense");
	if (/cc0 1\.0|creative commons legal code cc0/iu.test(head)) return open("CC0-1.0");
	if (/mozilla public license,? version 2\.0/iu.test(head)) return open("MPL-2.0");
	if (/apache license,? version 2\.0/iu.test(head)) return open("Apache-2.0");
	const gnu = /gnu (affero |lesser |library )?general public license,? version ([23](?:\.\d)?)/iu.exec(head);
	if (gnu !== null) {
		const kind = /affero/iu.test(gnu[1] ?? "") ? "AGPL" : gnu[1] === undefined ? "GPL" : "LGPL";
		return open(`${kind}-${gnu[2]?.includes(".") ? gnu[2] : `${gnu[2]}.0`}`);
	}
	return undefined;
}

function declared(value: unknown): string {
	const name = isObject(value) ? value.type : value;
	return typeof name === "string" ? oneLine(name, 60) : "";
}

/** The licence of the plugin in `folder`: what the nearest folder up to `top` that says something says. */
export async function licenceOf(top: string, folder: string): Promise<Licence> {
	for (let at = folder; within(top, at); at = dirname(at)) {
		const named =
			declared((await jsonOf(join(at, "plugin.json")))?.license) ||
			declared((await jsonOf(join(at, "package.json")))?.license);
		const files = (await readdir(at)).filter((name) => TERMS.test(name));
		const texts = (await Promise.all(files.map((name) => textOf(join(at, name))))).filter(
			(text) => text !== undefined,
		);
		if (named === "" && texts.length === 0) continue;
		if (/^unlicensed$/iu.test(named)) return { name: "", mayCopy: false };
		const read = texts.map(licenceIn);
		const closed = read.find((each) => each?.mayCopy === false);
		if (closed !== undefined) return closed;
		const known = read.find((each) => each !== undefined);
		// Several files are the way a double licence is shipped; its name in package.json says so better.
		if (known !== undefined) return opens(named) && files.length > 1 ? { name: named, mayCopy: true } : known;
		// A licence text of the author's own rules over the name beside it.
		if (texts.length > 0) return { name: opens(named) ? "" : named, mayCopy: false };
		return { name: named, mayCopy: opens(named) };
	}
	return { name: "", mayCopy: false };
}
