// Draws the app as it is today into shots/, by hand: a real Pi of the test kit's own, in a folder of its own, with the
// real list. Installs one plugin there, the maker's own, at an older commit, and brings it up to date through the app.
//   node --import @earendil-works/pi-roam/v1/testing/register test/shots.node.ts
// ONLY=own skips the other pages. WEBKIT names a Python with Playwright and its WebKit: Safari's engine draws them too.

import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { chromium, copyTo, ROOT } from "./copy.ts";

const SIZES = [
	["phone", 402, 874],
	["small", 320, 640],
	["tablet", 768, 1024],
	["laptop", 1024, 768],
	["desktop", 1440, 900],
] as const;

it("draws the app", { timeout: 600_000 }, async () => {
	const at = await chromium();
	if (at !== undefined) process.env.CHROMIUM_BIN = at;
	const folder = await mkdtemp(join(tmpdir(), "khosla-shots-"));
	const copy = join(folder, "khosla-remix");
	mkdirSync(copy);
	await copyTo(copy);
	const shots = join(ROOT, "shots");
	mkdirSync(shots, { recursive: true });
	const page = await openPage(
		{
			plugins: [copy],
			as: owner,
			viewport: { width: 402, height: 874, phone: true },
			ownServer: "it looks things up",
			allowWarnings: "only drawn",
		},
		context,
	);
	const { browser } = page;
	const collections = (await (await fetch("https://roamhub.dev/collections.json")).json()) as { title: string }[];
	const wait = (words: string) => browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);
	const quiet = () => new Promise((resolve) => setTimeout(resolve, 2_500));
	const press = async (label: string) => {
		const button = `[...document.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.innerText).trim().startsWith(${JSON.stringify(label)}))`;
		await browser.wait(`${button} !== undefined`);
		await browser.evaluate(`void (${button}.scrollIntoView({ block: "center" }), ${button}.click())`);
	};
	const drawn = async (name: string, width: number, height: number) => {
		const shot = (await browser.call("Page.captureScreenshot", { format: "png" })) as { data: string };
		await writeFile(join(shots, `${name}-${width}.png`), Buffer.from(shot.data, "base64"));
		const over = await browser.evaluate<string>(
			`JSON.stringify([...document.querySelectorAll("main *, [role=dialog] *")].filter((each) => { const box = each.getBoundingClientRect(); return box.width > 0 && box.right > innerWidth + 1 && !each.closest("[class*=strip]"); }).slice(0, 3).map((each) => each.className))`,
		);
		if (over !== "[]") console.log(name, width, height, "wider than the page:", over);
	};
	try {
		const sized = async (width: number, height: number, scheme: "light" | "dark") => {
			const phone = width < 768;
			await browser.size({ width, height, phone });
			await browser.call("Emulation.setDeviceMetricsOverride", {
				width,
				height,
				deviceScaleFactor: 2,
				mobile: phone,
			});
			await browser.colorScheme(scheme);
		};
		for (const scheme of process.env.ONLY === "own" ? [] : (["light", "dark"] as const))
			for (const [, width, height] of SIZES) {
				if (scheme === "dark" && width !== 402 && width !== 1440) continue;
				const end = scheme === "dark" ? "-dark" : "";
				await sized(width, height, scheme);
				await page.open("/?app=khosla.remix.app");
				await wait("By kind");
				await quiet();
				await drawn(`start${end}`, width, height);
				await browser.evaluate(
					`void [...document.querySelectorAll("h2")].find((each) => each.innerText === "New").scrollIntoView()`,
				);
				await quiet();
				await drawn(`start-more${end}`, width, height);
				await browser.evaluate(
					`void [...document.querySelectorAll("h2")].find((each) => each.innerText === "By kind").scrollIntoView()`,
				);
				await drawn(`start-kinds${end}`, width, height);
				await press(collections[0]?.title ?? "");
				await wait(", by ");
				await quiet();
				await drawn(`collection${end}`, width, height);
				await press("Back");
				await wait("By kind");
				await press("About ");
				await browser.wait(`document.querySelector('[data-get="ready"], [data-get="stopped"]') !== null`);
				await quiet();
				await drawn(`plugin${end}`, width, height);
				await browser.evaluate(`void document.querySelector("[data-get]").parentElement.scrollTo(0, 99999)`);
				await drawn(`plugin-end${end}`, width, height);
				await press("Make it mine");
				await wait("What should be different?");
				await quiet();
				await drawn(`mine${end}`, width, height);
				await browser.escape();
				await browser.evaluate(`void document.querySelector("input[type=search]").focus()`);
				await browser.type("input[type=search]", "stop agents from deleting files");
				await browser.enter();
				await wait("None of these?");
				await quiet();
				await drawn(`search${end}`, width, height);
			}
		if (process.env.WEBKIT !== undefined) {
			const signedIn = await browser.evaluate<string>("JSON.stringify({ ...localStorage })");
			const args = [join(ROOT, "test/webkit.py"), page.origin, signedIn, shots, collections[0]?.title ?? ""];
			const { stdout } = await promisify(execFile)(process.env.WEBKIT, args, { timeout: 300_000 });
			console.log(stdout);
		}
		const OWN = "git:github.com/gvkhosla/pim@7b4d370032514aa536d1d54453d9a4eae4add8e7";
		const client = await page.server.client(page.as, context);
		const installed = await client.root(async (ctx) => {
			const control = await ctx.get(ControlPlugins, {});
			const found = await control.lookUp({ source: OWN }, ctx);
			if (found.kind !== "ready") return found;
			return control.install({ ticket: found.ticket, turnOn: [] }, ctx);
		}, context);
		console.log("its older version:", installed.kind);
		for (const [width, height] of [
			[402, 874],
			[1440, 900],
		] as const) {
			await sized(width, height, "light");
			await page.open("/?app=khosla.remix.app");
			await wait("New versions");
			await quiet();
			await drawn("newer", width, height);
			await press("New version of Pim");
			await wait("Version 0.8.0 is out.");
			await quiet();
			await drawn("newer-plugin", width, height);
			await browser.evaluate('void document.querySelector("[data-get]").parentElement.scrollTo(0, 99999)');
			await drawn("newer-plugin-end", width, height);
			if (width !== 1440) continue;
			await press("Update to 0.8.0");
			await wait("Pim is up to date.");
			await quiet();
			await drawn("updated", width, height);
			await page.open("/?app=khosla.remix.app");
			await wait("Yours");
			await quiet();
			await press("See all: Yours");
			await wait("Made by others");
			await quiet();
			await drawn("yours", width, height);
			await sized(402, 874, "light");
			await quiet();
			await drawn("yours", 402, 874);
			await press("About Pim");
			await wait("You have the newest version.");
			await quiet();
			await drawn("has", 402, 874);
		}
		console.log("errors", browser.errors, page.server.errors);
	} finally {
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});
