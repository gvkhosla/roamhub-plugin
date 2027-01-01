// What is asked of the list of plugins: a search by words, the plugin behind a link or a post, one of its lists, a
// picture, and whether what this Pi has is older than what its maker shows now.

import type { Have, Installed, List, ListName, Named, Row, Start } from "./contract.ts";
import { type Collection, type Found, LIST_PAGE } from "./contract.ts";
import { Problem } from "./engine.ts";
import { oneLine } from "./inspect.ts";
import {
	type Fetch,
	follow,
	get,
	type Leads,
	type Link,
	leadsOf,
	linkIn,
	type ReadPost,
	readPost,
	repositoryOf,
} from "./links.ts";
import { type Book, type Entry, Shelf, slugOf } from "./list.ts";
import { picturesIn, typeOf } from "./pictures.ts";

const FRESH_MS = 30 * 60_000;
const ROWS_MAX = 12;
/** A repository with several plugins shows them all; the largest has about forty. */
const SAME_REPO_MAX = 60;
/** The links of a post looked at. */
const LINKS_MAX = 8;
const NAMESAKES = 2;
/** Larger ones would keep a phone busy for what is a hand wide on it. */
const PICTURE_MAX = 1_500_000;
const PICTURES_MAX = 60_000_000;
const README_MAX = 1_000_000;
const MANIFEST_MAX = 200_000;
/** On the first page: of each list so many, enough to fill a row. */
const FIRST = 6;
/** About half a day of new ones: of these the first page prefers those with a picture. */
const NEWEST = 40;

// What people write and what plugins call it: a word also finds the others of its row, for less.
const ALIKE = [
	"phone iphone ios mobile android pwa",
	"voice dictate dictation speech microphone speak aloud transcribe talk",
	"usage quota limit meter spend cost budget",
	"worktree branch",
	"theme colour color look skin palette appearance pretty beautiful",
	"browser chrome safari firefox web",
	"memory remember recall knowledge",
	"notify notification alert ping push tell",
	"stuck wait waiting blocked attention",
	"secret password 1password vault keychain credentials",
	"kanban board",
	"todo task checklist",
	"schedule cron automation recurring",
	"git github gitlab pr",
	"diff review",
	"session thread chat",
	"coordinator orchestrator orchestrate delegate supervisor",
	"picture image photo",
	"database sql postgres sqlite",
	"calendar agenda events",
	"mail email gmail inbox",
	"note obsidian notion markdown",
	"server ssh remote host",
	"safety safe approve approval permission guard sandbox",
	"font typography",
	"risky dangerous destructive harmful",
	"sidebar rail navigation",
	"translate translation language",
	"context compaction compact tokens",
	"question ask form",
	"game play fun",
	"computer desktop mac macos",
	"research papers sources citations",
	"music sound audio spotify",
	"model provider router",
	"search find",
	"key keys keyboard shortcut keybinding hotkey",
	"vim vi neovim",
	"undo rewind revert checkpoint",
];
/** A product's name finds only itself. */
const NAMES =
	"obsidian notion spotify gmail github gitlab safari firefox chrome 1password postgres sqlite iphone android";
const SKIP =
	"a an the for to of in on at as my me i we you your our us it its is are be am was with and or but that which this these those from by so if then than not no do does did has have had can could would should will just want need like make makes made let lets get gets give use using please when what how where who there here into out up about some something any more very really new now plugin plugins pi roam piroam find show see im ive id dont thing things around real between instead";

const plain = (words: string): string =>
	words
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[\u0300-\u036f'’]/gu, "");
/** Endings off, the same way on both sides, so "tabs" finds "tab" and "typing" finds "type". */
function stem(word: string): string {
	if (word.length < 4 || !/^[a-z]+$/u.test(word)) return word;
	let short = word.replace(/ies$/u, "y").replace(/([^su])s$/u, "$1");
	if (short.length > 5) short = short.replace(/(?:ing|ed)$/u, "").replace(/([bdgmnprt])\1$/u, "$1");
	return short.length > 3 ? short.replace(/e$/u, "") : short;
}
const cut = (words: string): string[] => plain(words).match(/[\p{L}\p{N}]+/gu) ?? [];
const stems = (words: string): string[] => cut(words).map(stem);
const skipped = new Set(cut(SKIP));
const names = new Set(stems(NAMES));
const alike = ALIKE.map(stems);
const letters = (words: string): string => plain(words).replace(/[^\p{L}\p{N}]/gu, "");

/** One letter added, dropped, changed or swapped. */
function isSlip(a: string, b: string): boolean {
	if (Math.abs(a.length - b.length) > 1) return false;
	let at = 0;
	while (at < a.length && a[at] === b[at]) at++;
	const [x, y] = [a.slice(at), b.slice(at)];
	if (x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1)) return true;
	return x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2);
}

type Written = {
	title: string;
	text: string;
	kind: string;
	where: string;
	maker: string;
	stars: number;
};
type Field = { words: string[]; set: Set<string>; weight: number };
type Doc<T> = Written & { of: T; fields: Field[]; all: Set<string>; size: number };

/** Ranks plugins by words: rare words count more than common ones, a name more than a description. */
class Search<T> {
	readonly #docs: Doc<T>[];
	readonly #seen = new Map<string, number>();

	constructor(list: readonly (Written & { of: T })[]) {
		this.#docs = list.map((one) => {
			const field = (words: string, weight: number): Field => {
				const cutUp = stems(words);
				return { words: cutUp, set: new Set(cutUp), weight };
			};
			const fields = [field(one.title, 1), field(one.text, 0.6), field(one.where, 0.5), field(one.kind, 0.35)];
			return { ...one, fields, all: new Set(fields.flatMap(({ words }) => words)), size: 0 };
		});
		for (const { all } of this.#docs) for (const word of all) this.#seen.set(word, (this.#seen.get(word) ?? 0) + 1);
		for (const doc of this.#docs) {
			for (const word of new Set([...(doc.fields[0]?.set ?? []), ...(doc.fields[1]?.set ?? [])])) {
				if (!skipped.has(word)) doc.size += this.#rare(word) ** 2;
			}
		}
	}

	/** What a person wants, in their words, or a plugin's name. */
	wish(asked: string, max: number): T[] {
		const said = cut(asked);
		const kept = said.filter((word) => !skipped.has(word));
		const name = letters(asked);
		const called = this.#docs.filter(({ title }) => letters(title) === name).length;
		// A name of several words, written out: those that only share one of them aren't meant.
		const exact = said.length > 1 && called > 0;
		const words = [
			...new Set((kept.length > 0 && !exact ? kept : said).map((word) => this.#mended(stem(word)))),
		].slice(0, 40);
		if (words.length === 0) return [];
		const others = words.map((word) =>
			names.has(word) ? [] : (alike.find((row) => row.includes(word)) ?? []).filter((other) => other !== word),
		);
		// One very rare word shouldn't outweigh the rest of a wish.
		const worth = words.map((word) => Math.min(4.5, this.#rare(word)));
		const whole = worth.reduce((sum, one) => sum + one, 0);
		const rated = this.#docs.map((doc) => {
			let sum = 0;
			let met = 0;
			for (const [at, word] of words.entries()) {
				let best = this.#hit(doc, word);
				for (const other of others[at] ?? [])
					if (doc.all.has(other)) best = Math.max(best, this.#hit(doc, other) * 0.65);
				if (best === 0) continue;
				sum += best * (worth[at] ?? 0);
				met += worth[at] ?? 0;
			}
			let score = (sum / whole) * (0.4 + (0.6 * met) / whole);
			if (score === 0) return { doc, score };
			for (const { words: own, weight } of doc.fields.slice(0, 2)) {
				if (
					words.some((word, at) => at > 0 && own.some((one, k) => one === word && own[k - 1] === words[at - 1]))
				) {
					score += 0.15 * weight;
				}
			}
			score += Math.min(0.08, Math.log10(1 + doc.stars) * 0.03);
			// What many are called is a word, not a name.
			if (called <= NAMESAKES && letters(doc.title) === name) return { doc, score, first: 1 };
			return { doc, score, first: letters(doc.maker) === name ? 0.5 : 0 };
		});
		return best(rated, 0.2, exact ? 0.8 : 0.52, max);
	}

	/** What a post may be about: its words, the names in it, and plugins by the one who wrote it. */
	post(text: string, author: readonly string[], max: number, among?: readonly T[]): T[] {
		const words = new Set(stems(text).filter((word) => !skipped.has(word)));
		const low = text.toLowerCase();
		const authors = author.map(letters).filter((name) => name.length > 2);
		const mentioned = new Set((text.match(/@\w+/gu) ?? []).map(letters));
		const rated = this.#docs
			.filter(({ of }) => among === undefined || among.includes(of))
			.map((doc) => {
				let sum = 0;
				for (const word of words) {
					const best = Math.max(0, ...doc.fields.map(({ set, weight }) => (set.has(word) ? weight : 0)));
					sum += best * this.#rare(word) ** 2;
				}
				let score = sum / Math.sqrt(doc.size + 60);
				score += this.#named(text, low, doc.title);
				const maker = letters(doc.maker);
				if (authors.includes(maker)) score += 14;
				else if (
					maker.length > 4 &&
					authors.some(
						(name) => name.length > 4 && (name.includes(maker) || maker.includes(name) || isSlip(name, maker)),
					)
				)
					score += 9;
				else if (mentioned.has(maker)) score += 5;
				return { doc, score: score + Math.min(0.5, Math.log10(1 + doc.stars) * 0.2) };
			});
		return among === undefined ? best(rated, 5, 0.55, max) : best(rated, 0, 0, max);
	}

	/** How much a plugin's name stands out in a post: written as a name, or in quotes, more than a word that happens to be one. */
	#named(text: string, low: string, title: string): number {
		const name = title.toLowerCase();
		const weight = Math.min(
			16,
			stems(title).reduce((sum, word) => sum + (skipped.has(word) ? 0.5 : this.#rare(word)), 0),
		);
		let most = 0;
		for (let at = low.indexOf(name); at >= 0 && name.length > 2; at = low.indexOf(name, at + 1)) {
			const [before = " ", after = " "] = [text[at - 1], text[at + name.length]];
			if (/[\p{L}\p{N}]/u.test(before) || /[\p{L}\p{N}]/u.test(after)) continue;
			const written = text.slice(at, at + name.length);
			const stands =
				/["“'‘`«*]/u.test(before) ||
				(/\p{Lu}/u.test(written) && !/^$|[.!?\n]\s*$/u.test(text.slice(0, at))) ||
				/[\s-]/u.test(name);
			most = Math.max(most, weight * (stands ? 1 : 0.35));
		}
		return most;
	}

	#rare(word: string): number {
		return Math.log(1 + this.#docs.length / (1 + (this.#seen.get(word) ?? 0)));
	}

	#hit({ fields }: Doc<T>, word: string): number {
		let best = 0;
		for (const { words, set, weight } of fields) {
			if (weight <= best) continue;
			let match = set.has(word) ? 1 : 0;
			// Part of a longer word counts by how much of it.
			if (match === 0 && word.length > 3) {
				for (const one of words) {
					if (one.includes(word))
						match = Math.max(match, ((one.startsWith(word) ? 0.8 : 0.6) * word.length) / one.length);
				}
			}
			best = Math.max(best, match * weight);
		}
		return best;
	}

	/** A word no plugin uses may be a slip of the finger: the commonest one a letter away. */
	#mended(word: string): string {
		if (word.length < 4 || this.#seen.has(word) || alike.some((row) => row.includes(word))) return word;
		let mended = word;
		let most = 0;
		for (const [other, count] of this.#seen) {
			if (other.includes(word)) return word;
			if (count > most && other.length > 3 && isSlip(word, other)) [mended, most] = [other, count];
		}
		return mended;
	}
}

/** The best, without the weak ones behind them. `first` puts one ahead without making the others look weak. */
function best<T>(
	rated: { doc: Doc<T>; score: number; first?: number }[],
	least: number,
	share: number,
	max: number,
): T[] {
	const floor = Math.max(least, rated.reduce((top, { score }) => Math.max(top, score), 0) * share);
	return rated
		.filter(({ score, first = 0 }) => score >= floor || first > 0)
		.sort((a, b) => b.score + (b.first ?? 0) - a.score - (a.first ?? 0) || a.doc.title.localeCompare(b.doc.title))
		.slice(0, max)
		.map(({ doc }) => doc.of);
}

type Loaded = { book: Book; search: Search<Entry> };

const count = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);

/** The list somebody names instead of wishing for something: "trending", "new", "in collection Evenings", a kind. */
function listIn(asked: string, { collections, kinds }: Book): ListName | "collections" | undefined {
	const said = oneLine(asked, 200)
		.toLowerCase()
		.replace(/[?!."“”]+/gu, "");
	if (/^(?:what(?:'s|s| is) )?(?:trending|hot)(?: (?:today|now|plugins))*$/u.test(said))
		return { of: "trending", name: "" };
	if (/^(?:(?:what(?:'s|s| is) )?(?:new|newest|latest)|just found)(?: (?:today|now|plugins))*$/u.test(said))
		return { of: "new", name: "" };
	if (/^(?:popular|most (?:starred|popular))(?: plugins)?$/u.test(said)) return { of: "popular", name: "" };
	if (/^(?:the )?collections?$/u.test(said)) return "collections";
	const named = /^(?:in )?(?:the )?collection:? (.+)$/u.exec(said)?.[1];
	if (named !== undefined) {
		const slug = slugOf(named);
		const found =
			collections.find(({ about }) => about.slug === slug || slugOf(about.title) === slug) ??
			collections.find(({ about }) => slugOf(about.title).startsWith(slug));
		return found === undefined ? "collections" : { of: "collection", name: found.about.slug };
	}
	const kind = kinds.find(({ about }) => about.slug === slugOf(said.replace(/^(?:in )?(?:the )?kind:? /u, "")));
	return kind === undefined ? undefined : { of: "kind", name: kind.about.slug };
}

/** What a list holds; nothing when the site has none of this name. */
function listOf(name: ListName, book: Book): { named: Named; rows: Row[] } | undefined {
	const plain = { name: "", line: "", by: "" };
	switch (name.of) {
		case "trending":
			return { named: { ...plain, of: book.quiet ? "popular" : "trending" }, rows: rowsOf(book.trending) };
		case "new":
			return { named: { ...plain, of: "new" }, rows: rowsOf(book.fresh) };
		case "popular":
			return { named: { ...plain, of: "popular" }, rows: rowsOf(book.popular) };
		case "collection": {
			const found = book.collections.find(({ about }) => about.slug === name.name);
			if (found === undefined) return undefined;
			const { title, line, by } = found.about;
			const rows = found.entries.map(({ entry, why }) => (why === "" ? entry.row : { ...entry.row, why }));
			return { named: { of: "collection", name: title, line, by }, rows };
		}
		case "kind": {
			const found = book.kinds.find(({ about }) => about.slug === name.name);
			if (found === undefined) return undefined;
			return { named: { ...plain, of: "kind", name: found.about.name }, rows: rowsOf(found.entries) };
		}
	}
}

/** The collections a search speaks of: every word of it is in their title or line. */
function collectionsFor(asked: string, { collections }: Book): Collection[] {
	const said = cut(asked)
		.filter((word) => !skipped.has(word))
		.map(stem);
	if (said.length === 0) return [];
	return collections
		.map(({ about }) => about)
		.filter(({ title, line }) => {
			const own = new Set(stems(`${title} ${line}`));
			return said.every((word) => own.has(word));
		})
		.slice(0, 3);
}

/** Whether version `b` comes after `a`, where both are numbers as npm writes them. */
export function isLater(a: string, b: string): boolean {
	const [from, to] = [a, b].map((each) =>
		/^v?(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?![\d.])/u.exec(each)?.slice(1).map(Number),
	);
	if (from === undefined || to === undefined) return false;
	for (const [at, now] of to.entries()) if (now !== from[at]) return now > (from[at] ?? 0);
	return false;
}

/** The plugins a source of Pi's is, and the commit it stays at where Pi doesn't look for newer ones itself. */
export function fromSource({ source, commit }: Installed, { entries, byKey }: Book): { found: Entry[]; at: string } {
	// As this plugin puts them there, one plugin a folder.
	const own = /\/pi-plugins\/([^/]+?)--([^/]+)-([\da-f]{40})\/([^/]+)$/u.exec(source);
	if (own !== null) {
		const repo = `${own[1]}/${own[2]}`.toLowerCase();
		const entry = byKey.get(`${repo}/${own[4]?.replaceAll("+", "/")}`.toLowerCase()) ?? byKey.get(repo);
		return { found: entry === undefined ? [] : [entry], at: own[3] ?? "" };
	}
	const repo = /^git:github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?$/iu.exec(source)?.[1]?.toLowerCase();
	const found = repo === undefined ? [] : entries.filter((entry) => entry.repo.toLowerCase() === repo);
	return {
		found: found.sort((a, b) => a.path.length - b.path.length),
		at: /^[\da-f]{40}$/u.test(commit) ? commit : "",
	};
}

/** The plugins of a repository a link means: the one at its path, else those below or around it, else all. */
function meant(entries: readonly Entry[], link: Extract<Link, { kind: "github" }>): Entry[] {
	const repo = link.repo.toLowerCase();
	const here = entries
		.filter((entry) => entry.repo.toLowerCase() === repo)
		.sort((a, b) => Number(b.path === "") - Number(a.path === ""));
	const path = link.path.map((part) => part.toLowerCase());
	// A branch's name may hold slashes, so each cut is tried, the likeliest first.
	for (let from = link.branch ? 1 : 0; from < path.length; from++) {
		const wanted = path.slice(from).join("/");
		const around = here
			.filter(({ path: own }) => own !== "" && `${wanted}/`.startsWith(`${own.toLowerCase()}/`))
			.sort((a, b) => b.path.length - a.path.length)
			.slice(0, 1);
		if (around.length > 0) return around;
		const below = here.filter((entry) => entry.path.toLowerCase().startsWith(`${wanted}/`));
		if (below.length > 0) return below;
	}
	return here;
}

type Picture = { key: string; data: string };

export class Catalogue {
	readonly #fetch: Fetch;
	readonly #leads: Leads;
	readonly #shelf: Shelf;
	#loaded: Loaded | undefined;
	/** By key, the least recently used first; "": it has none. */
	readonly #pictures = new Map<string, { data: string; until: number }>();
	readonly #picturing = new Map<string, Promise<string>>();
	#pictureSize = 0;
	/** The version at a place of a repository; those of one commit never change. */
	readonly #versions = new Map<string, { version: string; until: number }>();

	/** `folder` keeps the list between starts; `leads` stands in for asking short links where they go. */
	constructor(options: { fetch?: Fetch; leads?: Leads; folder?: string } = {}) {
		this.#fetch = options.fetch ?? fetch;
		this.#leads = options.leads ?? leadsOf;
		this.#shelf = new Shelf(this.#fetch, options.folder);
	}

	async entry(key: string): Promise<Entry | undefined> {
		return (await this.#load()).book.byKey.get(key.trim().toLowerCase());
	}

	async start(): Promise<Start> {
		const { book } = await this.#load();
		const shown = ({ row }: Entry) => book.pictures.has(row.key.toLowerCase());
		// A page opens with something to look at.
		const seen = book.trending.filter(shown);
		const byMaker = new Set<string>();
		const fresh = book.fresh
			.filter(({ row }) => !byMaker.has(row.maker) && byMaker.add(row.maker))
			.slice(0, NEWEST)
			.sort((a, b) => Number(shown(b)) - Number(shown(a)));
		return {
			total: book.entries.length,
			updated: book.updated,
			reached: this.#shelf.reached,
			quiet: book.quiet,
			trending: rowsOf((seen.length < 3 ? book.trending : seen).slice(0, FIRST)),
			fresh: rowsOf(fresh.slice(0, FIRST)),
			collections: book.collections.map(({ about }) => about),
			kinds: book.kinds.map(({ about }) => about),
		};
	}

	async list(name: ListName, from: number): Promise<List> {
		const found = listOf(name, (await this.#load()).book);
		if (found === undefined) throw new Problem("This list isn't there any more.");
		const { named, rows } = found;
		return { ...named, total: rows.length, rows: rows.slice(count(from), count(from) + LIST_PAGE) };
	}

	async find(asked: string): Promise<Found> {
		const loaded = await this.#load();
		const found = (more: Partial<Found>): Found => ({
			post: null,
			sure: false,
			list: null,
			rows: [],
			collections: [],
			...more,
		});
		const link = linkIn(asked);
		if (link === undefined) {
			const name = listIn(asked, loaded.book);
			if (name === "collections") return found({ collections: loaded.book.collections.map(({ about }) => about) });
			const list = name && listOf(name, loaded.book);
			if (list) return found({ list: list.named, rows: list.rows.slice(0, ROWS_MAX) });
			return found({
				rows: rowsOf(loaded.search.wish(asked, ROWS_MAX)),
				collections: collectionsFor(asked, loaded.book),
			});
		}
		const known = link.kind === "other" ? await follow(this.#leads, link.url) : link;
		if (known?.kind === "collection") {
			const list = listOf({ of: "collection", name: known.slug }, loaded.book);
			return list === undefined ? found({}) : found({ list: list.named, rows: list.rows.slice(0, ROWS_MAX) });
		}
		if (known?.kind === "post") return found(await this.#findPost(loaded, known));
		if (known !== undefined) {
			const entries = await this.#behind(loaded, known);
			return found({ sure: entries.length === 1, rows: rowsOf(entries) });
		}
		// A link to a site we don't know: the words around it, if any, are all there is to go by.
		const words = asked.replace(/https?:\/\/\S+/giu, " ");
		return found({ rows: rowsOf(loaded.search.wish(words, ROWS_MAX)) });
	}

	/** Which plugins of the list this Pi's sources are, and the newer version of those Pi doesn't look after itself. */
	async have(sources: readonly Installed[]): Promise<Have[]> {
		const { book } = await this.#load();
		const all = await Promise.all(
			sources.map(async (each): Promise<Have[]> => {
				const { found, at } = fromSource(each, book);
				const [entry, ...others] = found;
				if (entry === undefined) return [];
				const [own, now] =
					at === "" ? ["", ""] : await Promise.all([at, "HEAD"].map((ref) => this.#version(entry, ref)));
				return [
					{
						source: each.source,
						row: entry.row,
						others: others.length,
						version: own ?? "",
						newer: isLater(own ?? "", now ?? "") ? (now ?? "") : "",
					},
				];
			}),
		);
		return all.flat();
	}

	/** What the plugin.json at `ref` calls its version; "" when it can't be read. */
	async #version({ repo, path }: Entry, ref: string): Promise<string> {
		const folder = path === "" ? "" : `${path.split("/").map(encodeURIComponent).join("/")}/`;
		const address = `https://raw.githubusercontent.com/${repo}/${ref}/${folder}plugin.json`;
		const kept = this.#versions.get(address);
		if (kept !== undefined && Date.now() < kept.until) return kept.version;
		const version = await get(this.#fetch, address, MANIFEST_MAX, { redirect: "error" })
			.then((bytes) => oneLine(String((JSON.parse(bytes.toString("utf8")) as { version?: unknown }).version), 64))
			.catch(() => "");
		this.#versions.set(address, {
			version,
			until: ref === "HEAD" ? Date.now() + FRESH_MS : Number.POSITIVE_INFINITY,
		});
		return version;
	}

	async pictures(keys: readonly string[]): Promise<Picture[]> {
		const loaded = await this.#load();
		const found = await Promise.all(
			[...new Set(keys)].map(async (key) => {
				const entry = loaded.book.byKey.get(key.trim().toLowerCase());
				return { key, data: entry === undefined ? "" : await this.#picture(entry) };
			}),
		);
		return found.filter(({ data }) => data !== "");
	}

	async #findPost(loaded: Loaded, link: { id: string; url: string }): Promise<Pick<Found, "post" | "sure" | "rows">> {
		const read = await readPost(this.#fetch, link);
		const post = { url: read.url, author: read.author, text: read.text };
		const said = [read];
		let { linked, quoted } = await this.#linkedIn(loaded, read, link.id);
		if (linked.length === 0 && quoted !== undefined) {
			// "Look at this" about another post: that one says what it is.
			const other = await readPost(this.#fetch, quoted).catch(() => undefined);
			if (other !== undefined) {
				said.push(other);
				({ linked } = await this.#linkedIn(loaded, other, quoted.id));
			}
		}
		if (linked.length === 1) return { post, sure: true, rows: rowsOf(linked) };
		const words = said
			.map((one) => one.text.replace(/(?:https?:\/\/|pic\.(?:x|twitter)\.com)\S*/giu, " "))
			.join("\n");
		const makers = said.flatMap(({ author, name }) => [author, name]);
		// Linked a project with several: all of them, those the post speaks of first.
		const among = linked.length > 0 ? linked : undefined;
		return {
			post,
			sure: false,
			rows: rowsOf(loaded.search.post(words, makers, among ? SAME_REPO_MAX : ROWS_MAX, among)),
		};
	}

	/** The plugins a post links to, and the first other post it links to. */
	async #linkedIn(
		loaded: Loaded,
		{ links }: ReadPost,
		id: string,
	): Promise<{ linked: Entry[]; quoted: Extract<Link, { kind: "post" }> | undefined }> {
		const led = await Promise.all(links.slice(0, LINKS_MAX).map((url) => follow(this.#leads, url)));
		const behind = await Promise.all(
			led.map((to) => (to === undefined ? [] : this.#behind(loaded, to).catch((): Entry[] => []))),
		);
		return {
			linked: [...new Set(behind.flat())],
			quoted: led.find((to) => to?.kind === "post" && to.id !== id) as Extract<Link, { kind: "post" }> | undefined,
		};
	}

	/** The plugins of the catalogue a known link leads to: one when it means one. */
	async #behind(loaded: Loaded, link: Link): Promise<Entry[]> {
		if (link.kind === "plugin") {
			const entry = loaded.book.byKey.get(link.key.toLowerCase());
			return entry === undefined ? [] : [entry];
		}
		if (link.kind === "maker") {
			const maker = link.name.toLowerCase();
			return loaded.book.entries
				.filter(({ row }) => row.maker.toLowerCase() === maker)
				.sort((a, b) => b.row.stars - a.row.stars)
				.slice(0, SAME_REPO_MAX);
		}
		let project: Link | undefined = link;
		if (project.kind === "npm") {
			project = await repositoryOf(this.#fetch, project.name).catch(() => {
				throw new Problem("npm doesn't show this package. It may not exist, or npm can't be reached right now.");
			});
		}
		return project?.kind === "github" ? meant(loaded.book.entries, project).slice(0, SAME_REPO_MAX) : [];
	}

	async #load(): Promise<Loaded> {
		const book = await this.#shelf.book();
		if (this.#loaded?.book !== book) {
			const list = book.entries.map((entry) => {
				const { title, text, kind, key, maker, stars } = entry.row;
				return { of: entry, title, text, kind, where: key, maker, stars };
			});
			this.#loaded = { book, search: new Search(list) };
		}
		return this.#loaded;
	}

	#picture(entry: Entry): Promise<string> {
		const { key } = entry.row;
		const kept = this.#pictures.get(key);
		if (kept !== undefined && (kept.data !== "" || Date.now() < kept.until)) {
			this.#pictures.delete(key);
			this.#pictures.set(key, kept);
			return Promise.resolve(kept.data);
		}
		const running = this.#picturing.get(key);
		if (running !== undefined) return running;
		const asked = this.#findPicture(entry)
			.then((data) => {
				this.#keep(key, data);
				return data;
			})
			.finally(() => this.#picturing.delete(key));
		this.#picturing.set(key, asked);
		return asked;
	}

	#keep(key: string, data: string): void {
		this.#pictureSize += data.length - (this.#pictures.get(key)?.data.length ?? 0);
		this.#pictures.delete(key);
		this.#pictures.set(key, { data, until: Date.now() + FRESH_MS });
		for (const [oldest, { data: old }] of this.#pictures) {
			if (this.#pictureSize <= PICTURES_MAX) break;
			this.#pictures.delete(oldest);
			this.#pictureSize -= old.length;
		}
	}

	async #findPicture({ row, repo, path }: Entry): Promise<string> {
		const shown = (await this.#load()).book.pictures.get(row.key.toLowerCase());
		if (shown !== undefined) {
			const data = await this.#image(shown);
			if (data !== "") return data;
		}
		for (const folder of path === "" ? [""] : [path, ""]) {
			const top = `https://raw.githubusercontent.com/${repo}/HEAD/`;
			const beside = `${top}${folder === "" ? "" : `${folder.split("/").map(encodeURIComponent).join("/")}/`}`;
			for (const name of ["README.md", "readme.md"]) {
				const readme = await get(this.#fetch, beside + name, README_MAX, { redirect: "error" }).catch(
					() => undefined,
				);
				if (readme === undefined) continue;
				for (const address of picturesIn(readme.toString("utf8"), { beside, top }).slice(0, 4)) {
					const data = await this.#image(address);
					if (data !== "") return data;
				}
				break;
			}
		}
		return "";
	}

	/** A picture as a data address, or "" when it can't be had or its bytes are no picture. */
	async #image(address: string): Promise<string> {
		const bytes = await get(this.#fetch, address, PICTURE_MAX, { redirect: "error" }).catch(() => undefined);
		const type = bytes && typeOf(bytes);
		return type ? `data:${type};base64,${bytes.toString("base64")}` : "";
	}
}

const rowsOf = (entries: readonly Entry[]): Row[] => entries.map(({ row }) => row);
