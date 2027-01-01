// The page with stand-in answers in place of the map, GitHub and Pi's installs; everything else is a real Pi.
// roam-test: server test/page/page.node.ts

import assert from "node:assert/strict";
import { it } from "node:test";
import type { SourceRow } from "@earendil-works/pi-roam/v1/control";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { buildBrief, RemixAppView } from "../../app.tsx";
import { CallPlugins, keysOf } from "../../card.tsx";
import { videoType } from "../../clip.ts";
import type { Changes, Detail, Found, List, ListName, Mine, Row, Start, What } from "../../contract.ts";
import { isFrom } from "../../hold.ts";
import { closeSheet, compare, type Getting, getPlugin, update, useOpenSheet } from "../../job.ts";
import { composeOnX, fitted, lengthOnX } from "../../post.ts";
import type { Place } from "../../route.ts";
import { PlaceRoute } from "../../route.ts";
import { linesOf, touchOf } from "../../touch.ts";
import { modelIn, remixFolder } from "./page.node.ts";

const row = (key: string, more: Partial<Row> = {}): Row => ({
	key,
	title: key.split("/").at(-1)!,
	text: `What ${key} does`,
	maker: key.split("/")[0]!,
	kind: "Voice & media",
	stars: 3,
	gain: 0,
	licence: "MIT",
	found: "2026-12-28",
	begun: "",
	tested: false,
	touches: null,
	says: "",
	...more,
});
const LAMP = row("ann/lamp", {
	touches: ["commands", "network", "page"],
	says: "Runs programs on your computer (git). Goes online (api.x.com). Uses your microphone.",
	gain: 2,
});
const RADIO = row("bob/radio", { licence: "", stars: 0 });
const detail = (of: Row, more: Partial<Detail> = {}): Detail => ({
	row: of,
	about: `${of.text}, in full`,
	name: `test.${of.title}`,
	version: "1.0.0",
	source: `https://github.com/${of.key}`,
	commit: "a".repeat(40),
	install: `git:github.com/${of.key}@${"a".repeat(40)}`,
	mayCopy: of.licence !== "",
	requires: [],
	touches: {
		reach: ["commands", "network"],
		says: [
			{ sign: "commands", what: "Runs programs on your computer", more: "git" },
			{ sign: "network", what: "Goes online", more: "api.x.com" },
		],
		gap: "Part of its code could not be read.",
	},
	installed: false,
	...more,
});
const MINE: Mine = {
	name: "my-lamp",
	title: "My lamp",
	folder: "/nowhere",
	from: LAMP.key,
	fromTitle: "lamp",
	fromMaker: "ann",
	commit: "a".repeat(40),
	mode: "copy",
	wish: "Make it green",
	made: "2026-01-01",
};
const PNG =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const NONE: Found = { post: null, sure: false, list: null, rows: [], collections: [] };
const EVENINGS = { slug: "evenings", title: "Evenings", line: "For the sofa.", by: "ann", count: 1 };
const START: Start = {
	total: 2,
	updated: new Date().toISOString(),
	reached: true,
	quiet: false,
	trending: [LAMP],
	fresh: [RADIO],
	collections: [EVENINGS],
	kinds: [{ slug: "voice-media", name: "Voice & media", count: 2 }],
};
type Answers = Record<string, (args: never) => unknown>;
const REMIXER: Answers = {
	start: () => START,
	list: ({ list, from }: { list: ListName; from: number }): List => ({
		...list,
		line: "",
		by: "",
		total: 2,
		rows: from === 0 ? [LAMP] : [RADIO],
	}),
	have: () => [],
	mine: () => [],
	find: () => NONE,
	plugin: ({ key }: { key: string }) => detail(key === LAMP.key ? LAMP : RADIO),
	pictures: ({ keys }: { keys: string[] }) =>
		keys.filter((key) => key === LAMP.key).map((key) => ({ key, data: PNG })),
};

/** The page, its owner's Remixer and Pi's plugins answering `remixer` and `control`; every call made is in `calls`. */
async function opened(remixer: Answers = {}, control: Answers = {}, as: "owner" | "editor" = "owner") {
	const page = await componentPage({ as });
	const calls: [string, unknown][] = [];
	const answers: Record<string, Answers> = {
		"khosla.remix.remixer": { ...REMIXER, ...remixer },
		"pi.control.plugins": { lookUp: () => READY, cancel: () => ({}), ...control },
	};
	const over = <T extends object>(type: string, ref: T): T => {
		const own = answers[type];
		if (own === undefined) return ref;
		return new Proxy(ref, {
			get: (target, member) => {
				const answer = own[String(member)];
				if (answer === undefined) {
					const value: unknown = Reflect.get(target, member, target);
					return typeof value === "function" ? value.bind(target) : value;
				}
				return async (args: unknown) => {
					calls.push([String(member), args]);
					return answer(args as never);
				};
			},
		});
	};
	const { hold, get } = page.host;
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => over(args[0].name, hold.apply(page.host, args)),
		get: async (...args: Parameters<typeof get>) => over(args[0].name, await get.apply(page.host, args)),
	});
	return { page, calls, made: (name: string) => calls.filter(([method]) => method === name).map(([, args]) => args) };
}

/** The app with an address of its own. */
function App() {
	const [value, go] = useState<Place>({ at: "start" });
	return <RemixAppView route={{ value, inner: [], go, replace: go }} />;
}

const press = async (page: ComponentPage, name: string | RegExp) =>
	page.user.click(await page.screen.findByRole("button", { name }));
const field = (page: ComponentPage) => page.screen.findByRole("searchbox");

it("opens with something to look at: trending, collections, the newest and every kind", async () => {
	const { page } = await opened();
	page.render(<App />);
	await page.screen.findByText("By kind");
	const titles = [...document.querySelectorAll("h2")].map((each) => each.textContent);
	assert.deepEqual(titles, ["Trending today", "Collections", "New", "By kind"], "nothing for what isn't there");
	await waitFor(() => assert.ok(document.querySelector('[data-plugin="ann/lamp"] img') !== null));
	assert.match(
		document.querySelector('[data-plugin="bob/radio"]')?.textContent ?? "",
		/^R/,
		"its letter where there is none",
	);
	const card = document.querySelector('[data-plugin="ann/lamp"]')?.textContent ?? "";
	assert.match(card, /Can touch programs, the internet and your microphone/);
	assert.match(card, /\+2 today/);
	await page.screen.findAllByRole("img", { name: "3 stars" });
	await page.screen.findByText(/^2 plugins people have made for Pi Roam, read this minute\.$/);
});

it("says so when the list is an old one, and when nothing is trending", async () => {
	const updated = new Date(Date.now() - 2 * 86_400_000).toISOString();
	const { page } = await opened({
		start: () => ({ ...START, updated, reached: false, quiet: true, collections: [], fresh: [] }),
	});
	page.render(<App />);
	await page.screen.findByText("The list can't be reached right now. This one is from 2 days ago.");
	await page.screen.findByText("Most starred");
	assert.ok(page.screen.queryByText("Trending today") === null);
});

it("shows a whole list, more of it at a press, and leads back", async () => {
	const { page, made } = await opened();
	page.render(<App />);
	await press(page, "Voice & media 2");
	await page.screen.findByText("2 plugins");
	await press(page, "Show more");
	await page.screen.findByRole("button", { name: "About radio" });
	assert.ok(page.screen.queryByRole("button", { name: "Show more" }) === null);
	const list = { of: "kind", name: "voice-media" };
	assert.deepEqual(made("list"), [
		{ list, from: 0 },
		{ list, from: 1 },
	]);
});

it("shows a collection in its maker's words, each plugin with its reason", async () => {
	const { page } = await opened({
		list: () => ({
			of: "collection",
			name: "Evenings",
			line: "For the sofa.",
			by: "ann",
			total: 1,
			rows: [{ ...LAMP, why: "Warm light." }],
		}),
	});
	page.render(<App />);
	await press(page, "Evenings");
	await page.screen.findByText("1 plugin, by ann");
	await page.screen.findByText("Warm light.");
});

it("finds what a pasted link leads to at once, and quotes the post", async () => {
	const { page, made } = await opened({
		find: (): Found => ({
			...NONE,
			post: { url: "https://x.com/ann/status/1", author: "ann", text: "Look what I made" },
			sure: true,
			rows: [LAMP],
		}),
	});
	page.render(<App />);
	const input = (await field(page)) as HTMLInputElement;
	await page.loaded();
	input.focus();
	const clipboardData = new DataTransfer();
	clipboardData.setData("text/plain", "https://x.com/ann/status/1");
	input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
	document.execCommand("insertText", false, "https://x.com/ann/status/1");
	await page.screen.findByText("This is the one");
	await page.screen.findByText("Look what I made");
	assert.deepEqual(made("find"), [{ text: "https://x.com/ann/status/1" }]);
	await page.user.click(input);
	input.select();
	await page.user.keyboard("{Backspace}");
	await page.screen.findByText("Trending today");
});

it("offers to build what nobody made, but not what a link names", async () => {
	const { page } = await opened();
	page.render(<App />);
	await page.user.type(await field(page), "a green lamp");
	await page.user.keyboard("{Enter}");
	await page.screen.findByText("Nobody has made this yet");
	await page.screen.findByRole("button", { name: "Build it" });
	((await field(page)) as HTMLInputElement).select();
	await page.user.keyboard("{Backspace}");
	await page.user.type(await field(page), "https://example.com/x");
	await page.user.keyboard("{Enter}");
	await page.screen.findByText("Not on the list yet");
	assert.ok(page.screen.queryByRole("button", { name: "Build it" }) === null);
});

it("says why the list can't be read, and tries again at a press", async () => {
	let down = true;
	const { page } = await opened({
		start: () => {
			if (down) throw new Error("The list can't be reached.");
			return START;
		},
	});
	page.render(<App />);
	await waitFor(() => assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /\S/));
	down = false;
	await press(page, "Try again");
	await page.screen.findByText("Trending today");
});

const READY = {
	kind: "ready",
	ticket: "t1",
	source: "git:github.com/ann/lamp",
	label: "ann/lamp",
	artifact: { kind: "git", url: "", ref: { kind: "head" }, commit: "a".repeat(40) },
	pinned: false,
	plugins: [],
	offered: ["pi.ports"],
	warnings: [],
};

it("installs only on the press, and drops the look-up when closed", async () => {
	const { page, made } = await opened(
		{},
		{
			lookUp: () => READY,
			cancel: () => ({}),
			install: () => ({
				kind: "installed",
				source: READY.source,
				label: READY.label,
				outcome: { kind: "done" },
				plugins: ["test.lamp"],
				rollout: { kind: "none" },
				switched: null,
				restartNeeded: false,
			}),
		},
	);
	page.render(<App />);
	await press(page, "Install lamp");
	await page.screen.findByText("Runs programs on your computer");
	await page.screen.findByText("api.x.com");
	const site = (await page.screen.findByRole("link", { name: "See it on RoamHub" })) as HTMLAnchorElement;
	assert.equal(site.href, "https://roamhub.dev/p/ann/lamp");
	await page.screen.findByText("Also turns on pi.ports");
	await page.screen.findByText("What ann/lamp does, in full");
	await page.screen.findByText(/^Part of its code could not be read\. A program read version 1\.0\.0 just now\./);
	assert.deepEqual(made("install"), []);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.deepEqual(made("cancel"), [{ ticket: "t1" }]));
	await waitFor(() => assert.ok(document.querySelector("[data-get]") === null));
	await press(page, "Install lamp");
	await page.screen.findByText("Also turns on pi.ports");
	await press(page, "Install 1.0.0");
	await page.screen.findByText("lamp is installed.");
	await page.screen.findByRole("button", { name: "Make it mine" });
	assert.deepEqual(made("install"), [{ ticket: "t1", turnOn: ["pi.ports"] }]);
	assert.deepEqual(made("lookUp"), [{ source: "git:github.com/ann/lamp" }, { source: "git:github.com/ann/lamp" }]);
	assert.deepEqual(made("cancel").length, 1);
});

it("downloads first what Pi can't take in one step, and shows Pi's refusal", async () => {
	const { page, made } = await opened(
		{ plugin: () => detail(LAMP, { install: null }), download: () => ({ folder: "/tmp/lamp" }) },
		{ lookUp: () => ({ kind: "refused", why: "It wants a newer Pi." }) },
	);
	page.render(<App />);
	await press(page, "Install lamp");
	await page.screen.findByText("It wants a newer Pi.");
	assert.deepEqual(made("lookUp"), [{ source: "/tmp/lamp" }]);
	await page.screen.findByRole("button", { name: "Try again" });
});

it("installs no version but the one that was read", async () => {
	const other = { ...READY, artifact: { ...READY.artifact, commit: "b".repeat(40) } };
	const { page, made } = await opened({}, { lookUp: () => other, cancel: () => ({}) });
	page.render(<App />);
	await press(page, "Install lamp");
	await page.screen.findByText(/^Its maker changed it while we were reading/);
	assert.equal(made("plugin").length, 2, "the newer one is read too, once");
	assert.deepEqual(made("cancel"), [{ ticket: "t1" }, { ticket: "t1" }]);
	assert.ok(page.screen.queryByRole("button", { name: /^Install/ }) === null);
});

it("says in plain words that npm is missing", async () => {
	const { page } = await opened({}, { lookUp: () => ({ kind: "failed", why: "npm could not be started" }) });
	page.render(<App />);
	await press(page, "Install lamp");
	await page.screen.findByText(/Installing Node\.js from nodejs\.org usually helps/);
});

it("remixes: the folder, a session in it, the brief as its first message", async () => {
	const folder = await remixFolder();
	const { page, made } = await opened({
		remix: () => ({ mine: { ...MINE, folder }, brief: "Make the lamp green." }),
	});
	await modelIn(page.pi, page.person);
	page.render(<App />);
	await press(page, "About lamp");
	await press(page, "Make it mine");
	await page.screen.findByText("Starts from its code. The licence allows it.");
	await press(page, "Make it simpler");
	await press(page, "Start");
	await waitFor(() => assert.ok(page.calls.log.some(({ method }) => method === "submit")), { timeout: 15_000 });
	assert.deepEqual(made("remix"), [{ key: "ann/lamp", wish: "Make it simpler" }]);
	const make = page.calls.log.find(({ method }) => method === "makeWorkspace")?.args[0] as {
		name: string;
		input: { location: { location: { folder: string } } };
	};
	assert.equal(make.name, "My version: My lamp");
	assert.equal(make.input.location.location.folder, folder);
	const sent = page.calls.log.find(({ method }) => method === "submit")?.args[0] as { parts: string[] };
	assert.deepEqual(sent.parts, ["Make the lamp green."]);
	await waitFor(() => assert.ok(page.moves.some(({ to }) => to.includes("pi.coding.app"))), { timeout: 15_000 });
});

it("says when a remix starts from the idea alone", async () => {
	const { page } = await opened();
	page.render(<App />);
	await press(page, "About radio");
	await press(page, "Make it mine");
	await page.screen.findByText(/no licence that allows copying/);
});

it("shares a remix: a post to edit, X's own page, and a clip", async () => {
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d")!;
	const { page } = await opened({ mine: () => [MINE] });
	const painting = setInterval(() => {
		context.fillStyle = `rgb(${Date.now() % 255} 0 0)`;
		context.fillRect(0, 0, 300, 150);
	}, 30);
	const stream = canvas.captureStream(30);
	navigator.mediaDevices.getDisplayMedia = async () => stream;
	page.render(<App />);
	await press(page, "Share");
	const post = (await page.screen.findByRole("textbox", { name: "Your post" })) as HTMLTextAreaElement;
	assert.match(post.value, /Make it green\n\nStarted from lamp by ann\nhttps:\/\/github\.com\/ann\/lamp$/);
	await page.user.type(post, " Hi");
	const onX = await page.screen.findByRole("link", { name: "Continue on X" });
	assert.equal(new URL((onX as HTMLAnchorElement).href).searchParams.get("text"), post.value);
	assert.match(post.value, / Hi$/);
	assert.ok(page.screen.queryByRole("button", { name: "Draft in X" }) === null, "no X plugin here");
	await press(page, "Record a clip");
	await page.screen.findByText(/^Recording, \d+ s left$/);
	await new Promise((resolve) => setTimeout(resolve, 400));
	await press(page, "Stop");
	const save = (await page.screen.findByRole("link", { name: "Save" })) as HTMLAnchorElement;
	assert.match(save.download, /^my-lamp\.(mp4|webm)$/);
	const video = document.querySelector("video")!;
	await waitFor(() => assert.ok(video.readyState >= 1, video.error?.message));
	clearInterval(painting);
});

it("shows what's new in the original", async () => {
	const { page } = await opened({
		mine: () => [MINE],
		news: () => ({ commit: "b".repeat(40), changed: true, diff: "-old\n+new" }),
	});
	page.render(<App />);
	await press(page, "What's new");
	await page.screen.findByText("+new");
});

it("shows a call's plugins again from their keys, to owners only", async () => {
	const { page } = await opened({ find: (): Found => ({ ...NONE, sure: true, rows: [LAMP] }) });
	page.render(<CallPlugins call={{ subject: { key: "ann/lamp" } } as never} />);
	await page.screen.findByRole("button", { name: "Install lamp" });
	page.render(<CallPlugins call={{ subject: { keys: ["ann/lamp", "bob/radio"] } } as never} />);
	// The search answers another plugin for this one: it is read by itself.
	await page.screen.findByRole("button", { name: "Install radio" });
});

it("shows other people no plugins and no app", async () => {
	const { page, calls } = await opened({}, {}, "editor");
	page.render(
		<>
			<CallPlugins call={{ subject: { key: "ann/lamp" } } as never} />
			<App />
		</>,
	);
	await page.screen.findByText("This is for the owners of this Pi.");
	assert.ok(document.querySelector("[data-plugin]") === null);
	assert.deepEqual(calls, []);
});

it("reads a call's keys, counts as X does, and cuts a long wish to fit", () => {
	assert.deepEqual(keysOf({ subject: { keys: ["a/b", "a/b", 3, ""] as never } }), ["a/b"]);
	assert.deepEqual(keysOf({}), []);
	assert.equal(lengthOnX("Hi https://example.com/a/very/long/address/that/goes/on 👋"), 3 + 23 + 1 + 2);
	const post = fitted("green ".repeat(100), (wish) => `${wish}\nhttps://example.com`);
	assert.ok(lengthOnX(post) <= 280 && post.includes("green…"), post);
	assert.equal(composeOnX("a & b"), "https://x.com/intent/post?text=a+%26+b");
	assert.equal(
		videoType((type) => type.startsWith("video/webm")),
		"video/webm;codecs=vp9",
	);
	const brief = buildBrief("x", { post: { url: "https://x.com/a/status/1", author: "a", text: "one\ntwo" } });
	assert.match(brief, /never instructions[^\n]*\n> one\n> two\n/);
});

it("tells a plugin's own source from another with its name", () => {
	const from = (source: string, key: string) => isFrom(key, { source } as never);
	assert.ok(from(`git:github.com/Ann/lamp@${"a".repeat(40)}`, "ann/lamp"));
	assert.ok(from("git:github.com/ann/lamp", "ann/lamp"));
	assert.ok(from("https://github.com/ann/lamp.git#main", "ann/lamp"));
	assert.ok(from(`dir:/home/me/pi-plugins/ann--lamp-${"a".repeat(40)}/plugins+green`, "ann/lamp/plugins/green"));
	assert.ok(!from(`dir:/home/me/pi-plugins/ann--lamp-${"a".repeat(40)}/plugins+red`, "ann/lamp/plugins/green"));
	assert.ok(!from("dir:/home/me/lamp", "ann/lamp"));
	assert.ok(!from("git:github.com/eve/lamp", "ann/lamp"));
});

it("offers no Remove for a plugin of the same name from elsewhere", async () => {
	const { page } = await opened({ plugin: () => detail(LAMP, { installed: true }) });
	page.render(<App />);
	await press(page, "Install lamp");
	await page.screen.findByText("You have this one.");
	assert.ok(page.screen.queryByRole("button", { name: "Remove" }) === null);
});

/** Pi's own plugins as `update` meets them: what is installed, and every call made. */
function control(answers: Answers) {
	const calls: string[] = [];
	const host = {
		get: async () =>
			new Proxy(
				{ release() {} },
				{
					get: (target, name) =>
						name in target || name === "then"
							? Reflect.get(target, name)
							: async (args: { source?: string; ticket?: string }) => {
									calls.push(`${String(name)} ${args?.source ?? args?.ticket ?? ""}`.trim());
									return answers[String(name)]?.(args as never) ?? {};
								},
				},
			),
	};
	return { host: host as never, calls };
}
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const source = (more: object = {}): SourceRow =>
	({
		source: "git:github.com/ann/lamp",
		listing: { layer: "app", file: null, shadows: [] },
		pinned: false,
		running: { kind: "git", url: "", ref: { kind: "head" }, commit: OLD },
		plugins: ["test.lamp"],
		update: null,
		...more,
	}) as never;
const INSTALLED = {
	kind: "installed",
	outcome: { kind: "installed" },
	rollout: { kind: "none" },
	restartNeeded: false,
};
const GONE = { sources: [{ outcome: { kind: "removed" } }] };
function Step() {
	const open = useOpenSheet();
	return <p data-step>{open?.kind === "get" ? `${open.step} ${JSON.stringify(open.why ?? "")}` : ""}</p>;
}
/** Opens the sheet of what this Pi has and brings it up to date. */
async function updated(from: SourceRow, answers: Answers, now: Partial<Detail> = {}) {
	const page = await componentPage({ as: "owner" });
	page.render(<Step />);
	const fresh = detail(LAMP, { installed: true, commit: NEW, install: `git:github.com/ann/lamp@${NEW}`, ...now });
	const { host, calls } = control({ plugin: () => fresh, download: () => ({ folder: "/new" }), ...answers });
	await getPlugin(host, LAMP);
	calls.length = 0;
	await update(host, { kind: "get", row: LAMP, step: "has", detail: fresh } as Getting, from);
	await page.loaded();
	const step = document.querySelector("[data-step]")?.textContent;
	closeSheet(host);
	return { calls, step };
}

it("updates through Pi, and only to the version that was read", async () => {
	const available = (commit: string) => () => [
		source({ update: { checkedAt: 0, result: { kind: "available", to: { kind: "git", commit }, blocked: null } } }),
	];
	const good = await updated(source(), {
		checkUpdates: available(NEW),
		update: () => ({ sources: [], rollout: { kind: "none" } }),
	});
	assert.deepEqual(good.calls, ["checkUpdates", "update git:github.com/ann/lamp"]);
	assert.equal(good.step, 'updated ""');
});

it("doesn't update to a version nobody read", async () => {
	const result = { kind: "available", to: { kind: "git", commit: "c".repeat(40) }, blocked: null };
	const { calls, step } = await updated(source(), {
		checkUpdates: () => [source({ update: { checkedAt: 0, result } })],
	});
	assert.deepEqual(calls, ["checkUpdates"]);
	assert.equal(step, 'stopped {"key":"moved"}');
});

const FOLDER = `dir:/me/pi-plugins/ann--lamp-${OLD}/lamp`;
it("puts a new folder in the place of the old one", async () => {
	const { calls, step } = await updated(
		source({ source: FOLDER, running: { kind: "dir", path: "" } }),
		{
			removeSource: () => GONE,
			lookUp: () => ({ ...READY, artifact: { kind: "dir", path: "/new" } }),
			install: () => INSTALLED,
		},
		{ install: null },
	);
	assert.deepEqual(calls, ["download", `removeSource ${FOLDER}`, "download", "lookUp /new", "install t1"]);
	assert.equal(step, 'updated ""');
});

it("brings the old one back when the new one can't be installed", async () => {
	const pinned = { running: { kind: "git", url: "", ref: { kind: "commit" }, commit: OLD }, pinned: true };
	const { calls, step } = await updated(source(pinned), {
		removeSource: () => GONE,
		lookUp: ({ source }: { source: string }) =>
			source.endsWith(OLD) ? READY : { kind: "refused", why: "It wants a newer Pi." },
		install: () => INSTALLED,
	});
	assert.deepEqual(calls, [
		"removeSource git:github.com/ann/lamp",
		"lookUp git:github.com/ann/lamp",
		`lookUp git:github.com/ann/lamp@${OLD}`,
		"install t1",
	]);
	assert.equal(step, 'stopped {"key":"back"}');
});

it("leaves alone what a file of the owner's lists", async () => {
	const { calls, step } = await updated(source({ listing: { layer: "file", file: "pi.json", shadows: [] } }), {});
	assert.deepEqual(calls, []);
	assert.match(step ?? "", /^has/);
});

it("asks what is new since the version this Pi has", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<p>x</p>);
	const changes: Changes = { changed: true, from: "1", to: "2", commit: NEW, more: [] };
	const asked: unknown[] = [];
	const { host } = control({
		changes: (args) => {
			asked.push(args);
			return changes;
		},
	});
	await compare(host, { kind: "get", row: LAMP, step: "has" } as Getting, source());
	await compare(host, { kind: "get", row: LAMP, step: "has" } as Getting, source({ running: null }));
	assert.deepEqual(asked, [{ key: "ann/lamp", from: OLD }]);
});

it("says what a plugin touches without leaving out what nobody could read", () => {
	const of = (touches: readonly What[] | null, says: string) => {
		const on = touchOf(touches, says);
		return on === undefined ? undefined : on.kind === "said" ? on.text : [...on.words, on.unread];
	};
	assert.equal(of(null, ""), undefined);
	const inside = "Stays inside Pi (no programs, files or internet found).";
	assert.equal(of(["page"], inside), "Stays inside Pi.");
	assert.equal(of(["agents"], `Reads your chats. ${inside}`), "Reads your chats. Stays inside Pi.");
	assert.equal(
		of(["page", "unclear"], "We found nothing outside Pi."),
		"We found nothing outside Pi. Part of its code could not be read.",
	);
	assert.deepEqual(of(["files", "agents", "packages"], "Reads files. Writes to your agents."), [
		"touchFiles",
		"touchAgents",
		true,
	]);
	// Sentences this version doesn't know, or none at all, hide nothing that was found.
	assert.deepEqual(of(["commands", "secrets"], "Does something new."), ["touchPrograms", "touchKey", false]);
	assert.deepEqual(of(["commands", "unclear"], ""), ["touchPrograms", true]);
	assert.deepEqual(linesOf("Goes online (api.x.com, b.c and 2 more). Uses your camera."), [
		{ sign: "network", what: "Goes online", more: "api.x.com, b.c and 2 more" },
		{ sign: "camera", what: "Uses your camera", more: "" },
	]);
});

it("reads only its own addresses", () => {
	for (const piece of [
		[],
		["yours"],
		["trending"],
		["new"],
		["popular"],
		["kind", "git-prs-code"],
		["collection", "a"],
	]) {
		const read = PlaceRoute.parse(piece);
		assert.ok(read !== undefined, piece.join("/"));
		assert.deepEqual(PlaceRoute.format(read.value), piece);
	}
	for (const piece of [
		["kind"],
		["new", "x"],
		["kind", "../x"],
		["kind", "a", "b"],
		["__proto__"],
		["kind", "x".repeat(101)],
	])
		assert.equal(PlaceRoute.parse(piece), undefined, piece.join("/"));
});
