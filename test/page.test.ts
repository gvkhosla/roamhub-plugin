// Runs the page's tests (test/page/) in a browser. Pi's test kit can't build a plugin whose own folder holds the
// node_modules Pi is in, so they run in a copy that links to them.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { chromium, copyTo, ROOT } from "./copy.ts";

it("the page, in a browser", { timeout: 300_000 }, async () => {
	const browser = await chromium();
	const copy = await mkdtemp(join(tmpdir(), "remix-page-test-"));
	try {
		await copyTo(copy);
		await cp(join(ROOT, "test/page"), join(copy, "test/page"), { recursive: true });
		const register = ["--import", "@earendil-works/pi-roam/v1/testing/register"];
		const env: NodeJS.ProcessEnv = { ...process.env, ...(browser === undefined ? {} : { CHROMIUM_BIN: browser }) };
		// This process is a test itself: its mark would make the other one a part of it.
		delete env.NODE_TEST_CONTEXT;
		const run = spawn(process.execPath, [...register, "--test", "test/page/page.test.tsx"], { cwd: copy, env });
		let said = "";
		for (const stream of [run.stdout, run.stderr])
			stream.on("data", (data) => {
				said += data;
			});
		const code = await new Promise((resolve) => run.on("close", resolve));
		assert.equal(code, 0, said);
	} finally {
		await rm(copy, { recursive: true, force: true });
	}
});
