// Reads a plugin's files, never running them: what its code can touch. Grown out of inspect.ts in Remix (gvkhosla/pi-roam-remix, MIT, by Geet Khosla):
// the same signs and the same care with roundabout ways. New here: it reads from memory, starts at the files Pi Roam itself loads and follows what they
// import, tells code from comments and texts, and knows what Pi Roam's page may do. Finding nothing is no promise.
import { posix } from "node:path";

/** Raise it when the signs change: what was read before is then read again, a part with every update. */
export const VERSION = 1;
const CODE = /\.(?:[cm]?[jt]sx?)$/iu;
/** Files that do nothing by themselves. */
const PLAIN = /\.(?:json|css|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp3|wav|ogg|m4a|mp4|webm|md|mdx|txt|html|csv|ya?ml|toml|wasm|d\.ts)$/iu;
const TEST = /(?:^|\/)(?:tests?|__tests__|e2e|fixtures|docs?|examples?|scripts?|dist-test)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$|(?:^|\/)\./u;
const FACET = /^(server|worker|web)\.(?:[cm]?[jt]sx?)$/u;
/** What one plugin may make the reader read. */
const BYTES = 20e6, FILES = 4000;
/** What the archive's reader keeps for this one. */
export const wanted = (path) => (CODE.test(path) || /(?:^|\/)(?:package|plugin)\.json$/u.test(path)) && !/(?:^|\/)(?:node_modules|\.git)\//u.test(path);

const json = (s) => { try { const v = JSON.parse((s ?? "").replace(/^\uFEFF/u, "")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
/** A stranger's words on one line, without signs that can't be seen. */
export const oneLine = (s, max = 80) => String(s).replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, max);

/** The same text at the same places, twice: `code` without comments, `bare` also without what stands in quotes. Blanks take their place. */
export function strip(text) {
	const code = [], bare = []; let at = 0, last = ""; const stack = []; // stack: the templates `${ … }` we are inside of, each with its open braces
	const n = text.length, blank = (s) => s.replace(/[^\n]/gu, " "), put = (s, c, b) => { code.push(c ? s : blank(s)); bare.push(b ? s : blank(s)); };
	const template = (from) => { let i = from; while (i < n && text[i] !== "`") { if (text[i] === "\\") i += 2; else if (text[i] === "$" && text[i + 1] === "{") { put(text.slice(from, i), true, false); put("${", true, true); stack.push(0); return i + 2; } else i++; } put(text.slice(from, i), true, false); put(text.slice(i, i + 1), true, true); last = "`"; return i + 1; };
	while (at < n) {
		const c = text[at], d = text[at + 1];
		if (c === "/" && d === "/" && last !== ":" ) { let e = text.indexOf("\n", at); if (e < 0) e = n; put(text.slice(at, e), false, false); at = e; continue; }
		if (c === "/" && d === "*") { let e = text.indexOf("*/", at + 2); if (e < 0) return { code: text, bare: text }; put(text.slice(at, e + 2), false, false); at = e + 2; continue; }
		if (c === '"' || c === "'") { let i = at + 1; while (i < n && text[i] !== c && text[i] !== "\n") i += text[i] === "\\" ? 2 : 1;
			if (text[i] === c) { put(c, true, true); put(text.slice(at + 1, i), true, false); put(c, true, true); at = i + 1; last = c; continue; } put(c, true, true); at++; last = "x"; continue; } // an apostrophe in a page's text
		if (c === "`") { put(c, true, true); at = template(at + 1); continue; }
		if (c === "/" && d !== ">" && (last === "" || "(,=:[!&|?{};+-*%~^>".includes(last) || /\b(?:return|typeof|case|in|of|do|else|void|delete)\s*$/u.test(text.slice(Math.max(0, at - 12), at)))) { let i = at + 1, set = false; while (i < n && text[i] !== "\n" && (set || text[i] !== "/")) { if (text[i] === "\\") i++; else if (text[i] === "[") set = true; else if (text[i] === "]") set = false; i++; } if (text[i] === "/") { put(text.slice(at, i + 1), true, false); at = i + 1; last = "/"; continue; } }
		if (stack.length) { if (c === "{") stack[stack.length - 1]++; else if (c === "}" && stack[stack.length - 1]-- === 0) { stack.pop(); put(c, true, true); at = template(at + 1); continue; } }
		// plain code up to the next sign that matters
		let e = at + 1; if (/[\w$\s]/u.test(c)) while (e < n && /[\w$\s]/u.test(text[e])) e++;
		const s = text.slice(at, e); code.push(s); bare.push(s); const t = s.trimEnd(); if (t) last = t[t.length - 1]; at = e;
	}
	return stack.length ? { code: text, bare: text } : { code: code.join(""), bare: bare.join("") };
}

/** What a file imports, as it is written: [name, place]. A type alone is gone once the plugin is built; a word inside a text is no import. */
export function importsOf(code, bare = code) {
	const real = code.replace(/\b(?:import|export)\s{1,9}type\s(?!\s{0,9}from\s{0,9}["'])[^;"'`]{0,1500}?\bfrom\s{0,9}["'][^"'\n]+["']/gu, (s) => " ".repeat(s.length)).replace(/\b(?:import|export)\s{0,9}\{(?:\s{0,40}type\s[^,{}"'`;]{1,200},?)+\s{0,40}\}\s{0,9}from\s{0,9}["'][^"'\n]+["']/gu, (s) => " ".repeat(s.length));
	const found = new Map(), take = (sign, at = 2) => { for (const m of real.matchAll(sign)) if (bare[m.index] === code[m.index] && !found.has(m[at])) found.set(m[at], m.index); };
	take(/(?<![\w$.#])(?:from|import)\s{0,40}(["'`])([^"'`\n]+)\1/gu); take(/(?<![\w$.#])(?:import|require)(?:\.resolve)?\s{0,9}\(\s{0,40}(["'`])([^"'`\n$]+)\1/gu);
	// A worker or another program of its own, started from a file beside it.
	take(/\bnew\s{1,9}URL\s{0,9}\(\s{0,40}(["'`])(\.{1,2}\/[^"'`\n$]+)\1\s{0,9},\s{0,40}import\.meta/gu);
	for (const name of made(bare)) take(new RegExp(`(?<![\\w$.])${name.replaceAll("$", "\\$")}(?:\\.resolve)?\\s{0,9}\\(\\s{0,40}(["'\`])([^"'\`\\n]+)\\1`, "gu"));
	return [...found];
}
const made = (bare) => [...new Set([...bare.matchAll(MADE)].map((m) => m[1]))].slice(0, 6);
const MADE = /\b(?:const|let|var)\s{1,9}([\w$]{1,40})\s{0,9}=\s{0,40}(?:\w{1,40}\.)?createRequire\s{0,9}\(/gu;

const ENDS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs", "/index.ts", "/index.tsx", "/index.js", "/index.mjs"];
/** One project's files, its own packages and its links resolved. */
export class Project {
	constructor({ files, sizes, links, commit = "" }) { this.commit = commit; this.files = files; this.sizes = sizes; this.links = links; this.cache = new Map(); this.own = new Map(); this.json = new Map();
		for (const [p, t] of files) if (p === "package.json" || p.endsWith("/package.json")) { const v = json(t); this.json.set(posix.dirname(p), v); if (typeof v.name === "string" && !this.own.has(v.name)) this.own.set(v.name, [posix.dirname(p), v]); } }
	/** Where a path leads once links are followed; undefined outside the project or for nothing. */
	real(path) { for (let n = 0; n < 9; n++) { path = posix.normalize(path); if (path.startsWith("..") || path.startsWith("/")) return undefined; if (this.sizes.has(path)) return path; const parts = path.split("/"); let hit = false; for (let i = parts.length; i > 0 && !hit; i--) { const to = this.links.get(parts.slice(0, i).join("/")); if (to !== undefined) { path = posix.join(...parts.slice(0, i - 1), to, ...parts.slice(i)); hit = !to.startsWith("/"); if (!hit) return undefined; } } if (!hit) return undefined; } return undefined; }
	find(path) { const bare = path.replace(/\.[cm]?jsx?$/u, ""); for (const p of [...ENDS.map((e) => path + e), bare + ".ts", bare + ".tsx", bare + ".mts"]) { const r = this.real(p); if (r !== undefined) return r; } return undefined; }
	/** The package.json that speaks for a file. */
	pack(file) { for (let d = posix.dirname(file); ; d = posix.dirname(d)) { const v = this.json.get(d); if (v) return [d, v]; if (d === ".") return [".", {}]; } }
	/** A package of this very project, by its name: the file it means. */
	inner(name) { const key = name.startsWith("@") ? name.split("/").slice(0, 2).join("/") : name.split("/")[0], hit = this.own.get(key); if (!hit) return undefined; const [dir, v] = hit, sub = name === key ? "." : "." + name.slice(key.length); const ex = v.exports, pick = (x) => typeof x === "string" ? x : x && typeof x === "object" ? pick(x.source ?? x.import ?? x.default ?? x.node ?? Object.values(x)[0]) : undefined; const to = typeof ex === "string" && sub === "." ? ex : pick(object(ex)[sub]) ?? (sub === "." ? v.module ?? v.main ?? "index" : sub); return typeof to === "string" ? this.find(posix.join(dir, to)) ?? this.find(posix.join(dir, "src", to)) : undefined; }
	/** `#shared/x` and `@/x`: short names a project gives its own folders. */
	short(file, name) { const [dir, v] = this.pack(file); if (name[0] === "#") for (const [k, x] of Object.entries(object(v.imports))) { const to = typeof x === "string" ? x : object(x).default ?? object(x).import; if (typeof to !== "string") continue; if (k === name) return this.find(posix.join(dir, to)); const [a, z] = k.split("*"); if (z !== undefined && name.startsWith(a) && name.endsWith(z)) return this.find(posix.join(dir, to.replaceAll("*", () => name.slice(a.length, name.length - z.length)))); } return undefined; }
	read(file) { let r = this.cache.get(file); if (r === undefined) { const t = this.files.get(file); r = t === undefined ? null : { text: t, ...strip(t) }; if (r) { r.imports = importsOf(r.code, r.bare); r.file = file; } this.cache.set(file, r); } return r; }
}

const PI = "@earendil-works/pi-roam/v1";
const EXEC = /^(?:(?:node:)?child_process|node-pty|@lydell\/node-pty|execa|zx|cross-spawn|shelljs|tinyexec|nano-spawn|simple-git|@anthropic-ai\/claude-agent-sdk|@openai\/codex-sdk|playwright|playwright-core|puppeteer|puppeteer-core|@homebridge\/node-pty-prebuilt-multiarch)$/u;
const FS = /^(?:(?:node:)?(?:fs|fs\/promises)|fs-extra|chokidar|graceful-fs|@parcel\/watcher)$/u;
const SOCKET = /\b(?:createConnection|createServer|createSocket|connect|lookup|resolve4|resolve6|resolveTxt|Resolver)\s{0,9}\(|\bnew\s{1,9}Socket\b/u;
const NET = /^(?:(?:node:)?(?:https?|http2)|undici|ws|axios|got|node-fetch|ky|ofetch|eventsource|imapflow|nodemailer|web-push|openai|@anthropic-ai\/.*|@modelcontextprotocol\/.*|@google\/genai|googleapis|octokit|@octokit\/.*|@slack\/.*|discord\.js|telegraf|grammy|openid-client|isomorphic-git|@aws-sdk\/.*|@opentelemetry\/exporter-.*|playwright|playwright-core|puppeteer|puppeteer-core|@sentry\/.*|posthog-node|mqtt|ssh2|pg|mysql2|ioredis|redis)$/u;
const ENVFILES = /\.(?:readTextFile|readTextLines|openTextLineReader|readBinaryFile|openBinaryReader|listDir|openDirReader)\s{0,9}\(/u, ENVCHANGE = /\.(?:appendFile|truncateFile|renameFile|createDir|createTempDir|createTempFile)\s{0,9}\(|\b(?:env|fs|files)\??\.(?:writeFile|remove)\s{0,9}\(/u;
const FSCHANGE = /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|unlink|unlinkSync|rm|rmSync|rmdir|rename|renameSync|copyFile|copyFileSync|cp|cpSync|mkdir|mkdirSync|symlink|symlinkSync|chmod|chmodSync|truncate)\s{0,9}\(/u;
/** Keys and sign-ins other programs keep on a computer. A list of several such places is a guard that keeps agents away from them. */
const ACCOUNTS = /(?<!\bauthorize\s{0,9}:[^\n]{0,120})\.authorize\s{0,9}(?:(?:\?\.)?\s{0,9}\(\s{0,40}(?:\)|\{\s{0,9}(?:\}|model\b))|;)/u;
const LYING = /\bfind-generic-password\b|\bsecret-tool\b|\bgh auth token\b|["'`]auth["'`]\s{0,9},\s{0,9}["'`]token["'`]|\.codex["'`\/,\s]{1,6}auth|\.claude["'`\/,\s]{1,6}\.credentials|["'`\/]auth\.json\b|(?:join|resolve)\s{0,9}\([^)\n]{0,80}["'`]\.(?:ssh|aws|netrc|config\/gh)\b|\bkeytar\b|["'`\/][A-Z][A-Z_\d]{0,40}_(?:TOKEN|API_KEY|SECRET)["'`](?=\s{0,9};)(?<=["'`][~.\/][^"'`\n]{0,160})/gu;
const guards = (code, at) => new Set(code.slice(Math.max(0, at - 260), at + 260).match(/\.(?:ssh|aws|netrc|gnupg|npmrc|pypirc|kube|docker|authinfo|env)\b|id_(?:rsa|ed25519)/gu)).size > 1;
const SECRET = /KEY|TOKEN|SECRET|PASS(?:WORD|WD)?$|CREDENTIAL|_PAT$|_AUTH$/u;
/** Ways to load or name something that reading alone can't follow. */
const UNCLEAR_CODE = [/\b(?:from|import|require\s{0,9}\(|import\s{0,9}\()\s{0,40}(?:"[^"\n]*\\[^"\n]*"|'[^'\n]*\\[^'\n]*')/u, /\b(?:import|require)\s{0,9}\(\s{0,40}(?:`[^`]*\$\{|(["'`])[^"'`\n]*\1\s{0,40}[^\s,);])/u, /\b(?:getBuiltinModule|dlopen)\b|\bprocess\.binding\b/u];
const UNCLEAR_BARE = [/(?<![\w$.#])(?:import|require)\s{0,9}\(\s{0,40}(?:[A-Za-z_$([]|new\b)/u, /(?<![\w$.#]|\basync\s)(?:Function|eval)\s{0,9}(?:\((?!\s{0,9}\w*\s{0,9}[,:)][^;]{0,200}\{\s*\n)|\?\.)/u];
const INDEXED = /(?<![\w$.#])(?:(?:globalThis|process)\s{0,9}(?:\?\.)?\[|window\s{0,9}(?:\?\.)?\[(?=[^\]\n]{0,200}(?:["'`]\s{0,9}\+|\]\s{0,9}\()))(?!\s{0,40}(?:Symbol\b|(["'])[\w.:/-]+\1\s{0,9}\]|[A-Z][A-Z_\d]+\s{0,9}\]))/u;

/** Whether all it opens with Node are the files it came with, beside its own code. */
function ownFiles(bare) {
	if (FSCHANGE.test(bare) || /\b(?:watch|opendir|readdir|open|glob)\w{0,9}\s{0,9}\(/u.test(bare)) return false; const calls = [...bare.matchAll(/\b(?:readFile|readFileSync|stat|statSync|lstat|existsSync|access|accessSync|createReadStream|realpath|realpathSync)\s{0,9}\(\s{0,40}([^;]{0,160})/gu)];
	return calls.length > 0 && calls.every(([, a]) => /import\.meta|\bpluginFile\s{0,9}\(/u.test(a) || (/^[\w$]+\s{0,9}\)?/u.test(a) && new RegExp(`\\b${/^[\w$]+/u.exec(a)?.[0].replaceAll("$", "\\$")}\\s{0,9}=[^;\\n]{0,160}(?:import\\.meta|pluginFile\\()`, "u").test(bare)));
}

/** Hosts that name a file's format or stand in examples; nobody asks them for anything. */
const NOHOST = /^(?:www\.w3\.org|schemas?\..*|json-schema\.org|purl\.(?:org|oclc\.org)|www\.sitemaps\.org|(?:.*\.)?example\.(?:com|org|net)|.*\.(?:invalid|example|test)|pi\.dev|x|host|your-.*)$/u;
const LOCAL = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|.*\.localhost|host\.docker\.internal)$/u;
/** Hosts named in the code, those it asks first: an address in a link or a text is no request. */
function hostsIn(code) {
	const out = [];
	for (const m of code.matchAll(/\b(?:https?|wss?):\/\/([a-z\d][a-z\d.-]{0,200}[a-z\d])(?=[/:"'`?#\s$<>)\]},;]|$)/giu)) {
		const host = m[1].toLowerCase(); if (!(host.includes(".") || host === "localhost") || NOHOST.test(host) || (/^[\d.]+$/u.test(host) && !LOCAL.test(host)) || !/(?:\.[a-z][a-z\d-]+|localhost|\.1|\.0)$/u.test(host)) continue;
		const before = code.slice(Math.max(0, m.index - 90), m.index), line = before.slice(before.lastIndexOf("\n") + 1);
		const link = /(?:href|homepage|docs?|help|link|website|placeholder|title|label|text|description|hint|console|instructions|referer|origin)\w{0,12}["']?\s{0,9}[=:]\s{0,9}\{?\s{0,9}["'`]?[^"'`]{0,40}$/iu.test(line) || /\b(?:window\.)?open\s{0,9}\(\s{0,9}["'`]$/u.test(line);
		const asks = /(?:fetch|request|get|post|WebSocket|EventSource|URL)\w{0,12}\s{0,9}\(\s{0,40}["'`]$|(?:url|uri|base|api|endpoint|host|server|origin)\w{0,12}["']?\s{0,9}(?::\s{0,9}\w{1,20}\s{0,9})?(?:[=:(]|\?\?|\|\|)\s{0,40}["'`]$/iu.test(before) || /^(?:api|gateway|graphql|oauth2?|auth|wss?|stream|mcp|rpc)[.-]/u.test(host);
		const name = (host === "github.com" && !/^\/[^"'`\s]{0,200}(?:\/(?:releases|raw|archive|login|tarball|info)\b|\$\{)/u.test(code.slice(m.index + m[0].length, m.index + m[0].length + 220)) && !/fetch\w{0,9}\s{0,9}\(\s{0,40}["'`]$/u.test(before)) || /user-agent|\(compatible;|subject/iu.test(line);
		out.push([host, asks && !link && !name ? 2 : link || name ? 0 : 1]);
	}
	return out;
}

/** Shown by name when it runs them; any other is a stranger's word and stays out. */
const KNOWN = new Set("git gh glab jj hg sh bash zsh fish pwsh powershell powershell.exe cmd cmd.exe node npm npx pnpm bun bunx deno yarn python python3 uv uvx pip ruby cargo go swift swiftc xcrun xcodebuild make docker podman kubectl ssh scp ssh-keygen ssh-keyscan rsync curl wget tar zip unzip open xdg-open osascript security codesign launchctl systemctl systemd-run ps kill taskkill lsof tmux tailscale cloudflared claude codex gemini opencode amp pi aider ollama ffmpeg ffprobe yt-dlp say afplay aplay whisper pdftotext pandoc soffice sqlite3 psql redis-cli rg grep find fzf jq sed cat cp mv rm mkdir chmod agent-browser adb op bw pass brew apt notify-send caffeinate nvidia-smi screencapture pbcopy pbpaste openssl terraform aws gcloud az vercel railway fly".split(" "));
const COMMAND = /\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|execFileAsync|execa|run|runCommand|runProgram|openProcess|fork)\s{0,9}\(\s{0,40}(?:\[\s{0,40})?(["'`])([a-z][\w.+-]{0,30})(?=[\s"'`])/gu;
const line = (text, index) => { let n = 1; for (let i = text.indexOf("\n"); i >= 0 && i < index; i = text.indexOf("\n", i + 1)) n++; return n; };

/** Whether a find lies in code, not inside a text. */
const bareAt = (src, m) => { const i = m.index + m[0].indexOf(":"); return src.bare[i] === src.code[i]; };
/** What the plugin in `folder` ("" at the top) can touch. */
export function reach(project, folder) {
	const at = folder ? folder.replace(/\/+$/u, "") + "/" : "", names = [...project.sizes.keys(), ...project.links.keys()].filter((p) => p.startsWith(at));
	if (!names.length) return undefined;
	const facets = (dir) => names.filter((p) => FACET.test(p.slice(at.length + dir.length)) && p.startsWith(at + dir)).map((p) => [p, FACET.exec(p.slice(at.length + dir.length))[1]]);
	let starts = facets(""); if (!starts.length) starts = facets("src/");
	// Of another shape than Pi Roam's own: everything in its folder counts.
	const loose = !starts.length; if (loose) starts = names.filter((p) => CODE.test(p) && !TEST.test(p.slice(at.length))).map((p) => [p, "server"]);
	if (!starts.length) return undefined;
	const seen = new Map(), waiting = starts.map(([p, side]) => [project.real(p) ?? p, side]), packages = new Set(), lost = [], absent = []; let bytes = 0;
	const plain = at + "plugin.ts"; if (project.sizes.has(plain)) waiting.push([plain, "web"]);
	while (waiting.length) {
		const [file, side] = waiting.shift(), had = seen.get(file); if (had?.has(side)) continue; if (had) had.add(side); else seen.set(file, new Set([side]));
		const src = seen.size <= FILES && bytes < BYTES ? project.read(file) : null; if (!src) { if (!had) lost.push(file); continue; } if (!had) bytes += src.text.length;
		for (const [raw] of src.imports) {
			const name = raw.replace(/[?#].*$/u, "") || raw; if (/^(?:node:|data:|@earendil-works\/|react(?:-dom)?(?:\/|$)|elanor)/u.test(name)) { if (!/^react/u.test(name) || !/^npm:|[/:]/u.test(wants(project, file, name))) continue; }
			const next = raw[0] === "." ? project.find(posix.join(posix.dirname(file), name)) : raw[0] === "#" ? project.short(file, raw) : project.inner(name);
			if (next !== undefined) { if (CODE.test(next) && !next.endsWith(".d.ts")) waiting.push([next, side]); else if (!PLAIN.test(next)) lost.push(next); }
			else if (raw[0] === "." && !PLAIN.test(name) && !/\.(?:css|svg|png)$/u.test(name)) absent.push(`${file}`);
			else if (raw[0] !== "." && raw[0] !== "#") { const p = listed(project, file, name); if (p) packages.add(p); }
		}
	}
	const found = new Map(), hosts = new Map(), programs = new Map(), keys = new Set(), more = new Set();
	const strongest = new Map(), add = (what, src, index, rank = 1) => { if (rank > (strongest.get(what) ?? 0)) { strongest.set(what, rank); found.set(what, src ? `${src.file}:${line(src.text, index)}` : ""); } };
	const load = (what, src, names, rank) => { const hit = src.imports.find(([n]) => names.test(n)); if (hit) add(what, src, hit[1], rank); return !!hit; };
	const look = (what, src, which, sign, rank) => { const m = sign.exec(src[which]); if (m) add(what, src, m.index + Math.max(0, m[0].search(/\S/u)), rank); return !!m; };
	const all = [...seen].map(([f, sides]) => [project.read(f), sides]).filter(([s]) => s);
	// Pi Roam's page lets no plugin reach another address unless the plugin's server part asks for it there (`csp`).
	const models = all.some(([s]) => /pi-roam\/v1\/(?:\w+\/)?providers["']/u.test(s.code));
	let open = false;
	for (const [src] of all) { if (!/\bcsp\b|\bCSP\b/u.test(src.bare)) continue; const m = /(?:connect|img|frame|media|script|font|worker)-src["']?\]?\s{0,9}:\s{0,40}\[[^\]]{0,600}?(?:https?:|wss?:|\$\{|\*|(?<=[[,]\s{0,40})\.{0,3}[a-z]\w*)/u.exec(src.code); if (m && bareAt(src, m)) { open = true; add("network", src, m.index, 3); for (const [h, k] of hostsIn(src.code.slice(m.index, m.index + 900))) if (k) hosts.set(h, 2); } }
	for (const [src, sides] of all) {
		const inside = sides.has("server") || sides.has("worker"), { code, bare } = src;
		if (inside) {
			if (load("commands", src, EXEC)) for (const m of code.matchAll(COMMAND)) KNOWN.has(m[2]) && programs.set(m[2], (programs.get(m[2]) ?? 0) + 1);
			if (look("commands", src, "bare", /\benv\b[!?]?\.exec\s{0,9}\(|\.exec\s{0,9}\(\s{0,40}\[|\b(?:runProgram|openProcess|openTerminal|keptTerminals|sshConnection)\s{0,9}[(.]|\b(?:const|let)\s{1,9}\w{1,40}\s{0,9}=\s{0,9}runProgram\b|\bterminals[!?]?\.open\s{0,9}\(|\bBun\.(?:spawn|\$)|\bregistry\s{0,9}\(\s{0,9}(?:MachineProcesses|MachineEnvs)\b|\bMachineProcesses\b(?=[^;]{0,80}\bstart\b)|\bnew\s{1,9}(?:StdioTransport|LocalExecutionEnv|NodeExecutionEnv|DaemonCommandsExecutionEnv|RemoteExecutionEnv)\b|\bcreateCodingTools\s{0,9}\(/u, 2)) for (const m of code.matchAll(/\.exec\s{0,9}\(\s{0,40}\[?\s{0,40}(["'`])([a-z][\w.+-]{0,30})(?=[\s"'`])/gu)) KNOWN.has(m[2]) && programs.set(m[2], (programs.get(m[2]) ?? 0) + 1);
			look("files", src, "bare", /\(\s{0,40}(?:Files|FolderListing|FileShown)\s{0,9}[,)]/u);
			const node = src.imports.some(([n]) => FS.test(n)) && !ownFiles(bare) && load("files", src, FS), pi = look("files", src, "bare", ENVFILES); if (node && FSCHANGE.test(bare)) { more.add("changes"); look("files", src, "bare", FSCHANGE, 2); } if (look("files", src, "bare", ENVCHANGE, pi || node ? 2 : 1)) more.add("changes");
			if (look("files", src, "bare", /\bBun\.(?:file|write)\b|\bnew\s{1,9}(?:DatabaseSync|LocalExecutionEnv|NodeExecutionEnv)\b|\bopenNodeSqliteDatabase\b|\bcreateCodingTools\s{0,9}\(/u)) ;
			if (src.imports.some(([n]) => /^(?:node:)?(?:net|dgram|dns|dns\/promises|tls)$/u.test(n)) && SOCKET.test(bare)) { const m = SOCKET.exec(bare); add("socket", src, m.index); } load("network", src, NET); look("network", src, "bare", /(?<![\w$.]|\basync\s)fetch\s{0,9}(?:\((?!\s{0,40}\w{1,40}\??\s{0,9}:)|\?\.|\.(?:call|apply|bind)\b)|(?:[=({,?:]|\breturn|\?\?)\s{0,40}(?:globalThis\.)?fetch\s{0,40}[;,)}\]\n]/u, 2); look("network", src, "bare", /\b(?:globalThis|window)\??\.fetch\b|\bnew\s{1,9}(?:WebSocket|EventSource|StreamableHttpTransport|McpClient)\b|\b(?:MachineFetches|machineFetch|plainFetch|connectionFetch)\b|\bhost[!?]?\.fetch\s{0,9}\(/u, 2);
			for (const m of code.matchAll(LYING)) if (!guards(code, m.index)) { add("secrets", src, m.index, 3); more.add("found"); break; }
			for (const m of code.matchAll(/\bprocess\.env(?:\.|\??\.?\[["'])([A-Za-z_]\w{0,60})/gu)) if (bare[m.index] === "p" && SECRET.test(m[1])) { keys.add(m[1]); more.add("found"); add("secrets", src, m.index, 2); }
			// Several taken out at once: `const { MY_KEY } = process.env`.
			for (const m of bare.matchAll(/\{([^{}]{1,400})\}\s{0,9}=\s{0,9}process\.env\b(?!\s{0,9}(?:\.|\?\.|\[))/gu)) for (const [, name] of m[1].matchAll(/(?:^|,)\s{0,40}([A-Za-z_]\w{0,60})/gu)) if (SECRET.test(name)) { keys.add(name); more.add("found"); add("secrets", src, m.index, 2); }
			if (models && look("secrets", src, "bare", ACCOUNTS, 2)) more.add("accounts");
			if (look("secrets", src, "bare", /\bwithSecret\s{0,9}\(|\bget\s{0,9}\(\s{0,9}Secrets\b|\.get\s{0,9}\(\s{0,9}Secrets\b|\breference\s{0,9}\(\s{0,9}Secrets\b|(?<!\{[^}]{0,200})\bSecrets\s{0,9}[,)]/u)) more.add("kept");
		} else {
			// The page's side: its own Pi answers a plain path, another address only where the plugin asked for it.
			look("network", src, "code", /\bfetch\s{0,9}\(\s{0,40}["'`](?:https?:)?\/\/|\bnew\s{1,9}(?:WebSocket|EventSource)\s{0,9}\(\s{0,40}["'`](?:wss?|https?):|<(?:img|iframe|script|audio|video|source)\b[^>]{0,400}\bsrc=\{?["'`]https?:/u);
			if (open) look("network", src, "bare", /(?<![\w$.])fetch\s{0,9}\(|\bnew\s{1,9}(?:WebSocket|EventSource|RTCPeerConnection)\b|<iframe\b/u);
			if (/@earendil-works\/pi-roam\/v1\/(?:files|web\/files)["']/u.test(code) && look("files", src, "bare", /\bFiles\b(?=[^;\n]{0,80}\b(?:folder|read|download|upload|search|attach|page|makeFolder)\b)|\.(?:useHeld|get|hold)\s{0,9}\(\s{0,9}Files\b|\buseHeld\s{0,9}\(\s{0,9}Files\b|\bFolderListing\b|\bFileShown\b/u)) ;
		}
		if (look("agents", src, "bare", /\b(?:defineTool|thingTools|switchedTools|serveToolSwitches)\s{0,9}[(<]/u)) more.add("tools");
		if (look("agents", src, "bare", /\(\s{0,40}(?:AgentConversation|SearchHistory|SessionSearch)\s{0,9}[,)]/u, 2)) { more.add("reads"); if (/\.submit\s{0,9}\(/u.test(bare)) more.add("writes"); }
		if (look("agents", src, "bare", /\(\s{0,40}SessionControl\s{0,9}[,)]/u, 3)) { if (/\.(?:send|stop)\s{0,9}\(/u.test(bare)) more.add("writes"); if (/\.answer\s{0,9}\(/u.test(bare)) more.add("reads"); }
		if (look("agents", src, "bare", /\(\s{0,40}(?:HarnessPlugins|HarnessSettings|SessionSettings|SessionHarness|GenerationTask|ToolTask)\s{0,9}[,)]|\bthingHarness\s{0,9}[(<]|[(,]\s{0,40}(?:InstructionsKind|SkillsKind|TemplatesKind|AgentsFilesKind)\s{0,9}[,)]/u)) more.add("steers");
		if (/\b(?:webkit)?SpeechRecognition\b|\bgetUserMedia\s{0,9}\(|\bMediaRecorder\b/u.test(bare) && look("microphone", src, "bare", /\bgetUserMedia\b|\bSpeechRecognition\b|\bwebkitSpeechRecognition\b|\bMediaRecorder\b/u)) more.add(/SpeechRecognition|audio/u.test(bare) ? "microphone" : "camera");
		if (/\bgetDisplayMedia\b/u.test(bare)) more.add("screen");
		for (const s of UNCLEAR_CODE) { const m = s.exec(code); if (m && bare[m.index] === code[m.index]) add("unclear", src, m.index); } load("unclear", src, /^(?:node:)?vm$/u);
		for (const name of made(bare)) look("unclear", src, "code", new RegExp(`(?<![\\w$.])${name.replaceAll("$", "\\$")}\\s{0,9}\\(\\s{0,40}[^\\s"'\`)]`, "u"));
		 for (const s of UNCLEAR_BARE) look("unclear", src, "bare", s); { const m = INDEXED.exec(code); if (m && bare[m.index] === code[m.index]) add("unclear", src, m.index); }
		for (const [h, k] of hostsIn(code)) hosts.set(h, Math.max(hosts.get(h) ?? -1, inside || open ? k : Math.min(k, k === 2 ? 1 : 0)));
	}
	if (absent.length) { more.add("absent"); if (!found.has("unclear")) found.set("unclear", absent[0]); }
	if (found.has("socket")) { if (!found.has("network")) { found.set("network", found.get("socket")); more.add("socket"); } found.delete("socket"); }
	const ear = found.get("microphone"); found.delete("microphone");
	if (lost.length) { more.add("lost"); if (!found.has("unclear")) found.set("unclear", lost[0]); }
	if (packages.size) found.set("packages", "");
	if (starts.some(([, s]) => s === "web")) found.set("page", "");
	const asked = [...hosts].filter(([, k]) => k === 2).map(([h]) => h), local = [...hosts.keys()].some((h) => LOCAL.test(h)), far = asked.filter((h) => !LOCAL.test(h));
	const order = ["commands", "files", "network", "secrets", "agents", "page", "packages", "unclear"];
	const o = { reach: order.filter((w) => found.has(w)), at: Object.fromEntries([...found].filter(([, v]) => v).map(([k, v]) => [k, oneLine(v, 300)])) };
	if (ear) o.at[more.has("microphone") ? "microphone" : "camera"] = oneLine(ear, 300);
	if (found.has("network")) { if (far.length) o.hosts = [...new Set(far)].slice(0, 12).map((h) => oneLine(h, 80)); if (far.length > 12) o.hostsMore = far.length - 12; if (local) o.local = 1; }
	if (found.has("commands") && programs.size) o.runs = [...programs].sort((a, b) => b[1] - a[1]).map(([p]) => p).slice(0, 8);
	if (packages.size) o.uses = [...packages].sort().slice(0, 8).map((p) => oneLine(p, 60)); if (keys.size) o.keys = [...keys].slice(0, 6);
	if (more.size) o.more = [...more].sort(); if (starts.every(([, s]) => s === "web")) o.only = "page"; if (loose) o.loose = 1; o.files = seen.size;
	return o;
}
/** The package a name belongs to, when a package.json above the file lists it: then it is built into the plugin. */
function listed(project, file, name) { const key = name.startsWith("@") ? name.split("/").slice(0, 2).join("/") : name.split("/")[0]; for (let d = posix.dirname(file); ; d = posix.dirname(d)) { const v = project.json.get(d); if (v && (object(v.dependencies)[key] !== undefined || object(v.optionalDependencies)[key] !== undefined)) return key; if (d === ".") return undefined; } }
/** The version a package.json above the file asks for. */
function wants(project, file, name) { const key = name.split("/")[0]; for (let d = posix.dirname(file); ; d = posix.dirname(d)) { const v = project.json.get(d), w = object(v?.dependencies)[key] ?? object(v?.optionalDependencies)[key]; if (w !== undefined) return String(w); if (d === ".") return ""; } }
