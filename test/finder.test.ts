// The finder: the site's files read safely and kept, its lists and collections, links followed only where they may go, wishes ranked, pictures checked.

import { deepEqual, equal, match, ok, rejects, throws } from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { Catalogue, fromSource, isLater } from "../catalogue.ts";
import { addressesIn, follow, isPublic, leadsOf, linkIn, mayFollow, textOf } from "../links.ts";
import { assigned, bookOf, type Entry } from "../list.ts";
import { pictureAt, picturesIn, typeOf } from "../pictures.ts";

const KINDS = ["Themes & interface", "Conversation tools", "Boards & to-dos", "Samples"] as const;
type Raw = Record<string, unknown>;
const old = (name: string, about: string, where: string, kind: number, more: Raw = {}): Raw => {
	const key = where.replace("/tree/HEAD", "");
	return {
		key,
		name,
		about,
		kind: KINDS[kind],
		maker: where.split("/")[0],
		project: where.split("/").slice(0, 2).join("/"),
		url: `https://github.com/${where}`,
		install: "pi-roam plugin install …",
		stars: 0,
		tests: true,
		licence: "MIT",
		found: "2026-12-28",
		...more,
	};
};
const BOOK = [
	old(
		"Amp look",
		'Gives Pi Roam the look of Amp: "colors", type]; and window.LIVE=',
		"ann/amp/tree/HEAD/plugins/look",
		0,
	),
	old("Amp layout", "Lays out the coding app as Amp does.", "ann/amp/tree/HEAD/plugins/layout", 0),
	old("Vim keys", "Normal, insert and visual mode in the message box.", "Bob/Vim-Keys", 1, {
		licence: null,
		stars: 40,
	}),
	old("Alerts", "Web Push on your phone when an agent waits for you or fails.", "cleo/alerts", 1),
	old("Browser", "A real browser beside the chat for people and agents.", "dan/browser", 1, { stars: null }),
	old("Kanban", "Boards with cards that agents and people move.", "eve/kanban", 2),
	old("Voice", "Dictate into the message box with a microphone.", "finn/voice", 1),
	old("Worktrees", "Each session in a git worktree of its own.", "gus/worktrees", 1),
	old("Guard", "Risky commands wait until you allow them.", "hal/guard", 1),
];
// How rare a word is only shows among many.
for (let at = 0; at < 300; at++) BOOK.push(old(`Filler ${at}`, `Counts agents up to ${at}.`, `zoe/filler-${at}`, 3));
BOOK.push(
	old("Pocket", "The sessions as a phone app lists them.", "ivy/pocket", 1, {
		stars: 7,
		found: "2026-12-30",
		reach: ["network", "commands", "made up"],
		touches: "Runs programs on your computer.\nGoes online (x.com).",
	}),
);
const TOTAL = BOOK.length;
const RAW = "https://raw.githubusercontent.com";
const LIVE = {
	stars: {
		repos: {
			"bob/vim-keys": [40, 1, "2026-12-22T00:00:00Z", "2026-12-30"],
			"dan/browser": [9000, 20, "2020-01-01T00:00:00Z", "2026-12-30"],
			"ivy/pocket": [7, 3, "2026-12-29T00:00:00Z", "2026-12-30"],
		},
	},
	pics: { "ivy/pocket": `${RAW}/ivy/pocket/HEAD/shot.png`, "eve/kanban": "https://evil.example/x.png" } as Raw,
};
const COLLECTIONS = [
	{
		slug: "evenings",
		title: "Quiet evenings",
		line: "For a phone on the sofa.",
		by: "ann",
		plugins: [
			{ key: "ivy/pocket", why: "Reads well in bed." },
			{ key: "BOB/vim-keys" },
			{ key: "no/such", why: "x" },
		],
	},
	{ slug: "gone", title: "Nothing left", line: "", by: "ann", plugins: [{ key: "no/such", why: "x" }] },
	{ slug: "../up", title: "Bad address", line: "", by: "ann", plugins: [{ key: "ivy/pocket", why: "x" }] },
];
const data = (plugins: unknown = BOOK) => JSON.stringify({ updated: "2026-12-30T10:11Z", plugins });
const live = (value: unknown = LIVE) => `window.LIVE=${JSON.stringify(value)};\n`;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]);
const SITE = "https://roamhub.dev";

type Answers = Record<string, string | Buffer | (() => Response)>;
/** The web as a table: every address asked is noted, one that isn't in it answers 404. */
function web(more: Answers = {}, leads: Record<string, string> = {}, folder?: string) {
	const asked: string[] = [];
	const answers: Answers = {
		[`${SITE}/plugins.json`]: data(),
		[`${SITE}/live.js`]: live(),
		[`${SITE}/collections.json`]: JSON.stringify(COLLECTIONS),
		...more,
	};
	const catalogue = new Catalogue({
		...(folder === undefined ? {} : { folder }),
		fetch: async (input) => {
			const url = String(input);
			asked.push(url);
			const answer = answers[url];
			if (answer === undefined) return new Response("no", { status: 404 });
			return typeof answer === "function" ? answer() : new Response(new Uint8Array(Buffer.from(answer)));
		},
		leads: async (url) => {
			asked.push(url.href);
			return leads[url.href];
		},
	});
	return { catalogue, asked, answers };
}
const oembed = (id: string, who = "someone") =>
	`https://publish.x.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(`https://x.com/${who}/status/${id}`)}`;
const posted = (html: string, handle = "someone", name = "Some One") =>
	JSON.stringify({
		html: `<blockquote><p lang="en">${html}</p>&mdash; ${name} (@${handle}) <a href="https://x.com/x/status/1">day</a></blockquote>`,
		author_name: name,
		author_url: `https://x.com/${handle}`,
	});
const keys = (found: { rows: { key: string }[] }) => found.rows.map(({ key }) => key);

test("a file's value is cut out, never run", () => {
	deepEqual(assigned('window.A=["]",{"b":"\\"}"}];window.B=2', "A"), ["]", { b: '"}' }]);
	throws(() => assigned("window.A=[1,2", "A"));
	throws(() => assigned("window.A=[alert(1)];", "A"));
	throws(() => assigned("window.B=[];", "A"));
});

test("reads the plugins and compares keys without case", async () => {
	const { catalogue, asked } = web();
	const [entry, start] = await Promise.all([catalogue.entry("bob/vim-keys"), catalogue.start()]);
	deepEqual(entry, {
		row: {
			key: "Bob/Vim-Keys",
			title: "Vim keys",
			text: "Normal, insert and visual mode in the message box.",
			maker: "Bob",
			kind: "Conversation tools",
			stars: 40,
			gain: 1,
			licence: "",
			found: "2026-12-28",
			begun: "2026-12-22",
			tested: true,
			touches: null,
			says: "",
		},
		repo: "Bob/Vim-Keys",
		path: "",
		oneStep: true,
	});
	equal((await catalogue.entry("ann/amp/plugins/LOOK"))?.path, "plugins/look");
	const pocket = (await catalogue.entry("ivy/pocket"))?.row;
	deepEqual(pocket?.touches, ["commands", "network"]);
	equal(pocket?.says, "Runs programs on your computer. Goes online (x.com).");
	equal(start.total, TOTAL);
	equal(asked.length, 3, "one fetch of each file, shared");
});

test("the lists: trending by today's stars, the newest first, collections with their reasons, kinds by size", async () => {
	const risen = Object.fromEntries(
		["cleo/alerts", "eve/kanban", "gus/worktrees"].map((key, at) => [key, [at + 2, at + 2, "2026-12-22T00:00:00Z"]]),
	);
	const starred = BOOK.map((row) => ({ ...row, stars: (risen[String(row.key)]?.[0] as number) ?? row.stars }));
	const { catalogue } = web({
		[`${SITE}/plugins.json`]: data(starred),
		[`${SITE}/live.js`]: live({ ...LIVE, stars: { repos: { ...LIVE.stars.repos, ...risen } } }),
	});
	const list = async (of: "trending" | "new" | "popular" | "collection" | "kind", name = "", from = 0) =>
		catalogue.list({ of, name }, from);
	const trending = await list("trending");
	deepEqual(keys(trending), ["gus/worktrees", "eve/kanban", "ivy/pocket", "cleo/alerts", "Bob/Vim-Keys"]);
	equal(trending.of, "trending");
	equal((await list("new")).rows[0]?.key, "ivy/pocket");
	deepEqual(keys(await list("popular")).slice(0, 2), ["Bob/Vim-Keys", "ivy/pocket"]);
	const evenings = await list("collection", "evenings");
	deepEqual(
		evenings.rows.map(({ key, why }) => [key, why]),
		[
			["ivy/pocket", "Reads well in bed."],
			["Bob/Vim-Keys", undefined],
		],
	);
	deepEqual(
		[evenings.name, evenings.line, evenings.by, evenings.total],
		["Quiet evenings", "For a phone on the sofa.", "ann", 2],
	);
	const samples = await list("kind", "samples", 288);
	deepEqual([samples.name, samples.total, samples.rows.length], ["Samples", 300, 12]);
	await rejects(list("collection", "gone"), /isn't there any more/);
	const start = await catalogue.start();
	deepEqual([start.reached, start.quiet], [true, false]);
	deepEqual(
		start.collections.map(({ slug }) => slug),
		["evenings"],
	);
	deepEqual(start.kinds[0], { slug: "samples", name: "Samples", count: 300 });
});

test("on a quiet day the most starred stand in for what is trending, and are called so", async () => {
	const { catalogue } = web({ [`${SITE}/live.js`]: "<html>down</html>" });
	const start = await catalogue.start();
	deepEqual([start.quiet, ...keys({ rows: start.trending })], [true, "Bob/Vim-Keys", "ivy/pocket"]);
	equal((await catalogue.list({ of: "trending", name: "" }, 0)).of, "popular");
});

test("lists are found by their names, and a collection by what it speaks of", async () => {
	const { catalogue } = web();
	const of = async (text: string) => (await catalogue.find(text)).list;
	equal((await of("What's new?"))?.of, "new");
	equal((await of("most starred"))?.of, "popular");
	deepEqual(await of("Boards & to-dos"), { of: "kind", name: "Boards & to-dos", line: "", by: "" });
	equal((await of("in collection Quiet evenings"))?.name, "Quiet evenings");
	equal((await of("collection: quiet"))?.name, "Quiet evenings");
	const unknown = await catalogue.find("in collection Mornings");
	deepEqual([unknown.list, unknown.rows, unknown.collections.length], [null, [], 1]);
	equal((await catalogue.find("collections")).collections[0]?.title, "Quiet evenings");
	const sofa = await catalogue.find("something for the sofa");
	deepEqual([sofa.list, sofa.collections[0]?.slug], [null, "evenings"]);
	equal(await of("new windows for my sessions"), null);
});

test("keeps the old copy when a refresh fails, and says so when there is none", async (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
	const { catalogue, answers, asked } = web();
	await catalogue.start();
	answers[`${SITE}/plugins.json`] = "<html>down</html>";
	t.mock.timers.tick(31 * 60_000);
	const still = await catalogue.start();
	deepEqual([still.total, still.reached], [TOTAL, false]);
	equal(asked.length, 6);
	await catalogue.start();
	equal(asked.length, 6, "waits before it asks again");
	answers[`${SITE}/plugins.json`] = data(BOOK.slice(1));
	delete answers[`${SITE}/collections.json`];
	t.mock.timers.tick(61_000);
	const again = await catalogue.start();
	deepEqual([again.total, again.reached, again.collections.length], [TOTAL - 1, true, 1]);
	const failing = (file: string) =>
		rejects(web({ [`${SITE}/plugins.json`]: file }).catalogue.start(), /can't be read right now/);
	await failing("nothing");
	await failing(data([]));
	await failing(data({}));
	await failing(`${data()}${" ".repeat(16_000_001)}`);
});

test("opens from this computer while the site can't be reached, also after a restart", async (t: TestContext) => {
	const folder = await mkdtemp(join(tmpdir(), "khosla-list-"));
	t.after(() => rm(folder, { recursive: true, force: true }));
	equal((await web({}, {}, folder).catalogue.start()).total, TOTAL);
	const later = web({}, {}, folder);
	equal((await later.catalogue.start()).total, TOTAL);
	equal(later.asked.length, 0, "a list read moments ago is not asked for again");
	t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 86_400_000 });
	const down = () => new Response("no", { status: 503 });
	const away = web({ [`${SITE}/plugins.json`]: down }, {}, folder);
	const start = await away.catalogue.start();
	deepEqual([start.total, start.reached, start.collections.length], [TOTAL, false, 1]);
	equal((await away.catalogue.find("vim keys")).rows[0]?.title, "Vim keys");
	await writeFile(join(folder, "list.json"), (await readFile(join(folder, "list.json"), "utf8")).slice(0, 500));
	await rejects(web({ [`${SITE}/plugins.json`]: down }, {}, folder).catalogue.start(), /can't be read right now/);
	equal((await web({}, {}, folder).catalogue.start()).total, TOTAL, "a torn file is read anew");
});

test("a site that answers slowly keeps nobody waiting who has a list", async (t: TestContext) => {
	const folder = await mkdtemp(join(tmpdir(), "khosla-list-"));
	t.after(() => rm(folder, { recursive: true, force: true }));
	await web({}, {}, folder).catalogue.start();
	t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 86_400_000 });
	const catalogue = new Catalogue({ folder, fetch: () => new Promise<Response>(() => {}) });
	equal((await catalogue.start()).total, TOTAL);
});

test("knows which plugins a source of Pi's is, and looks for a newer version only of those Pi doesn't", async () => {
	const [from, other] = ["a".repeat(40), "b".repeat(40)];
	const version = (value: string) => JSON.stringify({ version: value });
	const { catalogue, asked } = web({
		[`${RAW}/Bob/Vim-Keys/${from}/plugin.json`]: version("1.2.0"),
		[`${RAW}/Bob/Vim-Keys/HEAD/plugin.json`]: version("1.10.0"),
		[`${RAW}/ann/amp/${from}/plugins/look/plugin.json`]: version("2.0.0"),
		[`${RAW}/ann/amp/HEAD/plugins/look/plugin.json`]: version("2.0.0"),
	});
	const have = await catalogue.have([
		{ source: "git:github.com/bob/vim-keys", commit: from },
		{ source: "git:github.com/ivy/pocket", commit: "" },
		{ source: `dir:/home/me/pi-plugins/ann--amp-${from}/plugins+look`, commit: from },
		{ source: "git:github.com/ann/amp", commit: "" },
		{ source: "npm:something", commit: "" },
		{ source: "dir:/home/me/my-own", commit: "" },
	]);
	deepEqual(
		have.map(({ row, others, version, newer }) => [row.key, others, version, newer]),
		[
			["Bob/Vim-Keys", 0, "1.2.0", "1.10.0"],
			["ivy/pocket", 0, "", ""],
			["ann/amp/plugins/look", 0, "2.0.0", ""],
			["ann/amp/plugins/look", 1, "", ""],
		],
	);
	equal(asked.filter((address) => address.startsWith(RAW)).length, 4);
	const book = bookOf({ plugins: data(), live: "", collections: "" });
	const key = (source: string) => fromSource({ source, commit: other }, book).found.map(({ row }: Entry) => row.key);
	deepEqual(key("git:github.com/ann/amp/../../eve/kanban"), []);
	deepEqual(key("git:evil.example/ivy/pocket"), []);
	for (const [a, b, later] of [
		["1.9.0", "1.10.0", true],
		["1.0.0", "1.0.0", false],
		["2.0.0", "1.9.9", false],
		["1.0.0", "1.0.1-beta", true],
		["1.0.0", "newest", false],
		["", "1.0.0", false],
	] as const)
		equal(isLater(a, b), later, `${a} to ${b}`);
});

test("knows links in every form people paste", () => {
	const github = (repo: string, path: string[] = [], branch = false) => ({ kind: "github", repo, path, branch });
	deepEqual(linkIn("https://github.com/a/b.git"), github("a/b"));
	deepEqual(linkIn("look: github.com/a/b/tree/main/x/y, nice"), github("a/b", ["main", "x", "y"], true));
	deepEqual(linkIn("pi-roam plugin install git:github.com/a/b"), github("a/b"));
	deepEqual(linkIn("git@github.com:a/b.git"), github("a/b"));
	deepEqual(linkIn("a/b/x"), github("a/b", ["x"]));
	deepEqual(linkIn("npm:@a/b"), { kind: "npm", name: "@a/b" });
	deepEqual(linkIn("https://www.npmjs.com/package/@a/b?x=1"), { kind: "npm", name: "@a/b" });
	const post = { kind: "post", id: "12", url: "https://x.com/me/status/12" };
	deepEqual(linkIn("https://mobile.twitter.com/me/status/12/photo/1?s=20"), post);
	deepEqual(linkIn("x.com/me/status/12"), post);
	for (const words of ["vertical tabs", "dark and/or light", "netflix.com-like", "Plugin Store"])
		equal(linkIn(words), undefined);
	equal(addressesIn("see https://a.example/x). And notx.com/a").join(), "https://a.example/x");
});

test("a GitHub link finds the very plugin, or all of its repository", async () => {
	const { catalogue } = web();
	const find = async (text: string) => {
		const { sure, rows, post } = await catalogue.find(text);
		equal(post, null);
		return [sure, ...rows.map(({ title }) => title)];
	};
	deepEqual(await find("https://github.com/bob/vim-keys"), [true, "Vim keys"]);
	deepEqual(await find("https://github.com/bob/vim-keys/blob/main/README.md"), [true, "Vim keys"]);
	deepEqual(await find("https://github.com/Ann/Amp/tree/main/plugins/look"), [true, "Amp look"]);
	deepEqual(await find("https://github.com/ann/amp/blob/some/branch/plugins/layout/web.tsx"), [true, "Amp layout"]);
	deepEqual(await find("ann/amp/plugins/look"), [true, "Amp look"]);
	deepEqual(await find("ann/amp"), [false, "Amp look", "Amp layout"]);
	deepEqual(await find("https://khosla.dev/pi-roam-plugins?plugin=ann/amp/plugins/look"), [true, "Amp look"]);
	deepEqual(await find("https://roamhub.dev/?plugin=ann/amp/plugins/look"), [true, "Amp look"]);
	deepEqual(await find("https://roamhub.dev/p/Ann/Amp/plugins/look"), [true, "Amp look"]);
	deepEqual(await find("https://khosla.dev/pi-roam-plugins/p/bob/vim-keys"), [true, "Vim keys"]);
	deepEqual(await find("https://roamhub.dev/by/Ann"), [false, "Amp look", "Amp layout"]);
	deepEqual(await find("https://roamhub.dev/p/no/such"), [false]);
	deepEqual(await find("https://roamhub.dev/#all"), [false]);
	equal((await catalogue.find("https://roamhub.dev/collections/evenings")).list?.name, "Quiet evenings");
	deepEqual(await find("https://github.com/nobody/browser"), [false]);
	deepEqual(await find("https://github.com/bob/nothing"), [false]);
});

test("an npm link leads through the package's repository", async () => {
	const { catalogue } = web({
		"https://registry.npmjs.org/@ann%2flook/latest": JSON.stringify({
			repository: { url: "git+https://github.com/ann/amp.git", directory: "plugins/look" },
		}),
		"https://registry.npmjs.org/bare/latest": "{}",
	});
	const found = await catalogue.find("https://www.npmjs.com/package/@ann/look");
	deepEqual([found.sure, ...keys(found)], [true, "ann/amp/plugins/look"]);
	deepEqual((await catalogue.find("npm:bare")).rows, []);
	await rejects(catalogue.find("npm:missing"), /npm doesn't show/);
});

test("a post that links a plugin is sure of it", async () => {
	const { catalogue } = web(
		{
			[oembed("5")]: posted(
				'New &amp; <b>shiny</b> &#x1F389;<br>for typing<a href="https://t.co/one">https://t.co/one</a> <a href="https://t.co/pic">pic.twitter.com/pic</a>',
			),
		},
		{
			"https://t.co/one": "https://short.example/2",
			"https://short.example/2": "http://github.com/bob/vim-keys",
			"https://t.co/pic": "https://x.com/someone/status/5/photo/1",
		},
	);
	const found = await catalogue.find("https://x.com/someone/status/5?s=46");
	deepEqual([found.sure, ...keys(found)], [true, "Bob/Vim-Keys"]);
	deepEqual(found.post, {
		url: "https://x.com/someone/status/5",
		author: "someone",
		text: "New & shiny 🎉\nfor typing https://t.co/one pic.twitter.com/pic",
	});
});

test("a post about another post is read through to it", async () => {
	const { catalogue } = web(
		{
			[oembed("6")]: posted('wow <a href="https://t.co/q">https://t.co/q</a>'),
			[oembed("7", "dan")]: posted('My plugin <a href="https://t.co/g">https://t.co/g</a>', "dan"),
		},
		{ "https://t.co/q": "https://x.com/dan/status/7", "https://t.co/g": "https://github.com/dan/browser" },
	);
	const found = await catalogue.find("https://x.com/someone/status/6");
	deepEqual([found.sure, found.post?.author, ...keys(found)], [true, "someone", "dan/browser"]);
});

test("a post without a link is guessed from its author, names and words, never sure", async () => {
	const { catalogue } = web(
		{
			[oembed("8")]: posted("I made my agents ask before they do anything", "Hal_"),
			[oembed("9")]: posted("Loving “Pocket” so far, great work"),
			[oembed("10")]: posted("Good morning everyone, happy holidays"),
			[oembed("11")]: posted('Amp for all: the layout <a href="https://t.co/a">x</a>'),
		},
		{ "https://t.co/a": "https://github.com/ann/amp" },
	);
	const guess = async (id: string) => {
		const found = await catalogue.find(`https://x.com/someone/status/${id}`);
		equal(found.sure, false);
		return keys(found);
	};
	equal((await guess("8"))[0], "hal/guard");
	equal((await guess("9"))[0], "ivy/pocket");
	deepEqual(await guess("10"), []);
	deepEqual(await guess("11"), ["ann/amp/plugins/layout", "ann/amp/plugins/look"]);
	await rejects(catalogue.find("https://x.com/someone/status/404"), /X doesn't show this post/);
});

test("wishes in plain words find sensible plugins, the weak ones left out", async () => {
	const { catalogue } = web();
	for (const [wish, title] of [
		["tell my phone when the agent is stuck", "Alerts"],
		["make it look like Amp", "Amp look"],
		["vim keys", "Vim keys"],
		["talk instead of typing", "Voice"],
		["kanbna", "Kanban"],
		["stop dangerous commands", "Guard"],
		["a branch for every session", "Worktrees"],
		["browser", "Browser"],
		["ivy", "Pocket"],
		["make it pretty", "Amp look"],
		["talk instead of typing", "Voice"],
	] as const) {
		const { rows, sure, post } = await catalogue.find(wish);
		equal(rows[0]?.title, title, wish);
		deepEqual([sure, post], [false, null]);
		ok(rows.length <= 5, `${wish}: ${rows.length}`);
	}
	deepEqual(await catalogue.find("zzqqxx"), { post: null, sure: false, list: null, rows: [], collections: [] });
	deepEqual((await catalogue.find("?!")).rows, []);
});

test("follows links only over https to public hosts, five hops at most", async () => {
	for (const address of [
		"127.0.0.1",
		"10.1.2.3",
		"192.168.0.9",
		"172.20.0.1",
		"169.254.169.254",
		"100.100.1.1",
		"0.0.0.0",
		"::1",
		"::ffff:127.0.0.1",
		"fe80::1",
		"fd00::1",
		"2002:7f00:1::",
		"nonsense",
	])
		equal(isPublic(address), false, address);
	for (const address of ["1.1.1.1", "172.32.0.1", "2606:4700::1111"]) equal(isPublic(address), true, address);
	for (const url of [
		"http://a.example/",
		"https://localhost/",
		"https://box.local/",
		"https://a.example:8931/",
		"https://me@a.example/",
		"https://127.1/",
		"https://0x7f000001/",
		"https://[::1]/",
		"https://intranet/",
	])
		equal(mayFollow(new URL(url)), false, url);
	equal(mayFollow(new URL("https://t.co/x")), true);

	const asked: string[] = [];
	const chain = async (url: URL) => {
		asked.push(url.href);
		return url.pathname === "/in" ? "https://192.168.1.1/admin" : `/${Number(url.pathname.slice(1)) + 1}`;
	};
	equal(await follow(chain, new URL("https://a.example/0")), undefined);
	equal(asked.length, 5);
	asked.length = 0;
	equal(await follow(chain, new URL("https://a.example/in")), undefined);
	deepEqual(asked, ["https://a.example/in"]);
});

test("a name that leads to this machine is never connected to", async (t: TestContext) => {
	let connected = 0;
	const server = createServer((socket) => {
		connected++;
		socket.destroy();
	});
	await new Promise<void>((resolve) => server.listen(0, resolve));
	t.after(() => server.close());
	const address = server.address();
	ok(address !== null && typeof address === "object");
	equal(await leadsOf(new URL(`https://localhost:${address.port}/`)), undefined);
	equal(connected, 0);
});

test("text of a post, its entities and tags undone once", () => {
	equal(textOf("a &amp;lt; b<br>c <script>x</script>&#39;&unknown;"), "a &lt; b\nc x'&unknown;");
});

test("a README's pictures: its own, no badges, no other sites", () => {
	const top = "https://raw.githubusercontent.com/a/b/HEAD/";
	const readme = `![CI](https://img.shields.io/x.png) ![logo](logo.png)
		![one](docs/one.png "One") <img alt="two" width="9" src="/two.JPG?raw=true"> ![three][3] ![d](d.svg)
		\`![example](example.png)\` ![real](real.png)
\`\`\`md
![example](fenced.png)
\`\`\`
		![four](https://github.com/a/b/blob/main/four.webp) ![no](https://evil.example/x.png) ![no](file:///etc/x.png)
[3]: ../three.gif`;
	deepEqual(picturesIn(readme, { beside: `${top}plugins/x/`, top }), [
		`${top}plugins/x/docs/one.png`,
		`${top}two.JPG`,
		`${top}plugins/three.gif`,
		`${top}plugins/x/real.png`,
		"https://raw.githubusercontent.com/a/b/main/four.webp",
	]);
	for (const address of [
		"https://evil.example/x.png",
		"http://raw.githubusercontent.com/a/b/HEAD/x.png",
		"https://me@raw.githubusercontent.com/a/b/HEAD/x.png",
		"https://raw.githubusercontent.com.evil.example/a/b/x.png",
		"https://raw.githubusercontent.com/a/b/HEAD/x.svg",
		"data:image/png;base64,AAAA",
	])
		equal(pictureAt(URL.parse(address)), undefined, address);
	equal(typeOf(PNG), "image/png");
	equal(typeOf(Buffer.from(`<svg onload="alert(1)">${" ".repeat(200)}</svg>`)), undefined);
});

test("pictures come as data addresses, the one the list names first, asked for once, failures left out", async () => {
	const raw = RAW;
	const { catalogue, asked } = web({
		[`${raw}/ann/amp/HEAD/plugins/look/README.md`]: "![fake](fake.png) ![real](real.png)",
		[`${raw}/ann/amp/HEAD/plugins/look/fake.png`]: `<html>${" ".repeat(200)}`,
		[`${raw}/ann/amp/HEAD/plugins/look/real.png`]: PNG,
		[`${raw}/ivy/pocket/HEAD/shot.png`]: PNG,
		[`${raw}/dan/browser/HEAD/README.md`]: "![big](big.png)",
		[`${raw}/dan/browser/HEAD/big.png`]: Buffer.concat([PNG, Buffer.alloc(1_500_000)]),
	});
	const wanted = ["ann/amp/plugins/look", "ivy/pocket", "dan/browser", "finn/voice", "no/such"];
	const pictures = await catalogue.pictures(wanted);
	deepEqual(
		pictures.map(({ key }) => key),
		["ann/amp/plugins/look", "ivy/pocket"],
	);
	ok(!asked.some((address) => address.includes("evil") || address.includes("pocket/HEAD/README")));
	match(pictures[0]?.data ?? "", /^data:image\/png;base64,iVBOR/);
	const before = asked.length;
	deepEqual(await catalogue.pictures(wanted), pictures);
	equal(asked.length, before);
});
