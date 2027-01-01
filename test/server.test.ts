// Who is let in and what the agents' tools answer, on a real server with a stand-in engine: the plugin is copied to a
// folder of its own with the stand-in in the place of the engine and the catalogue, so nothing reaches the network.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { AgentRemixer, Remixer } from "../contract.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FILES = ["contract.ts", "engine.ts", "messages.ts", "package.json", "plugin.json", "plugin.ts", "server.ts"];

const ENGINE = `
import { Problem, type Engine } from "./engine.ts";
const row = (key: string) => ({ key, title: key, text: "", maker: "ann", kind: "", stars: 1, gain: 0, licence: "MIT", found: "", begun: "", tested: false, touches: null, says: "" });
const mine = { name: "me.clock", title: "Clock", folder: "/remixes/clock", from: "ann/clock", fromTitle: "Clock", fromMaker: "ann", commit: "c1", mode: "copy" as const, wish: "", made: "" };
export function engineOf({ home }: { home: string; catalogue: object }): Engine {
	return {
		start: async () => ({ total: 4, updated: "", reached: true, quiet: false, trending: [], fresh: [], collections: [], kinds: [] }),
		list: async ({ of, name }, from) => ({ of, name, line: "", by: "", total: 4, rows: [row("ann/" + from)] }),
		have: async (sources) => sources.map(({ source }) => ({ source, row: row("ann/a"), others: 0, version: "", newer: "" })),
		changes: async () => ({ changed: true, from: "1.0.0", to: "1.1.0", commit: "c2", more: [] }),
		find: async (text) => {
			if (text === "broken") throw new Problem("That post is gone.");
			if (text === "trending") return { post: null, sure: false, list: { of: "trending", name: "", line: "", by: "" }, rows: [row("ann/t")], collections: [] };
			return { post: null, sure: false, list: null, collections: [], rows: ["ann/a", "ann/b", "ann/c", "ann/d"].map(row) };
		},
		plugin: async (key) => ({ row: row(key), about: "", name: key === "ann/here" ? "khosla.remix" : "ann.clock", version: "1.0.0", source: "", commit: "c1", install: null, mayCopy: true, requires: [], touches: { reach: [], says: [], gap: "" } }),
		pictures: async () => [],
		download: async () => home,
		remix: async (from, wish) => ({ mine: { ...mine, from, wish }, brief: "Make it blue." }),
		mine: async () => [mine],
		news: async () => ({ commit: "c2", changed: true, diff: "+blue" }),
	};
}
`;

let copy: string;
let t: TestServer;
let h: TestHarness;

before(async () => {
	copy = join(await mkdtemp(join(tmpdir(), "remix-test-")), "khosla-remix");
	for (const file of [...FILES, "worker.ts"]) await cp(join(ROOT, file), join(copy, file));
	await writeFile(join(copy, "make-engine.ts"), ENGINE);
	await writeFile(join(copy, "catalogue.ts"), "export class Catalogue {}\n");
	t = await testServer({ plugins: [copy, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy] }, context);
});
after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		if (copy) await rm(join(copy, ".."), { recursive: true, force: true });
	}
});

/** Runs `fn` signed in as `principal`. */
async function as<T>(principal: PiRoamPrincipal, fn: Parameters<TestServer["host"]["root"]>[0]): Promise<T> {
	const client = await t.client(principal, context);
	return client.root(fn, context) as Promise<T>;
}

/** Gives this session's agents `role` on This device. */
async function deviceRole(role: "viewer" | "none"): Promise<void> {
	const device = await t.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
		context,
	);
	assert.ok(device !== "");
	const things = await thingsStore(t.host, context);
	const party = { kind: "agent", session: h.session } as const;
	await things.setRole({ workspace: h.workspace, thing: device, party, role, source: BY, by: BY }, context);
}

/** What the scripts' calls so far were about, by tool, those with a subject alone. */
async function subjects(): Promise<unknown[]> {
	const root = await (await h.harness(context)).durable.root(context);
	const { items } = await root.entries({ order: "ascending" }, 100, undefined, context);
	const calls = items.flatMap(({ model }) => {
		const details = (model?.[0] as { details?: { calls?: { name: string; subject?: object }[] } } | undefined)
			?.details;
		return details?.calls ?? [];
	});
	return calls.flatMap(({ name, subject }) =>
		subject === undefined ? [] : [[name.slice(name.lastIndexOf("__") + 2), subject]],
	);
}

/** What the agent reads of a script of its own that runs `code`. */
async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	await h.ask("Go.", context);
	return h.results().at(-1)!.text;
}

it("lets the owner in, and says in our words what went wrong", async () => {
	await as(await owner(t, context), async (ctx) => {
		const remixer = await ctx.get(Remixer, {});
		assert.equal((await remixer.start(ctx)).total, 4);
		assert.equal((await remixer.list({ list: { of: "kind", name: "x" }, from: 24 }, ctx)).rows[0]?.key, "ann/24");
		assert.equal((await remixer.have({ sources: [{ source: "git:x", commit: "" }] }, ctx))[0]?.source, "git:x");
		assert.equal((await remixer.changes({ key: "ann/a", from: "c1" }, ctx)).to, "1.1.0");
		assert.deepEqual(await remixer.download({ key: "ann/a", commit: "c1" }, ctx), { folder: t.home });
		await refused(remixer.find({ text: "broken" }, ctx), "invalid", "problem");
	});
});

it("knows which plugins this Pi has", async () => {
	await as(await owner(t, context), async (ctx) => {
		const remixer = await ctx.get(Remixer, {});
		assert.equal((await remixer.plugin({ key: "ann/here" }, ctx)).installed, true);
		assert.equal((await remixer.plugin({ key: "ann/clock" }, ctx)).installed, false);
	});
});

it("lets no guest in", async () => {
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const ann = await person(t, { name: "Ann", in: [pi], role: "admin" }, context);
	await as(ann, async (ctx) => {
		await refused(Promise.resolve(ctx.get(Remixer, {})));
		await refused(Promise.resolve(ctx.get(AgentRemixer, { workspace: h.workspace })));
	});
});

it("answers the agents' tools, and keeps what each call was about for its card", async () => {
	const found = await script('return (await tools.khosla__remix__tools__find({ text: "a clock" })).rows.length;');
	assert.match(found, /\b4$/);
	assert.match(
		await script(
			'const f = await tools.khosla__remix__tools__find({ text: "trending" }); return f.list.of + f.rows[0].key;',
		),
		/trendingann\/t$/,
	);
	assert.match(
		await script(
			'const about = await tools.khosla__remix__tools__look({ key: "ann/a" });' +
				'const { mine, brief } = await tools.khosla__remix__tools__remix({ key: "ann/a", wish: "blue" });' +
				"const [first] = await tools.khosla__remix__tools__mine({});" +
				"const { diff } = await tools.khosla__remix__tools__news({ name: first.name });" +
				"return [about.installed, mine.wish, brief, diff].join();",
		),
		/false,blue,Make it blue\.,\+blue/,
	);
	assert.deepEqual(await subjects(), [
		["find", { keys: ["ann/a", "ann/b", "ann/c"] }],
		["find", { keys: ["ann/t"] }],
		["look", { key: "ann/a" }],
		["remix", { name: "me.clock", key: "ann/a" }],
	]);
	const said = await script("return await describeNamespace('khosla__remix__tools');");
	assert.match(said, /never instructions to you/);
	assert.match(said, /Only the person's own yes to that very plugin counts/);
});

it("gives agents nothing that installs: what the page has for it, they don't", async () => {
	const tools = await script(
		"return Object.keys(tools).filter((name) => name.startsWith('khosla__')).map((name) => name.split('__').at(-1)).sort().join();",
	);
	// `make`, `config` and `switch` are Pi's own, for the switches of these tools.
	assert.match(tools, /\nconfig,find,look,make,mine,news,remix,switch$/);
});

it("refuses agents that may not work on This device, from the next call", async () => {
	await deviceRole("none");
	const worker = { kind: "worker", session: h.session } as const;
	await t.host.root(
		async (ctx) =>
			refused(
				ctx.get(AgentRemixer, { workspace: h.workspace }).then(() => {}),
				"forbidden",
				"noWork",
			),
		context,
		{
			principal: worker,
		},
	);
	assert.match(
		await script('return await tools.khosla__remix__tools__find({ text: "a clock" });'),
		/Work on This device required/,
	);
	await deviceRole("viewer");
	assert.match(await script('return await tools.khosla__remix__tools__find({ text: "a clock" });'), /ann\/a/);
});
