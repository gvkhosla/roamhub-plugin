// Fetches a plugin's code from GitHub and puts it where Pi can install it. Nothing of it runs here: git without hooks,
// submodules or anyone's settings, npm without install scripts.

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readlink, realpath, rename, rm, stat, utimes } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { Problem } from "./engine.ts";
import { filesBelow, isObject, jsonOf, linksBelow, NOTICES, reachesOut, within, writeJson } from "./inspect.ts";
import { hidesGit, tame } from "./packages.ts";

const GITHUB = "https://github.com/";
// Pi's own bounds for a plugin it fetches.
const BYTES_MAX = 256 * 1024 * 1024;
const ENTRIES_MAX = 100_000;
const FETCH_MS = 180_000;
const QUICK_MS = 30_000;
const NPM_MS = 240_000;
const KEEP_MS = 7 * 24 * 60 * 60_000;

/** Where a plugin's code is: its repository and its folder in it, "" at the top. */
export type Place = { repo: string; path: string };
/** A plugin's code on this computer: its repository's files at one commit, read only. */
export type Fetched = Place & { commit: string; top: string; folder: string; links: boolean };

/** Checked before any of it reaches a command or a path; the words come from strangers. */
function checked({ repo, path }: Place): Place {
	const [owner = "", name = "", ...rest] = repo.split("/");
	const fine =
		rest.length === 0 &&
		/^[A-Za-z\d][A-Za-z\d_-]{0,99}$/u.test(owner) &&
		/^(?!\.{1,2}$)[A-Za-z\d._-]{1,100}$/u.test(name) &&
		!/\.git$/iu.test(name) &&
		path.length <= 300 &&
		(path === "" ||
			path
				.split("/")
				.every(
					(part) =>
						/^(?![-\s])[^\p{Cc}\p{Zl}\p{Zp}\\*?[\]{}!:"<>|+]+$/u.test(part) &&
						!/^(?:\.{1,2}|\.git|node_modules)$/iu.test(part) &&
						!/[\s.]$/u.test(part),
				));
	if (!fine) throw new Problem("This isn't the address of a plugin on GitHub.");
	return { repo, path };
}

/** The place a plugin's key names: owner/repo, then its folder. */
export function placeOf(key: string): Place {
	const [owner = "", name = "", ...path] = key.split("/");
	return checked({ repo: `${owner}/${name}`, path: path.join("/") });
}

type Ran = { out: string; err: string; failed: "" | "missing" | "late" | "stopped" | "full" | "refused" };

function run(command: string, args: readonly string[], options: Parameters<typeof execFile>[2]): Promise<Ran> {
	return new Promise((done) => {
		execFile(command, [...args], { maxBuffer: 64 * 1024 * 1024, ...options, encoding: "utf8" }, (error, out, err) => {
			const failed =
				error === null
					? ""
					: error.code === "ENOENT"
						? "missing"
						: error.name === "AbortError"
							? "stopped"
							: String(error.code) === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
								? "full"
								: error.killed
									? "late"
									: "refused";
			done({ out: String(out), err: String(err), failed });
		});
	});
}

/** git with none of the machine's settings: no hooks, no filters, no stored sign-in, nothing it could ask. */
export function git(args: readonly string[], options: Parameters<typeof execFile>[2] = {}, origin = GITHUB) {
	const kept = Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_") && name !== "SSH_ASKPASS");
	const settings = {
		"core.hooksPath": "/dev/null",
		"core.fsmonitor": "false",
		"credential.helper": "",
		"protocol.allow": "never",
		[origin.startsWith("https://") ? "protocol.https.allow" : "protocol.file.allow"]: "always",
		"submodule.recurse": "false",
		"gc.auto": "0",
		"maintenance.auto": "false",
		"http.lowSpeedLimit": "1000",
		"http.lowSpeedTime": "30",
	};
	return run("git", [...Object.entries(settings).flatMap(([name, value]) => ["-c", `${name}=${value}`]), ...args], {
		timeout: QUICK_MS,
		...options,
		env: {
			...Object.fromEntries(kept),
			GIT_CONFIG_NOSYSTEM: "1",
			GIT_CONFIG_GLOBAL: "/dev/null",
			GIT_TERMINAL_PROMPT: "0",
			GIT_LFS_SKIP_SMUDGE: "1",
			LC_ALL: "C",
			...options?.env,
		},
	});
}

/** What a failed git call means for the person. */
function gitProblem({ failed, err }: Ran): Problem {
	if (failed === "missing")
		return new Problem("Git isn't installed on the computer Pi runs on. On a Mac, xcode-select --install brings it.");
	if (failed === "late") return new Problem("GitHub took too long to answer. Try again in a minute.");
	if (/not our ref|unadvertised object|couldn't find remote ref/iu.test(err))
		return new Problem("The author has removed this version from GitHub.");
	if (/not found|could not read Username|Authentication failed|does not (?:exist|appear)/iu.test(err))
		return new Problem("This project is no longer on GitHub, or it is private now.");
	return new Problem("GitHub can't be reached right now. Try again in a minute.");
}

const exists = (path: string): Promise<boolean> =>
	stat(path).then(
		() => true,
		() => false,
	);

export class Code {
	readonly #home: string;
	readonly #origin: string;
	/** One job at a time per repository, so two never write the same files. */
	readonly #queues = new Map<string, Promise<unknown>>();
	#swept = false;

	/** `origin` is another place to fetch from, for tests. */
	constructor({ home, origin = GITHUB }: { home: string; origin?: string | undefined }) {
		this.#home = home;
		this.#origin = origin;
	}

	/** The plugin's code as its author has it now, or at `commit`. */
	async fetch(place: Place, commit?: string): Promise<Fetched> {
		const { repo, path } = checked(place);
		if (commit !== undefined) checkCommit(commit);
		return this.#alone(repo, async () => {
			const at = commit ?? (await this.#now(repo));
			const { top, links } = await this.#tree(repo, at);
			const { path: found } = checked({ repo, path: await pluginFolder(top, path) });
			return { repo, path: found, commit: at, top, folder: join(top, found), links };
		});
	}

	/** The commit the author's main branch is at. */
	async now(repo: string): Promise<string> {
		return this.#now(checked({ repo, path: "" }).repo);
	}

	/** What changed in the plugin's folder between two commits. */
	async diff(place: Place, from: string, to: string): Promise<string> {
		const { repo, path } = checked(place);
		checkCommit(from);
		return this.#alone(repo, async () => {
			for (const commit of [from, to]) await this.#get(repo, commit);
			const ran = await this.#git([
				`--git-dir=${this.#store(repo)}`,
				"--literal-pathspecs",
				"diff",
				"--no-color",
				"--no-ext-diff",
				"--no-textconv",
				from,
				to,
				...(path === "" ? [] : ["--", path]),
			]);
			// A diff too long to hold is cut by whoever asked anyway.
			if (ran.failed !== "" && ran.failed !== "full") throw gitProblem(ran);
			return ran.out;
		});
	}

	/** Puts the plugin, as it was at `commit`, where Pi can install it from; it stays there, for Pi runs it from there. */
	async download(place: Place, commit: string): Promise<string> {
		const { repo, path, top, folder } = await this.fetch(place, commit);
		const base = join(this.#home, "pi-plugins", `${repo.replace("/", "--")}-${commit}`);
		const to = join(base, path === "" ? basename(repo) : path.replaceAll("/", "+"));
		return this.#alone(repo, async () => {
			if (await exists(to)) return to;
			const draft = join(base, `.${randomUUID()}`);
			try {
				const whole = await copyPlugin({ top, folder, path, to: draft });
				await narrow(draft, whole ? path : "");
				await installPackages(draft, whole ? join(draft, path) : draft);
				await rename(draft, to);
			} catch (error) {
				await rm(draft, { recursive: true, force: true });
				throw error;
			}
			return to;
		});
	}

	/** Clears what nobody has looked at for a week; a remix and an installed plugin have files of their own. */
	async #sweep(): Promise<void> {
		const cache = join(this.#home, ".cache", "khosla-remix");
		for (const name of await readdir(cache).catch(() => [])) {
			const folder = join(cache, name);
			const info = await stat(folder).catch(() => undefined);
			if (info === undefined || Date.now() - info.mtimeMs < KEEP_MS) continue;
			await this.#alone(name.replace("--", "/"), () => rm(folder, { recursive: true, force: true })).catch(
				() => undefined,
			);
		}
	}

	async #alone<T>(repo: string, work: () => Promise<T>): Promise<T> {
		const key = repo.toLowerCase();
		const job = (this.#queues.get(key) ?? Promise.resolve()).then(work, work);
		const settled = job.catch(() => undefined);
		this.#queues.set(key, settled);
		try {
			return await job;
		} finally {
			if (this.#queues.get(key) === settled) this.#queues.delete(key);
		}
	}

	#cache(repo: string): string {
		return join(this.#home, ".cache", "khosla-remix", repo.toLowerCase().replace("/", "--"));
	}

	#store(repo: string): string {
		return join(this.#cache(repo), "git");
	}

	#git(args: readonly string[], options: Parameters<typeof execFile>[2] = {}): Promise<Ran> {
		return git(args, options, this.#origin);
	}

	async #ok(args: readonly string[], options: Parameters<typeof execFile>[2] = {}): Promise<string> {
		const ran = await this.#git(args, options);
		if (ran.failed !== "") throw gitProblem(ran);
		return ran.out;
	}

	async #now(repo: string): Promise<string> {
		const out = await this.#ok(["ls-remote", `${this.#origin}${repo}.git`, "HEAD"]);
		const commit = /^([\da-f]{40})\tHEAD$/mu.exec(out)?.[1];
		if (commit === undefined) throw new Problem("This project on GitHub is empty.");
		return commit;
	}

	/** Has `commit` in the repository's store, without its history. */
	async #get(repo: string, commit: string): Promise<void> {
		const store = this.#store(repo);
		if (!(await exists(join(store, "HEAD")))) await this.#ok(["init", "-q", "--bare", "--template=", store]);
		const has = await this.#git([`--git-dir=${store}`, "cat-file", "-e", `${commit}^{tree}`]);
		if (has.failed === "") return;
		// git has no limit of its own: watch what it writes.
		const stop = new AbortController();
		const packs = join(store, "objects", "pack");
		const before = await sizeOf(packs);
		const watch = setInterval(async () => {
			if ((await sizeOf(packs)) - before > BYTES_MAX) stop.abort();
		}, 500);
		const ran = await this.#git(
			[
				`--git-dir=${store}`,
				"fetch",
				"-q",
				"--depth=1",
				"--no-tags",
				"--no-recurse-submodules",
				"--no-write-fetch-head",
				`${this.#origin}${repo}.git`,
				commit,
			],
			{ timeout: FETCH_MS, signal: stop.signal },
		).finally(() => clearInterval(watch));
		if (ran.failed === "") return;
		if (ran.failed !== "stopped") throw gitProblem(ran);
		await rm(store, { recursive: true, force: true });
		throw tooLarge();
	}

	/** The repository's files at `commit`, in a folder of their own. */
	async #tree(repo: string, commit: string): Promise<{ top: string; links: boolean }> {
		await this.#get(repo, commit);
		const store = `--git-dir=${this.#store(repo)}`;
		const listed = (await this.#ok([store, "ls-tree", "-r", "-l", "-z", commit])).split("\0").filter(Boolean);
		const bytes = listed.reduce((sum, line) => sum + (Number(/^\d+ blob \w+ +(\d+)\t/u.exec(line)?.[1]) || 0), 0);
		if (listed.length > ENTRIES_MAX || bytes > BYTES_MAX) throw tooLarge();
		const links = listed.some((line) => line.startsWith("120000"));
		const top = join(this.#cache(repo), commit);
		const now = new Date();
		await utimes(this.#cache(repo), now, now);
		if (!this.#swept) {
			this.#swept = true;
			void this.#sweep();
		}
		if (await exists(top)) return { top: await realpath(top), links };
		const draft = join(this.#cache(repo), `.${randomUUID()}`);
		await mkdir(draft, { recursive: true });
		const env = { GIT_INDEX_FILE: `${draft}.index` };
		try {
			await this.#ok([store, "read-tree", commit], { env });
			await this.#ok([store, `--work-tree=${draft}`, "checkout-index", "-a", "-f", "-q"], {
				env,
				timeout: FETCH_MS,
			});
			if (links) await dropLinksOut(draft);
			if (await hidesGit(draft))
				throw new Problem("This project holds a hidden git repository, which isn't safe to work in.");
			await rename(draft, top);
		} finally {
			await rm(draft, { recursive: true, force: true });
			await rm(`${draft}.index`, { force: true });
		}
		return { top: await realpath(top), links };
	}
}

const tooLarge = () => new Problem("This project is too large to fetch here (more than 256 MB).");

async function sizeOf(folder: string): Promise<number> {
	const names = await readdir(folder).catch(() => []);
	const sizes = names.map((name) =>
		stat(join(folder, name))
			.then(({ size }) => size)
			.catch(() => 0),
	);
	return (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0);
}

/** Removes every link that leads out of `folder` or nowhere. */
async function dropLinksOut(folder: string): Promise<void> {
	const real = await realpath(folder);
	const out: string[] = [];
	for (const link of await linksBelow(folder)) {
		const to = await realpath(link).catch(() => undefined);
		if (to === undefined || !within(real, to) || isAbsolute(await readlink(link))) out.push(link);
	}
	for (const link of out) await rm(link, { force: true });
}

/** The folder with the plugin.json: `path`, or the only one below or right above it. */
async function pluginFolder(top: string, path: string): Promise<string> {
	const folder = await realpath(join(top, path)).catch(() => undefined);
	if (folder === undefined || !within(top, folder))
		throw new Problem("The plugin's folder is no longer in its project.");
	if (await exists(join(folder, "plugin.json"))) return folder.slice(top.length + 1);
	if (basename(path) === "src" && (await exists(join(dirname(folder), "plugin.json"))))
		return path.replace(/\/?src$/u, "");
	const below = (await filesBelow(folder)).filter((file) => basename(file) === "plugin.json");
	if (below.length !== 1 || below[0] === undefined)
		throw new Problem("There is no Pi plugin at this address any more.");
	return dirname(below[0]).slice(top.length + 1);
}

type Copy = { top: string; folder: string; path: string; to: string };

/** Copies the plugin's folder to `to`, or its entire repository when it needs more; answers whether it did. */
export async function copyPlugin({ top, folder, path, to }: Copy): Promise<boolean> {
	const whole = await reachesOut(top, folder);
	if (whole && path !== "" && !(await facetsAtTop(folder)))
		// Pi finds a plugin in a larger project only by files at its folder's top.
		throw new Problem("This plugin only works inside its own project, so it can't be taken out of it.");
	await cp(whole ? top : folder, to, {
		recursive: true,
		verbatimSymlinks: true,
		filter: (file) => !/^(?:node_modules|\.git)$/iu.test(basename(file)),
	});
	if (whole) return true;
	// The licence often lies further up; it must stay with the copy.
	for (let at = folder; at !== top; ) {
		at = dirname(at);
		for (const entry of await readdir(at, { withFileTypes: true })) {
			if (!entry.isFile() || !NOTICES.test(entry.name) || (await exists(join(to, entry.name)))) continue;
			await cp(join(at, entry.name), join(to, entry.name));
		}
	}
	return false;
}

const facetsAtTop = async (folder: string): Promise<boolean> =>
	(await readdir(folder)).some((name) => /^(?:server|worker|web)\.(?:tsx?|m?js)$/u.test(name));

/** Has Pi find only the plugin at `path` ("": at the top) in the repository in `top`, not the others beside it. */
export async function narrow(top: string, path: string): Promise<void> {
	const file = join(top, "package.json");
	const now = await jsonOf(file);
	const chord = isObject(now?.chord) ? now.chord : {};
	if (path === "" && chord.plugins === undefined) return;
	const plugins = path === "" ? undefined : [path];
	await writeJson(file, { ...(now ?? { private: true, type: "module" }), chord: { ...chord, plugins } });
}

function checkCommit(commit: string): void {
	if (!/^[\da-f]{40}$/u.test(commit)) throw new Problem("This remix doesn't say its version.");
}

/** npm's program beside the Node Pi runs on: an app's PATH often has none. */
function npm(): [string, string[]] {
	const bin = dirname(process.execPath);
	for (const lib of ["../lib", ".", "../libexec/lib"]) {
		const program = join(bin, lib, "node_modules", "npm", "bin", "npm-cli.js");
		if (existsSync(program)) return [process.execPath, [program]];
	}
	return ["npm", []];
}

/** Installs the packages the plugin runs with, if it has any; none of their scripts run. */
async function installPackages(top: string, folder: string): Promise<void> {
	const dropped = await tame(top);
	let needs: string | undefined;
	for (let at = folder; within(top, at); at = dirname(at)) {
		const read = await jsonOf(join(at, "package.json"));
		if (read === undefined) continue;
		if (needs === undefined) {
			if (dropped.some(({ file, runs }) => runs && dirname(file) === at))
				throw new Problem("This plugin uses a package from outside npm, so it can't be downloaded here.");
			const lists = [read.dependencies, read.optionalDependencies].filter(isObject);
			if (!lists.some((list) => Object.keys(list).length > 0)) return;
			needs = at;
		}
		// Projects with workspaces install at their top.
		if (read.workspaces !== undefined) needs = at;
	}
	if (needs === undefined) return;
	const [program, first] = npm();
	// Packages beside the plugin come as copies: Pi takes no package from outside node_modules.
	const options = ["--ignore-scripts", "--install-links", "--omit=dev", "--omit=peer", "--no-audit", "--no-fund"];
	// A package from git gets an npm of its own, which knows none of these options, only what the environment says; it
	// would run whatever program that package calls its git. Older npms know no --allow-git.
	options.push("--allow-git=none", "--allow-remote=none");
	const env = { ...process.env, npm_config_git: "/dev/null", npm_config_ignore_scripts: "true" };
	const install = (how: string) => run(program, [...first, how, ...options], { cwd: needs, timeout: NPM_MS, env });
	const locked = await exists(join(needs, "package-lock.json"));
	let ran = await install(locked ? "ci" : "install");
	// Its lock file may be older than its package.json.
	if (locked && ran.failed === "refused") ran = await install("install");
	if (ran.failed === "refused") {
		// npm reads the author's own tools too, and some name files only the author's computer has.
		const file = join(needs, "package.json");
		await writeJson(file, { ...(await jsonOf(file)), devDependencies: undefined, overrides: undefined });
		await rm(join(needs, "package-lock.json"), { force: true });
		ran = await install("install");
	}
	if (ran.failed === "missing")
		throw new Problem("This plugin needs packages from npm, and npm isn't installed on the computer Pi runs on.");
	if (ran.failed !== "")
		throw new Problem("npm couldn't install the packages this plugin needs. Try again in a minute.");
}
