// The list of plugins as roamhub.dev publishes it: read, checked, kept on this computer, and sorted into
// what is trending, new, popular, of a kind or in a collection. Every word in it is somebody else's: it is only ever
// searched and shown, and never says what gets installed.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Collection, type Kind, REACHES, type Row } from "./contract.ts";
import { Problem } from "./engine.ts";
import { isObject, oneLine } from "./inspect.ts";
import { type Fetch, get } from "./links.ts";
import { pictureAt } from "./pictures.ts";

export const SITE = "https://roamhub.dev";

/** A plugin of the list. `path` is its folder in the repository, "" at the top. */
export type Entry = { row: Row; repo: string; path: string; oneStep: boolean };
type Gathered = { about: Collection; entries: { entry: Entry; why: string }[] };

/** The list, sorted. */
export type Book = {
	updated: string;
	entries: Entry[];
	byKey: Map<string, Entry>;
	/** Where nothing gained stars today: the most starred. */
	trending: Entry[];
	quiet: boolean;
	fresh: Entry[];
	popular: Entry[];
	collections: Gathered[];
	kinds: { about: Kind; entries: Entry[] }[];
	/** The picture each one's maker shows, by its key in lower case. */
	pictures: Map<string, string>;
};

/** The published files as they came: the second and third may be missing, the list works without them. */
type Files = { plugins: string; live: string; collections: string };

const FRESH_MS = 30 * 60_000;
const RETRY_MS = 60_000;
/** How long somebody waits for a newer list when an older one is at hand. */
const PATIENCE_MS = 2_500;
const FILE_MAX = 16_000_000;
const COLLECTIONS_MAX = 200;
const COLLECTED_MAX = 200;
/** A day with fewer plugins on the rise than this is a quiet one. */
const HOT_MIN = 3;

const words = (value: unknown, max: number): string => (typeof value === "string" ? oneLine(value, max) : "");
const count = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
const day = (value: unknown): string => /^\d{4}-\d\d-\d\d/u.exec(words(value, 40))?.[0] ?? "";
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const slugOf = (name: string): string =>
	name
		.toLowerCase()
		.normalize("NFKD")
		.match(/[\p{L}\p{N}]+/gu)
		?.join("-") ?? "";

/** The value a file gives `window.<name>`: its JSON is cut out and parsed, the file is never run. */
export function assigned(file: string, name: string): unknown {
	const mark = `window.${name}=`;
	const start = file.indexOf(mark);
	if (start < 0) throw new Error(`the site's file has no ${name}`);
	const from = start + mark.length;
	let depth = 0;
	let quoted = false;
	for (let at = from; at < file.length; at++) {
		const letter = file[at];
		if (quoted) {
			if (letter === "\\") at++;
			else if (letter === '"') quoted = false;
		} else if (letter === '"') quoted = true;
		else if (letter === "[" || letter === "{") depth++;
		else if ((letter === "]" || letter === "}") && --depth === 0) return JSON.parse(file.slice(from, at + 1));
	}
	throw new Error(`the site's ${name} is cut off`);
}

function parsed(read: () => unknown): unknown {
	try {
		return read();
	} catch {
		return undefined;
	}
}

/** The first of each kind, in order. */
function firstOf<T>(list: readonly T[], kind: (one: T) => string): T[] {
	const seen = new Set<string>();
	return list.filter((one) => {
		const own = kind(one).toLowerCase();
		return !seen.has(own) && seen.add(own);
	});
}

function entryOf(raw: unknown, repos: Record<string, unknown>): Entry | undefined {
	if (!isObject(raw)) return undefined;
	// Only GitHub's: that is where the code is read before anything is installed.
	const where = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\/tree\/HEAD\/([^?#]+))?\/?$/u.exec(
		words(raw.url, 400),
	);
	const repo = where?.[1];
	const path = where?.[2] ?? "";
	const title = words(raw.name, 200);
	if (repo === undefined || title === "" || path.split("/").some((part) => part === ".." || part === "."))
		return undefined;
	const own = repos[repo.toLowerCase()];
	const [, gain, begun] = Array.isArray(own) ? own : [];
	const key = path === "" ? repo : `${repo}/${path}`;
	if (key.length < 3 || key.length > 300) return undefined;
	const reach = raw.reach;
	return {
		row: {
			key,
			title,
			text: words(raw.about, 1_000),
			maker: repo.split("/")[0] ?? "",
			kind: words(raw.kind, 60) || "Other",
			stars: count(raw.stars),
			gain: Math.min(count(gain), count(raw.stars)),
			licence: words(raw.licence, 60),
			found: day(raw.found),
			begun: day(begun),
			tested: raw.tests === true,
			touches: Array.isArray(reach) ? REACHES.filter((each) => reach.includes(each)) : null,
			says: words(raw.touches, 400),
		},
		repo,
		path,
		oneStep: typeof raw.install === "string",
	};
}

/** Reads the published files; throws when the list itself is none. */
export function bookOf({ plugins, live, collections }: Files): Book {
	const file: unknown = JSON.parse(plugins);
	if (!isObject(file) || !Array.isArray(file.plugins)) throw new Error("the list has another shape");
	const now = parsed(() => assigned(live, "LIVE"));
	const stars = isObject(now) && isObject(now.stars) ? now.stars : {};
	const repos = isObject(stars.repos) ? stars.repos : {};
	const byKey = new Map<string, Entry>();
	for (const raw of file.plugins) {
		const entry = entryOf(raw, repos);
		if (entry !== undefined && !byKey.has(entry.row.key.toLowerCase())) byKey.set(entry.row.key.toLowerCase(), entry);
	}
	if (byKey.size === 0) throw new Error("the list is empty");
	const entries = [...byKey.values()];

	const pictures = new Map<string, string>();
	for (const [key, address] of Object.entries(isObject(now) && isObject(now.pics) ? now.pics : {})) {
		const at = typeof address === "string" ? pictureAt(URL.parse(address)) : undefined;
		if (at !== undefined) pictures.set(key.toLowerCase(), at);
	}
	const shows = ({ row }: Entry) => pictures.has(row.key.toLowerCase());

	// Of a project with several plugins one that shows itself stands for all.
	const starred = entries
		.filter(({ row }) => row.stars > 0)
		.sort((a, b) => b.row.stars - a.row.stars || Number(shows(b)) - Number(shows(a)));
	const popular = firstOf(starred, ({ repo }) => repo);
	const rising = popular
		.filter(({ row }) => row.gain > 0)
		.sort((a, b) => b.row.gain - a.row.gain || a.row.stars - b.row.stars);
	// A project that moved counts under both of its names.
	const hot = firstOf(rising, ({ repo, row }) => `${repo.split("/")[1]} ${row.stars} ${row.gain}`);
	const quiet = hot.length < HOT_MIN;
	const fresh = entries
		.map((entry, at) => ({ entry, at }))
		.filter(({ entry }) => entry.row.found !== "")
		.sort(
			(a, b) =>
				compare(b.entry.row.found, a.entry.row.found) ||
				compare(b.entry.row.begun, a.entry.row.begun) ||
				b.at - a.at,
		)
		.map(({ entry }) => entry);

	const kinds = new Map<string, Entry[]>();
	for (const entry of entries) kinds.set(entry.row.kind, [...(kinds.get(entry.row.kind) ?? []), entry]);
	return {
		updated: words(file.updated, 40),
		entries,
		byKey,
		trending: quiet ? popular : hot,
		quiet,
		fresh,
		popular,
		collections: collectionsOf(
			parsed(() => JSON.parse(collections)),
			byKey,
		),
		kinds: [...kinds]
			.map(([name, own]) => ({
				about: { slug: slugOf(name), name, count: own.length },
				entries: own.sort((a, b) => b.row.stars - a.row.stars || compare(a.row.title, b.row.title)),
			}))
			.sort((a, b) => b.about.count - a.about.count),
		pictures,
	};
}

/** The collections whose plugins are on the list; one without any is none. */
function collectionsOf(file: unknown, byKey: ReadonlyMap<string, Entry>): Gathered[] {
	const list = Array.isArray(file) ? file : isObject(file) && Array.isArray(file.collections) ? file.collections : [];
	const found = list.slice(0, COLLECTIONS_MAX).flatMap((raw): Gathered[] => {
		if (!isObject(raw) || typeof raw.slug !== "string" || !/^[a-z\d][a-z\d-]{0,79}$/u.test(raw.slug)) return [];
		const title = words(raw.title, 80);
		const entries = (Array.isArray(raw.plugins) ? raw.plugins : []).slice(0, COLLECTED_MAX).flatMap((each) => {
			const entry = isObject(each) && typeof each.key === "string" ? byKey.get(each.key.toLowerCase()) : undefined;
			return entry === undefined ? [] : [{ entry, why: words(each.why, 240) }];
		});
		const own = firstOf(entries, ({ entry }) => entry.row.key);
		if (title === "" || own.length === 0) return [];
		const about = { slug: raw.slug, title, line: words(raw.line, 240), by: words(raw.by, 60), count: own.length };
		return [{ about, entries: own }];
	});
	return firstOf(found, ({ about }) => about.slug);
}

type Kept = { at: number; files: Files; book: Book };

/** Has the list at hand: from the site, from this computer while the site can't be reached. */
export class Shelf {
	readonly #fetch: Fetch;
	readonly #file: string | undefined;
	#kept: Kept | undefined;
	#opened: Promise<void> | undefined;
	#asking: Promise<void> | undefined;
	#askAgain = 0;
	#reached = true;

	/** `folder`: where the last list is kept between starts. */
	constructor(ask: Fetch, folder?: string) {
		this.#fetch = ask;
		this.#file = folder === undefined ? undefined : join(folder, "list.json");
	}

	/** Whether the site answered when it was last asked. */
	get reached(): boolean {
		return this.#reached;
	}

	async book(): Promise<Book> {
		this.#opened ??= this.#open();
		await this.#opened;
		const now = Date.now();
		if (now >= this.#askAgain && (this.#kept === undefined || now - this.#kept.at >= FRESH_MS)) {
			this.#asking ??= this.#ask().finally(() => {
				this.#asking = undefined;
			});
		}
		if (this.#asking !== undefined) await (this.#kept === undefined ? this.#asking : soon(this.#asking));
		if (this.#kept === undefined)
			throw new Problem("The list of plugins can't be read right now. Try again in a minute.");
		return this.#kept.book;
	}

	async #open(): Promise<void> {
		if (this.#file === undefined) return;
		try {
			const kept: unknown = JSON.parse(await readFile(this.#file, "utf8"));
			if (!isObject(kept)) return;
			const text = (value: unknown) => (typeof value === "string" ? value : "");
			const files = {
				plugins: text(kept.plugins),
				live: text(kept.live),
				collections: text(kept.collections),
			};
			// A clock set back must not keep an old list for ever.
			const at = Math.min(count(kept.at), Date.now());
			this.#kept = { at, files, book: bookOf(files) };
		} catch {
			// None kept yet, or one that can't be read: the site has it.
		}
	}

	async #ask(): Promise<void> {
		const before = this.#kept?.files;
		const ask = async (name: string) => (await get(this.#fetch, `${SITE}/${name}`, FILE_MAX)).toString("utf8");
		try {
			const [plugins, live, collections] = await Promise.all([
				ask("plugins.json"),
				ask("live.js").catch(() => before?.live ?? ""),
				ask("collections.json").catch(() => before?.collections ?? ""),
			]);
			const files = { plugins, live, collections };
			this.#kept = { at: Date.now(), files, book: bookOf(files) };
			this.#reached = true;
			await this.#keep(this.#kept);
		} catch {
			this.#reached = false;
			this.#askAgain = Date.now() + RETRY_MS;
		}
	}

	async #keep({ at, files }: Kept): Promise<void> {
		if (this.#file === undefined) return;
		const draft = `${this.#file}.${process.pid}`;
		try {
			await mkdir(dirname(this.#file), { recursive: true });
			await writeFile(draft, JSON.stringify({ at, ...files }));
			await rename(draft, this.#file);
		} catch {
			// A full disk costs the next start a moment, nothing else.
		}
	}
}

async function soon(work: Promise<void>): Promise<void> {
	let timer: NodeJS.Timeout | undefined;
	const enough = new Promise<void>((resolve) => {
		timer = setTimeout(resolve, PATIENCE_MS);
	});
	await Promise.race([work, enough]).finally(() => clearTimeout(timer));
}
