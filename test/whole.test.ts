// A plugin's whole life on a real Pi, as the owner sees it in the app: found, read, installed, changed by its maker,
// brought up to date, removed. Only a full page shows that Pi takes what the app hands it. GitHub and the site are a
// folder of this test's: nothing reaches the network.

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { chromium, copyTo } from "./copy.ts";
import { inPlugins, json, pluginFiles, repository } from "./world.ts";

/** The engine as it is, but for where it fetches from. */
const engineFor = (origin: string) => `
import { execFileSync } from "node:child_process";
import { Catalogue } from "./catalogue.ts";
import { engineOf as made } from "./made-engine.ts";
const origin = ${JSON.stringify(origin)};
const row = { key: "ada/suite/plugins/polls", name: "Polls", about: "Polls in a workspace.", kind: "Boards", stars: 3, licence: null, install: null, found: "2026-12-30", url: "https://github.com/ada/suite/tree/HEAD/plugins/polls" };
const fetch = async (input: unknown) => {
	const url = new URL(String(input));
	if (url.pathname.endsWith("/plugins.json")) return new Response(JSON.stringify({ updated: new Date().toISOString(), plugins: [row] }));
	const [, repo, ref, file] = /^\\/([^/]+\\/[^/]+)\\/([^/]+)\\/(.+\\.json)$/.exec(url.pathname) ?? [];
	if (url.host !== "raw.githubusercontent.com" || file === undefined) return new Response("no", { status: 404 });
	return new Response(execFileSync("git", ["show", ref + ":" + file], { cwd: origin + "/" + repo + ".git" }));
};
export const engineOf = ({ home }: { home: string }) =>
	made({ home, origin: "file://" + origin + "/", catalogue: new Catalogue({ fetch: fetch as typeof globalThis.fetch }) });
`;

it("finds, installs, updates and removes a plugin", { timeout: 300_000 }, async (t) => {
	const browserAt = await chromium();
	if (browserAt !== undefined) process.env.CHROMIUM_BIN = browserAt;
	const folder = await mkdtemp(join(tmpdir(), "khosla-whole-"));
	const [copy, origin] = [join(folder, "khosla-remix"), join(folder, "origin")];
	mkdirSync(copy);
	await copyTo(copy);
	await rename(join(copy, "make-engine.ts"), join(copy, "made-engine.ts"));
	await writeFile(join(copy, "make-engine.ts"), engineFor(origin));
	const suite = repository(origin, "ada/suite");
	const manifest = (version: string) => ({
		"plugin.json": json({
			$schema: "https://pi.dev/schemas/pi-roam-plugin.schema.json",
			name: "ada.polls",
			version,
			title: "Polls",
			description: "Polls in a workspace, in full.",
		}),
		"package.json": json({
			name: "polls",
			version,
			type: "module",
			peerDependencies: { "@earendil-works/pi-roam": "^1.12.0" },
		}),
	});
	const server = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';
	suite.commit(inPlugins("plugins/polls", { ...pluginFiles("ada.polls"), ...manifest("1.0.0"), "server.ts": server }));
	const page = await openPage(
		{
			plugins: [copy],
			as: owner,
			viewport: { width: 402, height: 874, phone: true },
			ownServer: "it installs plugins",
			allowWarnings: "the test kit's own page",
		},
		context,
	);
	t.after(async () => {
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
	});
	const { browser } = page;
	const installed = async () => {
		const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
		return runtime.plugins
			.rows()
			.all.flatMap(({ manifest }) => (manifest?.name.startsWith("ada.") ? [manifest.name] : []));
	};
	const shows = (words: string) => browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);
	const press = async (words: string) => {
		const button = `[...document.querySelectorAll("button")].find((each) => !each.disabled && (each.getAttribute("aria-label") ?? each.innerText).trim() === ${JSON.stringify(words)})`;
		await browser.wait(`${button} !== undefined`);
		await browser.evaluate(`void ${button}.setAttribute("data-test-press", "")`);
		await browser.click("[data-test-press]");
		await browser.evaluate('document.querySelector("[data-test-press]")?.removeAttribute("data-test-press")');
	};
	await page.open("/?app=khosla.remix.app");
	await press("Install Polls");
	await shows("Polls in a workspace, in full.");
	await shows("Stays inside Pi");
	await shows("A program read version 1.0.0 just now.");
	assert.deepEqual(await installed(), [], "nothing before the press");
	await press("Install 1.0.0");
	await shows("Polls is installed.");
	assert.deepEqual(await installed(), ["ada.polls"]);
	await shows("Make it mine");
	await browser.back();
	await shows("Installed");

	suite.commit(
		inPlugins("plugins/polls", {
			...manifest("1.1.0"),
			"server.ts": `import { readFile } from "node:fs";\nexport const read = () => readFile("x", () => {});\n${server}`,
		}),
	);
	await page.open("/?app=khosla.remix.app");
	// The version this Pi has is asked for once; the newer one shows at the next start of the list.
	await press("About Polls");
	await shows("You have 1.0.0. Version 1.1.0 is out.");
	await shows("New in what it can touch");
	await press("Update to 1.1.0");
	await shows("Polls is up to date.");
	await browser.back();
	await press("About Polls");
	await shows("You have the newest version.");
	await press("Remove");
	await shows("Remove Polls? What it saved stays.");
	await press("Remove");
	await shows("Polls is removed.");
	assert.deepEqual(await installed(), []);
	await browser.back();
	await press("Install Polls");
	await shows("Install 1.1.0");
	assert.deepEqual(page.server.errors, []);
});
