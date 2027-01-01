// The plugin in a folder of its own, as Pi's test kit can build it, and a browser for its page.

import { cp, readdir, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Pi's test kit can't build a plugin whose own folder holds the node_modules Pi is in: this one links to them. */
export async function copyTo(folder: string): Promise<void> {
	for (const { name } of (await readdir(ROOT, { withFileTypes: true })).filter((entry) => entry.isFile()))
		if (/\.(?:tsx?|css|json)$/.test(name)) await cp(join(ROOT, name), join(folder, name));
	await cp(join(ROOT, "reader"), join(folder, "reader"), { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(folder, "node_modules"));
}

/** The newest Chromium of Playwright's, where nothing else is named. */
export async function chromium(): Promise<string | undefined> {
	if (process.env.CHROMIUM_BIN !== undefined) return process.env.CHROMIUM_BIN;
	const kept = join(homedir(), "Library/Caches/ms-playwright");
	const versions = (await readdir(kept).catch(() => []))
		.filter((name) => /^chromium-\d+$/.test(name))
		.sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
	for (const version of versions) {
		const files = await readdir(join(kept, version), { recursive: true });
		const found = files.find((file) => /\.app\/Contents\/MacOS\/[^/]+$/.test(file) && !file.includes("Helper"));
		if (found !== undefined) return join(kept, version, found);
	}
	return undefined;
}
