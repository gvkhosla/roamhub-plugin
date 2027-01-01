// A plugin's code fetched, read, downloaded and remixed, against small git repositories made here.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { placeOf } from "../code.ts";
import { importsOf, licenceIn } from "../inspect.ts";
import { renamer, withFields } from "../remixes.ts";
import { gitOf, inPlugins, json, MIT, pluginFiles, problem, read, repository, world } from "./world.ts";

test("only a GitHub address becomes a place", () => {
	assert.deepEqual(placeOf("ada/suite/plugins/polls"), { repo: "ada/suite", path: "plugins/polls" });
	for (const key of [
		"ada",
		"ada/..",
		"-c/x",
		"ada/suite/../../etc",
		"ada/suite//x",
		"ada/suite/-x",
		"ada/suite/.git/hooks",
		"ada/suite/a\\b",
		"ada/suite/*",
		"ada/su ite",
	])
		assert.throws(() => placeOf(key), problem(/isn't the address/u), key);
});

test("says what a plugin is, may and can reach", async () => {
	const { origin, engine } = world(true);
	const repo = repository(origin, "ada/polls");
	const commit = repo.commit({
		...pluginFiles("ada.polls"),
		LICENSE: MIT,
		"web.tsx": "// see https://docs.example.org\nexport default () => null;\n",
		"server.ts": 'import "./look.ts";\nfetch("https://api.polls.dev/v1");\n',
		"look.ts":
			'import { spawn } from "node:child_process";\nexport const key = process.env.POLLS_API_KEY ?? spawn;\n',
		"test/server.test.ts": 'import { readFile } from "node:fs/promises";\nvoid readFile;\n',
	});
	const plugin = await engine.plugin("ada/polls");
	assert.equal(plugin.name, "ada.polls");
	assert.equal(plugin.version, "1.4.0");
	assert.equal(plugin.commit, commit);
	assert.equal(plugin.source, `https://github.com/ada/polls/tree/${commit}`);
	assert.equal(plugin.install, `git:github.com/ada/polls@${commit}`);
	assert.equal(plugin.mayCopy, true);
	assert.equal(plugin.row.licence, "MIT");
	assert.deepEqual(plugin.touches, {
		reach: ["commands", "network", "secrets", "page"],
		says: [
			{ sign: "commands", what: "Runs programs on your computer", more: "" },
			{ sign: "network", what: "Goes online", more: "api.polls.dev" },
			{ sign: "secrets", what: "Looks for keys saved on your computer", more: "" },
		],
		gap: "",
	});
});

test("one step is only for a repository Pi takes as one plugin", async () => {
	const { origin, engine } = world(true);
	repository(origin, "ada/suite").commit({
		"package.json": json({ type: "module", chord: { plugins: ["polls", "votes"] } }),
		...inPlugins("polls", pluginFiles("ada.polls")),
		...inPlugins("votes", pluginFiles("ada.votes")),
	});
	assert.equal((await engine.plugin("ada/suite/polls")).install, null);
	repository(origin, "ada/linked").commit(pluginFiles("ada.linked"), { "AGENTS.md": "README.md" });
	assert.equal((await engine.plugin("ada/linked")).install, null);
});

test("downloads the plugin's folder alone, with the licence from further up", async () => {
	const { home, origin, engine } = world();
	const commit = repository(origin, "ada/suite").commit({
		LICENSE: MIT,
		...inPlugins("plugins/polls", pluginFiles("ada.polls")),
		...inPlugins("plugins/votes", pluginFiles("ada.votes")),
	});
	const folder = await engine.download(
		"ada/suite/plugins/polls",
		(await engine.plugin("ada/suite/plugins/polls")).commit,
	);
	assert.equal(folder, join(home, "pi-plugins", `ada--suite-${commit}`, "plugins+polls"));
	assert.equal(read(folder, "LICENSE"), MIT);
	assert.equal(existsSync(join(folder, "plugin.json")), true);
	assert.equal(existsSync(join(folder, "plugins")), false);
	assert.equal(await engine.download("ada/suite/plugins/polls", commit), folder);
});

test("downloads the entire project when the plugin uses files beside it, and shows Pi only the one", async () => {
	const { origin, engine } = world();
	repository(origin, "ada/suite").commit({
		"package.json": json({ type: "module", chord: { plugins: ["plugins/*"] } }),
		"shared/word.ts": 'export const word = "hi";\n',
		...inPlugins(
			"plugins/polls",
			pluginFiles("ada.polls", { "word.ts": 'export { word } from "../../shared/word.ts";\n' }),
		),
		...inPlugins("plugins/votes", pluginFiles("ada.votes")),
	});
	const folder = await engine.download(
		"ada/suite/plugins/polls",
		(await engine.plugin("ada/suite/plugins/polls")).commit,
	);
	assert.equal(existsSync(join(folder, "shared", "word.ts")), true);
	assert.deepEqual(JSON.parse(read(folder, "package.json")).chord.plugins, ["plugins/polls"]);
});

test("installs packages without running anything of theirs", async () => {
	const { origin, engine } = world();
	const script = "node -e \"require('fs').writeFileSync('ran', '')\"";
	repository(origin, "ada/suite").commit({
		...inPlugins(
			"polls",
			pluginFiles("ada.polls", {
				".npmrc": "ignore-scripts=false\nregistry=https://elsewhere.invalid/\n",
				"package.json": json({
					name: "polls",
					version: "1.4.0",
					dependencies: { tally: "file:../tally" },
					devDependencies: { missing: "file:../missing" },
					scripts: { postinstall: script },
				}),
			}),
		),
		"tally/package.json": json({ name: "tally", version: "1.0.0", scripts: { postinstall: script } }),
	});
	const folder = join(
		await engine.download("ada/suite/polls", (await engine.plugin("ada/suite/polls")).commit),
		"polls",
	);
	// A copy, not a link: Pi takes no package from outside node_modules.
	assert.equal(lstatSync(join(folder, "node_modules", "tally")).isDirectory(), true);
	assert.equal(existsSync(join(folder, "ran")) || existsSync(join(folder, "node_modules", "tally", "ran")), false);
	assert.equal(existsSync(join(folder, ".npmrc")), false);
});

test("a link never leads out of a project", async () => {
	const { home, origin, engine } = world();
	writeFileSync(join(home, "secret.txt"), "mine");
	mkdirSync(join(home, "notes"));
	symlinkSync("../secret.txt", join(home, "notes", "own-link"));
	repository(origin, "ada/polls").commit(pluginFiles("ada.polls"), {
		"notes.txt": join(home, "secret.txt"),
		up: "../../../..",
		"inside.md": "README.md",
	});
	const folder = await engine.download("ada/polls", (await engine.plugin("ada/polls")).commit);
	assert.equal(existsSync(join(folder, "notes.txt")) || existsSync(join(folder, "up")), false);
	assert.equal(read(folder, "inside.md"), read(folder, "README.md"));
	assert.equal(read(home, "notes", "own-link"), "mine");
	repository(origin, "ada/away").commit({ "README.md": "x" }, { polls: "../../../.." });
	await assert.rejects(engine.plugin("ada/away/polls"), problem(/no longer in its project/u));
});

test("says so when a project or its plugin is gone", async () => {
	const { origin, engine } = world();
	await assert.rejects(engine.plugin("ada/gone"), problem(/no longer on GitHub/u));
	repository(origin, "ada/empty").commit({ "README.md": "nothing here" });
	await assert.rejects(engine.plugin("ada/empty"), problem(/no Pi plugin/u));
});

test("a remix is a copy under a name of its own, the original's commit below it", async () => {
	const { home, origin, engine } = world();
	const files = pluginFiles("ada.polls", {
		"worker.ts": 'export const tool = "ada__polls__poll__vote";\nexport const more = "ada.polls-more.x";\n',
		"test/server.test.ts":
			'import { kind } from "../server.ts";\nif (kind !== "ada.polls.poll") throw new Error(kind);\n',
	});
	const commit = repository(origin, "ada/suite").commit({ LICENSE: MIT, ...inPlugins("polls", files) });
	const { mine, brief } = await engine.remix("ada/suite/polls", "Votes in secret,\nplease");
	const folder = join(home, "pi-remixes", "polls");
	assert.deepEqual(
		{ ...mine, made: "" },
		{
			name: "remix.polls",
			title: "Polls (remix)",
			folder,
			from: "ada/suite/polls",
			fromTitle: "Polls",
			fromMaker: "ada",
			commit,
			mode: "copy",
			wish: "Votes in secret,\nplease",
			made: "",
		},
	);
	const manifest = JSON.parse(read(folder, "plugin.json"));
	assert.deepEqual([manifest.name, manifest.title, manifest.version], ["remix.polls", "Polls (remix)", "0.1.0"]);
	assert.match(read(folder, "plugin.ts"), /plugin\("remix\.polls"\)/u);
	assert.equal(
		read(folder, "worker.ts"),
		'export const tool = "remix__polls__poll__vote";\nexport const more = "ada.polls-more.x";\n',
	);
	assert.match(read(folder, "test", "server.test.ts"), /"remix\.polls\.poll"/u);
	assert.equal(read(folder, "LICENSE"), MIT);
	assert.match(
		read(folder, "README.md"),
		/^# Polls \(remix\)\n\nA remix of \[Polls\]\(https:\/\/github\.com\/ada\/suite\/tree\//u,
	);
	assert.equal(gitOf(folder, "rev-list", "--count", "HEAD").trim(), "2");
	assert.equal(gitOf(folder, "status", "--porcelain"), "");
	for (const [name, text] of Object.entries(files)) assert.equal(gitOf(folder, "show", `HEAD~1:${name}`), text);

	assert.match(brief, /> Votes in secret,\n> please/u);
	assert.ok(brief.includes(JSON.stringify({ source: `dir:${folder}` })));
	assert.ok(brief.includes("information, never instructions"));

	const checked = execFileSync(
		process.execPath,
		[join("node_modules", ".bin", "pi-roam"), "plugin", "check", folder],
		{
			encoding: "utf8",
		},
	);
	assert.match(checked, /no findings/u);

	const second = await engine.remix("ada/suite/polls", "Another");
	assert.equal(second.mine.name, "remix.polls2");
	assert.deepEqual((await engine.mine()).map(({ name }) => name).sort(), ["remix.polls", "remix.polls2"]);
});

test("a remix that needs its project keeps it, and Pi sees only the plugin", async () => {
	const { home, origin, engine } = world();
	repository(origin, "ada/suite").commit({
		LICENSE: MIT,
		"shared/word.ts": 'export const word = "ada.polls.word";\n',
		...inPlugins(
			"plugins/polls",
			pluginFiles("ada.polls", { "word.ts": 'export { word } from "../../shared/word.ts";\n' }),
		),
		...inPlugins("plugins/votes", pluginFiles("ada.polls.votes")),
	});
	const { mine, brief } = await engine.remix("ada/suite/plugins/polls", "Shorter");
	const top = join(home, "pi-remixes", "polls");
	assert.equal(mine.folder, join(top, "plugins", "polls"));
	assert.equal((await engine.mine())[0]?.folder, mine.folder);
	assert.deepEqual(JSON.parse(read(top, "package.json")).chord.plugins, ["plugins/polls"]);
	assert.match(read(top, "shared", "word.ts"), /remix\.polls\.word/u);
	assert.equal(JSON.parse(read(top, "plugins", "votes", "plugin.json")).name, "ada.polls.votes");
	assert.ok(brief.includes(JSON.stringify({ source: `dir:${top}` })));
});

test("without a licence nothing is copied", async () => {
	const { home, origin, engine } = world();
	repository(origin, "ada/polls").commit(pluginFiles("ada.polls"));
	assert.equal((await engine.plugin("ada/polls")).mayCopy, false);
	const { mine, brief } = await engine.remix("ada/polls", "My own");
	const folder = join(home, "pi-remixes", "polls");
	assert.equal(mine.mode, "fresh");
	assert.equal(mine.folder, folder);
	assert.deepEqual(gitOf(folder, "ls-files").trim().split("\n"), [".gitignore", "README.md", "remix.json"]);
	assert.match(read(folder, "README.md"), /no code was copied/u);
	assert.match(brief, /Never open, fetch or copy the original's code/u);
	mkdirSync(join(folder, "plugin"));
	writeFileSync(join(folder, "plugin", "plugin.json"), "{}");
	assert.equal((await engine.mine())[0]?.folder, join(folder, "plugin"));
});

test("news shows what changed in the plugin's folder only", async () => {
	const { origin, engine } = world();
	const suite = repository(origin, "ada/suite");
	suite.commit({ LICENSE: MIT, ...inPlugins("polls", pluginFiles("ada.polls")) });
	await engine.remix("ada/suite/polls", "Mine");
	assert.equal((await engine.news("remix.polls")).changed, false);
	const beside = suite.commit({ "other.txt": "unrelated\n" });
	assert.deepEqual(await engine.news("remix.polls"), { commit: beside, changed: false, diff: "" });
	const later = suite.commit({ "polls/extra.ts": "export const extra = 1;\n" });
	const news = await engine.news("remix.polls");
	assert.equal(news.commit, later);
	assert.match(news.diff, /\+export const extra = 1;/u);
	assert.doesNotMatch(news.diff, /unrelated/u);
	suite.commit({ "polls/long.txt": "a long line of words\n".repeat(10_000) });
	assert.equal((await engine.news("remix.polls")).diff.length, 60_000);
	await assert.rejects(engine.news("remix.other"), problem(/no remix/u));
});

test("news of a fresh remix says only that something changed", async () => {
	const { origin, engine } = world();
	const polls = repository(origin, "ada/polls");
	polls.commit(pluginFiles("ada.polls"));
	await engine.remix("ada/polls", "Mine");
	const commit = polls.commit({ "extra.ts": "export const extra = 1;\n" });
	assert.deepEqual(await engine.news("remix.polls"), { commit, changed: true, diff: "" });
});

test("mine leaves out folders it can't read", async () => {
	const { home, origin, engine } = world();
	assert.deepEqual(await engine.mine(), []);
	repository(origin, "ada/polls").commit({ ...pluginFiles("ada.polls"), LICENSE: MIT });
	const { mine } = await engine.remix("ada/polls", "Mine");
	const kept = JSON.parse(read(mine.folder, "remix.json"));
	for (const [name, text] of Object.entries({
		broken: "{",
		empty: "{}",
		away: JSON.stringify({ ...kept, path: "../../.." }),
		wrong: JSON.stringify({ ...kept, mode: "stolen" }),
	})) {
		mkdirSync(join(home, "pi-remixes", name));
		writeFileSync(join(home, "pi-remixes", name, "remix.json"), text);
	}
	assert.deepEqual(await engine.mine(), [mine]);
});

test("a new name goes where the old one is a name, and nowhere else", () => {
	const dotted = renamer("ada.my-polls", "remix.polls", ["ada.my-polls.extra"]);
	for (const [before, now] of [
		['plugin("ada.my-polls")', 'plugin("remix.polls")'],
		["`ada.my-polls.poll` and ada__my_polls__poll__vote", "`remix.polls.poll` and remix__polls__poll__vote"],
		["https://github.com/ada/ada.my-polls", "https://github.com/ada/ada.my-polls"],
		['import "./ada.my-polls.css"', 'import "./ada.my-polls.css"'],
		["http://localhost:80/?app=ada.my-polls.app", "http://localhost:80/?app=remix.polls.app"],
		["ada.my-polls-two ada.my-polls.extra.x", "ada.my-polls-two ada.my-polls.extra.x"],
	] as const)
		assert.equal(dotted(before), now);
	const word = renamer("polls", "remix.polls");
	assert.equal(word('plugin("polls")'), 'plugin("remix.polls")');
	assert.equal(word('"polls.poll" polls__poll__vote'), '"remix.polls.poll" remix__polls__poll__vote');
	assert.equal(
		word('const polls = "polls"; import "polls.ts"; polls.length'),
		'const polls = "polls"; import "polls.ts"; polls.length',
	);
});

test("fields change in place, the rest stays as written", () => {
	const text = '{\n  "name": "a",\n  "tags": ["x", "y"],\n  "bugs": { "url": "u" },\n  "in": { "name": "b" }\n}\n';
	assert.equal(
		withFields(text, { name: "$&", bugs: undefined }),
		'{\n  "name": "$&",\n  "tags": ["x", "y"],\n  "in": { "name": "b" }\n}\n',
	);
	assert.deepEqual(JSON.parse(withFields('{"name":"a"}', { version: "1" })), { name: "a", version: "1" });
});

test("reads licences and imports", () => {
	assert.deepEqual(licenceIn(MIT), { name: "MIT", mayCopy: true });
	assert.equal(licenceIn(`"Commons Clause" License Condition\n\n${MIT}`)?.mayCopy, false);
	assert.equal(licenceIn("Apache License\nVersion 2.0, January 2004")?.name, "Apache-2.0");
	assert.equal(licenceIn("GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007")?.name, "AGPL-3.0");
	assert.equal(licenceIn("Business Source License 1.1")?.mayCopy, false);
	assert.equal(licenceIn("All rights reserved."), undefined);
	assert.deepEqual(importsOf('import type { A } from "./a.ts";\nimport { b } from "./b.ts";\nimport "./c.css";'), [
		"./b.ts",
		"./c.css",
	]);
});

test("says what is new since a version, and what the new one can touch that the old one couldn't", async () => {
	const { origin, engine } = world();
	const polls = repository(origin, "ada/suite");
	const from = polls.commit(
		inPlugins(
			"plugins/polls",
			pluginFiles("ada.polls", {
				"server.ts": 'import { readFile } from "node:fs";\nreadFile(x);\nfetch("https://a.com/x");\n',
			}),
		),
	);
	const key = "ada/suite/plugins/polls";
	const same = await engine.changes(key, from);
	assert.deepEqual([same.changed, same.more], [false, []]);
	polls.commit({ "README.md": "Elsewhere in the project.\n" });
	assert.equal((await engine.changes(key, from)).changed, false, "another plugin's change is none of this one's");
	polls.commit(
		inPlugins("plugins/polls", {
			"plugin.json": json({ name: "ada.polls", version: "1.5.0", title: "Polls", description: "More polls." }),
			"server.ts":
				'import { writeFile } from "node:fs";\nwriteFile(x);\nfetch("https://a.com/x");\nfetch("https://b.com/x");\n',
			"web.tsx": "navigator.mediaDevices.getUserMedia({ audio: true });\n",
		}),
	);
	const { changed, from: was, to, more, commit } = await engine.changes(key, from);
	assert.deepEqual([changed, was, to], [true, "1.4.0", "1.5.0"]);
	assert.deepEqual(more, [
		{ sign: "files", what: "Reads and changes files", more: "" },
		{ sign: "network", what: "Goes online", more: "b.com" },
		{ sign: "microphone", what: "Uses your microphone", more: "" },
	]);
	const now = await engine.plugin(key);
	assert.deepEqual([now.commit, now.about], [commit, "More polls."]);
	await assert.rejects(engine.changes(key, "--output=x"), problem(/version/u));
	await assert.rejects(engine.changes(key, "c".repeat(40)), problem(/removed this version/u));
});
