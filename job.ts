// The sheet that is open and the install or removal under way: outside React, because Pi draws its whole page anew each
// time a plugin comes or goes, in the middle of just that.

import type { Rollout } from "@earendil-works/pi-roam/v1";
import {
	ControlPlugins,
	type InstallAnswer,
	outcomeUnsettled,
	recordFailed,
	type SourcePreview,
	type SourceRow,
} from "@earendil-works/pi-roam/v1/control";
import { useSyncExternalStore } from "react";
import { type Changes, type Detail, type Mine, Remixer, type Row } from "./contract.ts";
import { isFrom, type PageHost, readDetail, runsAt, signal, staysAt, using } from "./hold.ts";

/** Why it stopped: an error, words of Pi's, or a message of ours. */
export type Why =
	| { readonly error: unknown }
	| { readonly words: string }
	| { readonly key: "listed" | "notStarted" | "moved" | "back" }
	/** Pi couldn't fetch the packages it needs. */
	| { readonly npm: string }
	/** Installed, but it doesn't run yet. */
	| { readonly after: string | null };

export type Getting = {
	readonly kind: "get";
	readonly row: Row;
	readonly step:
		| "reading"
		| "checking"
		| "ready"
		| "installing"
		| "installed"
		| "has"
		| "updating"
		| "updated"
		| "removing"
		| "removed"
		| "stopped";
	readonly detail?: Detail;
	readonly preview?: Extract<SourcePreview, { kind: "ready" }>;
	/** What is new since the version this Pi has; null when that can't be told. */
	readonly changes?: Changes | null;
	readonly why?: Why;
	readonly restart?: boolean;
};

export type Sheet =
	| Getting
	| { readonly kind: "remix"; readonly row: Row }
	| { readonly kind: "share"; readonly mine: Mine }
	| { readonly kind: "news"; readonly mine: Mine };

let open: Sheet | undefined;
const changes = signal();

function set(next: Sheet | undefined): void {
	open = next;
	changes.changed();
}

export const useOpenSheet = (): Sheet | undefined => useSyncExternalStore(changes.subscribe, () => open);
export const openSheet = (sheet: Exclude<Sheet, Getting>): void => set(sheet);

/** One visit of the Get sheet; an answer for one that was closed changes nothing. */
let visit = 0;

export function closeSheet(host: PageHost): void {
	if (open?.kind === "get" && open.step === "ready" && open.preview !== undefined) drop(host, open.preview.ticket);
	visit++;
	set(undefined);
}

/** Has Pi throw away what it looked up. */
function drop(host: PageHost, ticket: string): void {
	// Pi forgets it by itself after an hour.
	using(host, ControlPlugins, {}, (control, ctx) => control.cancel({ ticket }, ctx)).catch(() => {});
}

type Ready = Extract<SourcePreview, { kind: "ready" }>;

/** Where Pi gets the very version that was read: its repository, or a folder with its code. */
async function placeOf(host: PageHost, { row, install, commit }: Detail): Promise<string> {
	// Without the commit Pi looks for newer versions by itself; whether it got the one read is checked below.
	if (install !== null) return install.replace(/@[\da-f]{40}$/u, "");
	return (await using(host, Remixer, {}, (remixer, ctx) => remixer.download({ key: row.key, commit }, ctx))).folder;
}

/** Has Pi look up the version that was read; anything else is why not. */
async function lookUp(host: PageHost, detail: Detail): Promise<Ready | Why> {
	const source = await placeOf(host, detail);
	const preview = await using(host, ControlPlugins, {}, (control, ctx) => control.lookUp({ source }, ctx));
	if (preview.kind === "listed") return { key: "listed" };
	if (preview.kind !== "ready") return /\bnpm\b/u.test(preview.why) ? { npm: preview.why } : { words: preview.why };
	if (preview.artifact.kind !== "git" || preview.artifact.commit === detail.commit) return preview;
	drop(host, preview.ticket);
	return { key: "moved" };
}

const isReady = (found: Ready | Why): found is Ready => "kind" in found;

/** Opens the sheet: reads the plugin, then has Pi look it up. Installs nothing. */
export async function getPlugin(host: PageHost, row: Row): Promise<void> {
	const mine = ++visit;
	const show = (change: Partial<Getting>) => {
		if (mine === visit && open?.kind === "get") set({ ...open, ...change });
	};
	set({ kind: "get", row, step: "reading" });
	try {
		// Its maker may send a newer version in the very moment between: that one is read too, once.
		for (const last of [false, true]) {
			const detail = await readDetail(host, row.key);
			show({ detail, row: { ...row, ...detail.row }, step: detail.installed ? "has" : "checking" });
			if (detail.installed || mine !== visit) return;
			const found = await lookUp(host, detail);
			if (isReady(found)) {
				if (mine !== visit) return drop(host, found.ticket);
				return show({ step: "ready", preview: found });
			}
			if (!("key" in found) || found.key !== "moved" || last) return show({ step: "stopped", why: found });
		}
	} catch (error) {
		show({ step: "stopped", why: { error } });
	}
}

/** Reads what is new since the version this Pi has, for the open sheet. */
export async function compare(host: PageHost, { row }: Getting, source: SourceRow): Promise<void> {
	const mine = visit;
	const from = runsAt(source);
	const changes =
		from === ""
			? null
			: await using(host, Remixer, {}, (remixer, ctx) => remixer.changes({ key: row.key, from }, ctx)).catch(
					() => null,
				);
	if (mine === visit && open?.kind === "get") set({ ...open, changes });
}

/** Whether this plugin may bring a source up to date: one the owner added here, not one a file of theirs names. */
export const mayUpdate = (source: SourceRow): boolean =>
	source.listing.layer === "app" && (staysAt(source) !== "" || (source.running?.kind === "git" && !source.pinned));

/** Why an install didn't end with the plugin running; undefined: it did. */
function whyNot(answer: InstallAnswer): Why | undefined {
	if (answer.kind === "listed") return { key: "listed" };
	if (answer.kind !== "installed") return { words: answer.why };
	const { outcome, rollout } = answer;
	if (outcomeUnsettled(outcome)) return { after: outcome.why };
	return rolledOut(rollout);
}

function rolledOut(rollout: Rollout): Why | undefined {
	if (rollout.kind === "owed") return { after: rollout.why };
	return rollout.kind === "applied" && rollout.record !== null && recordFailed(rollout.record)
		? { after: null }
		: undefined;
}

/** Installs what Pi looked up: only from the person's press. */
export async function install(host: PageHost, { row, preview }: Getting): Promise<void> {
	if (preview === undefined) return;
	const mine = visit;
	const show = (change: Partial<Getting>) => {
		if (mine === visit && open?.kind === "get") set({ ...open, ...change });
	};
	show({ step: "installing", preview: undefined });
	try {
		const answer = await using(host, ControlPlugins, {}, (control, ctx) =>
			control.install({ ticket: preview.ticket, turnOn: preview.offered }, ctx),
		);
		const why = whyNot(answer);
		show(
			why === undefined
				? { step: "installed", restart: answer.kind === "installed" && answer.restartNeeded }
				: { step: "stopped", why },
		);
	} catch (error) {
		// The answer can get lost while Pi loads the plugin: whether it is there says how it went.
		const there = await readDetail(host, row.key).then(
			({ installed }) => installed,
			() => false,
		);
		show(there ? { step: "installed" } : { step: "stopped", why: { error } });
	}
}

/** Puts the newer version that was read in the place of the one this Pi has: only from the person's press. */
export async function update(host: PageHost, { row, detail }: Getting, source: SourceRow): Promise<void> {
	if (detail === undefined || !mayUpdate(source)) return;
	const mine = visit;
	const show = (change: Partial<Getting>) => {
		if (mine === visit && open?.kind === "get") set({ ...open, ...change });
	};
	show({ step: "updating", why: undefined });
	try {
		const why = await (staysAt(source) === "" ? follow(host, detail, source) : replace(host, detail, source));
		show(why === undefined ? { step: "updated" } : { step: "stopped", why });
	} catch (error) {
		// The answer can get lost while Pi loads the plugin: what runs now says how it went.
		const now = await using(host, ControlPlugins, {}, (control, ctx) => control.checkUpdates({}, ctx)).catch(
			() => [],
		);
		const there = now.some((each) => isFrom(row.key, each) && runsAt(each) === detail.commit);
		show(there ? { step: "updated" } : { step: "stopped", why: { error } });
	}
}

/** Pi's own update, when what it would fetch is what was read. */
async function follow(host: PageHost, detail: Detail, { source }: SourceRow): Promise<Why | undefined> {
	return using(host, ControlPlugins, {}, async (control, ctx) => {
		const found = (await control.checkUpdates({}, ctx)).find((each) => each.source === source)?.update?.result;
		if (found?.kind === "blocked") return { words: found.needs };
		if (found?.kind === "failed") return { words: found.why };
		if (found?.kind !== "available" || found.to.kind !== "git" || found.to.commit !== detail.commit)
			return { key: "moved" };
		const { sources, rollout } = await control.update({ source }, ctx);
		const left = sources.map(({ outcome }) => outcome).find(outcomeUnsettled);
		return left === undefined ? rolledOut(rollout) : { words: left.why };
	});
}

/** A source that stays at one commit is taken out and the new one put in; should that fail, the old one comes back. */
async function replace(host: PageHost, detail: Detail, old: SourceRow): Promise<Why | undefined> {
	const control = <T>(call: Parameters<typeof using<typeof ControlPlugins, T>>[3]) =>
		using(host, ControlPlugins, {}, call);
	// Downloaded before anything is taken out.
	await placeOf(host, detail);
	const out = await control((plugins, ctx) => plugins.removeSource({ source: old.source }, ctx));
	const stuck = out.sources.map(({ outcome }) => outcome).find(outcomeUnsettled);
	if (stuck !== undefined) return { words: stuck.why };
	const put = async (found: Ready | Why): Promise<Why | undefined> =>
		isReady(found)
			? whyNot(
					await control((plugins, ctx) => plugins.install({ ticket: found.ticket, turnOn: found.offered }, ctx)),
				)
			: found;
	const why = await put(await lookUp(host, detail).catch((error: unknown) => ({ error }))).catch((error: unknown) => ({
		error,
	}));
	if (why === undefined || "after" in why) return why;
	const before = old.source.startsWith("git:") ? `${old.source}@${staysAt(old)}` : old.source;
	const again = await control((plugins, ctx) => plugins.lookUp({ source: before }, ctx));
	if (again.kind === "ready" && (await put(again)) === undefined) return { key: "back" };
	return why;
}

export async function remove(host: PageHost, { row }: Getting, { source }: SourceRow): Promise<void> {
	const mine = visit;
	const show = (change: Partial<Getting>) => {
		if (mine === visit && open?.kind === "get") set({ ...open, ...change });
	};
	show({ step: "removing" });
	try {
		const answer = await using(host, ControlPlugins, {}, (control, ctx) => control.removeSource({ source }, ctx));
		const left = answer.sources.map(({ outcome }) => outcome).find(outcomeUnsettled);
		show(left === undefined ? { step: "removed" } : { step: "stopped", why: { words: left.why } });
	} catch (error) {
		const there = await readDetail(host, row.key).then(
			({ installed }) => installed,
			() => true,
		);
		show(there ? { step: "stopped", why: { error } } : { step: "removed" });
	}
}
