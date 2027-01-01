// What the page knows of the server: the owner's Remixer, plugins and pictures seen before, and what is installed.
// Kept outside React: Pi draws its whole page anew when a plugin comes or goes.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Contract,
	type ParamsOf,
	type Reference,
} from "@earendil-works/pi-roam/v1";
import { ControlPlugins, type SourceRow } from "@earendil-works/pi-roam/v1/control";
import { useHeld, useHost, useMe } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { type Detail, type Have, Remixer, type Row } from "./contract.ts";

export type PageHost = ReturnType<typeof useHost>;

/** Calls an object for as long as the page lives, not just the component that asked. */
export async function using<C extends Contract, T>(
	host: PageHost,
	Type: C,
	params: ParamsOf<C>,
	call: (ref: Reference<C>, ctx: Context) => Promise<T>,
): Promise<T> {
	const ref = await host.get(Type, params, BACKGROUND_CONTEXT);
	try {
		return await call(ref, BACKGROUND_CONTEXT);
	} finally {
		(ref as { release(): void }).release();
	}
}

/** Something components follow. */
export function signal() {
	const listeners = new Set<() => void>();
	let version = 0;
	return {
		changed() {
			version++;
			for (const listener of listeners) listener();
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		version: () => version,
	};
}

export function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

const NO_READ = [] as const;

export function useRemixer() {
	return useHeld(Remixer, useOwner() ? {} : undefined, NO_READ);
}

// Rows and details, by key

const rows = new Map<string, Row>();
const details = new Map<string, Detail>();
const seen = signal();

export function keepRows(found: readonly Row[]): void {
	// Why one is in a collection is said there alone.
	for (const { why: _, ...row } of found) rows.set(row.key, row);
	seen.changed();
}

export async function readDetail(host: PageHost, key: string): Promise<Detail> {
	const detail = await using(host, Remixer, {}, (remixer, ctx) => remixer.plugin({ key }, ctx));
	details.set(key, detail);
	keepRows([detail.row]);
	return detail;
}

/** Its page on RoamHub. */
export const pageOf = (key: string): string =>
	`https://roamhub.dev/p/${key.split("/").map(encodeURIComponent).join("/")}`;

/** Its page on GitHub, from its key alone. */
export function linkOf(key: string): string {
	const [owner, repo, ...folder] = key.split("/");
	return `https://github.com/${owner}/${repo}${folder.length === 0 ? "" : `/tree/HEAD/${folder.join("/")}`}`;
}

async function readRow(host: PageHost, key: string): Promise<Row> {
	const found = await using(host, Remixer, {}, (remixer, ctx) => remixer.find({ text: key }, ctx));
	return found.rows.find((row) => row.key === key) ?? (await readDetail(host, key)).row;
}

/** The plugins with these keys: `null` for one that can't be read any more, `undefined` while it loads. */
export function useRows(keys: readonly string[]): readonly (Row | null | undefined)[] {
	const host = useHost();
	const owner = useOwner();
	useSyncExternalStore(seen.subscribe, seen.version);
	const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
	const all = keys.join("\n");
	useEffect(() => {
		if (!owner) return;
		for (const key of all.split("\n").filter((key) => key !== "" && !rows.has(key)))
			readRow(host, key).then(
				(row) => keepRows([row]),
				() => setGone((before) => new Set(before).add(key)),
			);
	}, [host, owner, all]);
	return keys.map((key) => rows.get(key) ?? (gone.has(key) ? null : undefined));
}

// Pictures, once they come into view; each by itself, so the first shows while the others are on their way

const AT_ONCE = 4;
/** A picture's data; empty where there is none. */
const pictures = new Map<string, string>();
const drawn = signal();
const wanted = new Set<string>();
const waiting: string[] = [];
let fetching = 0;

function want(host: PageHost, key: string): void {
	if (pictures.has(key) || wanted.has(key)) return;
	wanted.add(key);
	waiting.push(key);
	if (fetching < AT_ONCE) void fetchWaiting(host);
}

async function fetchWaiting(host: PageHost): Promise<void> {
	fetching++;
	for (let key = waiting.shift(); key !== undefined; key = waiting.shift()) {
		try {
			const keys = [key];
			const [found] = await using(host, Remixer, {}, (remixer, ctx) => remixer.pictures({ keys }, ctx));
			pictures.set(key, found?.data.startsWith("data:image/") ? found.data : "");
		} catch {
			// No picture is no trouble: the drawn one stays, and the next look asks again.
		}
		wanted.delete(key);
		drawn.changed();
	}
	fetching--;
}

/** The plugin's picture, asked for once the element with `see` comes near the screen. */
export function usePicture(key: string): { readonly picture: string; readonly see: (element: Element | null) => void } {
	const host = useHost();
	const picture = useSyncExternalStore(drawn.subscribe, () => pictures.get(key) ?? "");
	const see = useCallback(
		(element: Element | null) => {
			if (element === null || pictures.has(key)) return;
			const observer = new IntersectionObserver(
				(entries) => {
					if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
					observer.disconnect();
					want(host, key);
				},
				{ rootMargin: "200px" },
			);
			observer.observe(element);
			return () => observer.disconnect();
		},
		[host, key],
	);
	return { picture, see };
}

// What this Pi has

const SOURCES = ["sources"] as const;
const FULL_COMMIT = /^[\da-f]{40}$/u;
/** Where this plugin puts the ones Pi can't take in one step: a folder that says its commit. */
const OWN_FOLDER = /^dir:.*\/pi-plugins\/[^/]+-([\da-f]{40})\/[^/]+$/u;

/** The commit a source stays at, where Pi doesn't look for a newer one itself; else empty. */
export function staysAt({ source, pinned, running }: SourceRow): string {
	const folder = OWN_FOLDER.exec(source)?.[1];
	if (folder !== undefined) return folder;
	return pinned && running?.kind === "git" && running.ref.kind === "commit" ? running.commit : "";
}

/** The commit a source runs; empty where it isn't known. */
export function runsAt(source: SourceRow): string {
	const at = source.running?.kind === "git" ? source.running.commit : staysAt(source);
	return FULL_COMMIT.test(at) ? at : "";
}

const haves = new Map<string, Have>();
const had = signal();
let asked = "";

/** What of the list this Pi's sources are; asked again when they change. */
export function useHaves(): readonly { readonly source: SourceRow; readonly have: Have }[] {
	const host = useHost();
	const sources = useSources();
	useSyncExternalStore(had.subscribe, had.version);
	const wanted = JSON.stringify(sources.map((each) => ({ source: each.source, commit: staysAt(each) })));
	useEffect(() => {
		if (wanted === "[]" || wanted === asked) return;
		asked = wanted;
		using(host, Remixer, {}, (remixer, ctx) => remixer.have({ sources: JSON.parse(wanted) }, ctx)).then(
			(found) => {
				haves.clear();
				for (const have of found) haves.set(have.source, have);
				keepRows(found.map(({ row }) => row));
				had.changed();
			},
			() => {
				// The list can't be read now: the next visit asks again.
				asked = "";
			},
		);
	}, [host, wanted]);
	return sources.flatMap((source) => {
		const have = haves.get(source.source);
		return have === undefined ? [] : [{ source, have }];
	});
}

/** Draws whoever calls it again when what is known of this Pi's sources changes. */
export const useHaveChanges = (): number => useSyncExternalStore(had.subscribe, had.version);

/** Whether a newer version is out: as Pi's own check found, or ours where Pi makes none. */
export function hasNewer(source: SourceRow): boolean {
	return source.update?.result.kind === "available" || (haves.get(source.source)?.newer ?? "") !== "";
}

/** Where plugins were installed from; none for people who aren't owners. */
export function useSources(): readonly SourceRow[] {
	const hold = useHeld(ControlPlugins, useOwner() ? {} : undefined, SOURCES);
	return hold.kind === "ready" ? hold.held.data.sources.rows : NONE;
}
const NONE: readonly SourceRow[] = [];

/** Whether a source is this very plugin's: its repository, or where the server puts what it downloads of it. */
export function isFrom(key: string, { source }: SourceRow): boolean {
	const [owner, repo = "", ...path] = key.toLowerCase().split("/");
	const folder = path.length === 0 ? repo : path.join("+");
	const from = source.toLowerCase();
	return (
		from.replace(/(?:\.git)?(?:[@#][^/]*)?$/, "").endsWith(`github.com/${owner}/${repo}`) ||
		(from.includes(`/${owner}--${repo}-`) && from.endsWith(`/${folder}`))
	);
}

/** The source this Pi has the plugin from; also one from elsewhere with the plugin's name, where that was read before. */
export function sourceOf(key: string, sources: readonly SourceRow[]): SourceRow | undefined {
	const name = details.get(key)?.name;
	const named = (each: SourceRow) => name === undefined || (each.plugins as readonly string[]).includes(name);
	return (
		sources.find((each) => isFrom(key, each) && named(each)) ?? (name === undefined ? undefined : sources.find(named))
	);
}
