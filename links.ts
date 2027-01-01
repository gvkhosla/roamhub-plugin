// Reads links: the GitHub, npm or X link in a text, what a post says and links to, and where a short link leads.
// Everything read here is someone else's text: it is only ever searched and shown.

import { lookup as dnsLookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Problem } from "./engine.ts";

export type Fetch = typeof fetch;
/** Where a link leads on to, or nothing when it leads nowhere else. */
export type Leads = (url: URL) => Promise<string | undefined>;

export type Link =
	/** `path`: the folder or file meant; with `branch`, the branch's name is still in front of it. */
	| { kind: "github"; repo: string; path: string[]; branch: boolean }
	| { kind: "npm"; name: string }
	| { kind: "post"; id: string; url: string }
	/** RoamHub's own pages: of a plugin, a maker, a collection. */
	| { kind: "plugin"; key: string }
	| { kind: "maker"; name: string }
	| { kind: "collection"; slug: string }
	| { kind: "other"; url: URL };

const TIMEOUT_MS = 10_000;
const HOPS_MAX = 5;

/** Reads at most `max` bytes of what an address answers; anything but a good answer in time throws. */
export async function get(
	ask: Fetch,
	url: string,
	max: number,
	options: { redirect?: RequestRedirect } = {},
): Promise<Buffer> {
	const response = await ask(url, { redirect: options.redirect ?? "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!response.ok || response.body === null) {
		await response.body?.cancel();
		throw new Error(`${url} answered ${response.status}`);
	}
	const parts: Uint8Array[] = [];
	let size = 0;
	for await (const part of response.body) {
		size += part.byteLength;
		if (size > max) throw new Error(`${url} is larger than ${max} bytes`);
		parts.push(part);
	}
	return Buffer.concat(parts);
}

const REPO = /^[\w.-]+$/u;
const decoded = (part: string): string => {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
};

function githubLink(parts: string[]): Link | undefined {
	const [owner = "", name = "", what, ...rest] = parts;
	const repo = name.replace(/\.git$/u, "");
	if (!REPO.test(owner) || !REPO.test(repo)) return undefined;
	const inside = what === "tree" || what === "blob" || what === "raw";
	return { kind: "github", repo: `${owner}/${repo}`, path: inside ? rest : [], branch: inside };
}

/** What an address is a link to. */
export function linkOf(url: URL): Link {
	const host = url.hostname.toLowerCase().replace(/^(?:www|mobile|m)\./u, "");
	const parts = url.pathname.split("/").filter(Boolean).map(decoded);
	const other: Link = { kind: "other", url };
	if (host === "github.com") return githubLink(parts) ?? other;
	if (host === "raw.githubusercontent.com") {
		const [owner = "", name = "", ...rest] = parts;
		return githubLink([owner, name, "raw", ...rest]) ?? other;
	}
	if (host === "npmjs.com" && parts[0] === "package") {
		const name = parts[1]?.startsWith("@") ? `${parts[1]}/${parts[2] ?? ""}` : parts[1];
		if (name !== undefined && isPackage(name)) return { kind: "npm", name };
	}
	if (host === "x.com" || host === "twitter.com") {
		const at = parts.indexOf("status");
		const id = at < 0 ? undefined : /^\d{1,25}/u.exec(parts[at + 1] ?? "")?.[0];
		const who = at === 1 && /^\w{1,20}$/u.test(parts[0] ?? "") ? parts[0] : "i";
		if (id !== undefined) return { kind: "post", id, url: `https://x.com/${who}/status/${id}` };
	}
	// Also where it lived first.
	const own =
		host === "roamhub.dev"
			? parts
			: host === "khosla.dev" && parts[0] === "pi-roam-plugins"
				? parts.slice(1)
				: undefined;
	if (own !== undefined) {
		const [what, ...rest] = own;
		const key = url.searchParams.get("plugin") ?? (what === "p" ? rest.join("/") : "");
		if (key !== "") return { kind: "plugin", key };
		if (what === "by" && rest[0]) return { kind: "maker", name: rest[0] };
		if (what === "collections" && rest[0]) return { kind: "collection", slug: rest[0] };
	}
	return other;
}

const isPackage = (name: string): boolean => /^(?:@[\w.-]+\/)?[\w.-]+$/u.test(name);

const ADDRESS =
	/https?:\/\/[^\s<>"')\]]+|(?<![\w.@/-])(?:www\.|mobile\.)?(?:github|x|twitter|npmjs|raw\.githubusercontent)\.com\/[^\s<>"')\]]+|(?<![\w.@/-])t\.co\/\w+/giu;

/** The links written in a text, as addresses. */
export function addressesIn(text: string): URL[] {
	return (text.match(ADDRESS) ?? []).flatMap((found) => {
		const written = found.replace(/[.,;:!?…]+$/u, "");
		const url = URL.parse(/^https?:/iu.test(written) ? written : `https://${written}`);
		return url === null ? [] : [url];
	});
}

/** The link a person gave, also as Pi's install line, git's address or a plugin's key; nothing when it is words. */
export function linkIn(text: string): Link | undefined {
	const links = addressesIn(text).map(linkOf);
	const known = links.find((link) => link.kind !== "other") ?? links[0];
	if (known !== undefined) return known;
	const git = /(?:git@github\.com:|git:(?:github\.com\/)?|github:)([\w.-]+)\/([\w.-]+)/iu.exec(text);
	if (git?.[1] && git[2]) return githubLink([git[1], git[2]]);
	const npm = /(?:^|\s)npm:((?:@[\w.-]+\/)?[\w.-]+)/iu.exec(text)?.[1];
	if (npm !== undefined) return { kind: "npm", name: npm };
	const key = text.trim().replace(/\/+$/u, "");
	const [owner, name, ...rest] = key.split("/");
	if (!/^[\w.-]+\/[\w.-]+(?:\/\S+)?$/u.test(key) || !owner || !name) return undefined;
	const link = githubLink([owner, name, ...rest]);
	return link?.kind === "github" && !link.branch ? { ...link, path: rest } : link;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** What a piece of HTML says, as plain text. */
export function textOf(html: string): string {
	return html
		.replace(/<br\s*\/?>/giu, "\n")
		.replace(/<\/p>\s*<p\b[^>]*>/giu, "\n\n")
		.replace(/<[^>]*>/gu, "")
		.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/giu, (all, ten, hex, name) => {
			if (name !== undefined) return NAMED[name] ?? all;
			const point = ten === undefined ? Number.parseInt(hex, 16) : Number(ten);
			return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
		})
		.trim();
}

export type ReadPost = { url: string; author: string; name: string; text: string; links: URL[] };

/** A post as X's own free embed service tells it: no account needed. */
export async function readPost(ask: Fetch, link: { id: string; url: string }): Promise<ReadPost> {
	let raw: unknown;
	try {
		const address = `https://publish.x.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(link.url)}`;
		raw = JSON.parse((await get(ask, address, 200_000)).toString("utf8"));
	} catch {
		throw new Problem("X doesn't show this post. It may be deleted or private, or X can't be reached right now.");
	}
	const { html, author_name, author_url } = (raw ?? {}) as Record<string, unknown>;
	if (typeof html !== "string") throw new Problem("X answered without the post's text.");
	const said = /<p\b[^>]*>([\s\S]*)<\/p>/iu.exec(html)?.[1] ?? "";
	const author = typeof author_url === "string" ? (/\/(\w{1,20})\/?$/u.exec(author_url)?.[1] ?? "") : "";
	return {
		url: `https://x.com/${author || "i"}/status/${link.id}`,
		author,
		name: typeof author_name === "string" ? author_name.slice(0, 100) : "",
		// X leaves out the line break before a link.
		text: textOf(said)
			.replace(/(\S)(https:\/\/t\.co\/|pic\.(?:x|twitter)\.com\/)/gu, "$1 $2")
			.slice(0, 5_000),
		links: addressesIn([...said.matchAll(/href="([^"]+)"/giu)].map((found) => textOf(found[1] ?? "")).join(" ")),
	};
}

/** The GitHub link behind an npm package, or nothing. */
export async function repositoryOf(ask: Fetch, name: string): Promise<Link | undefined> {
	const address = `https://registry.npmjs.org/${name.replace("/", "%2f")}/latest`;
	const { repository } = JSON.parse((await get(ask, address, 2_000_000)).toString("utf8")) as { repository?: unknown };
	const { url, directory } = (typeof repository === "string" ? { url: repository } : (repository ?? {})) as {
		url?: unknown;
		directory?: unknown;
	};
	const found =
		typeof url === "string"
			? /^(?:(?:git\+)?(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?github\.com\/|git@github\.com:|github:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#].*)?$/iu.exec(
					url,
				)
			: null;
	if (!found?.[1] || !found[2]) return undefined;
	const path = typeof directory === "string" ? directory.split("/").filter((part) => part !== "" && part !== ".") : [];
	return { kind: "github", repo: `${found[1]}/${found[2]}`, path, branch: false };
}

const CLOSED = new BlockList();
for (const [net, bits] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 3],
] as const)
	CLOSED.addSubnet(net, bits, "ipv4");
const OPEN6 = new BlockList();
OPEN6.addSubnet("2000::", 3, "ipv6");
// Of the public range: tunnels, which carry an IPv4 address of anyone's choosing, and examples.
for (const [net, bits] of [
	["2001::", 23],
	["2001:db8::", 32],
	["2002::", 16],
	["3fff::", 20],
] as const)
	CLOSED.addSubnet(net, bits, "ipv6");

/** Whether an IP address is on the open internet: not this machine, not its network. */
export function isPublic(address: string): boolean {
	const kind = isIP(address);
	if (kind === 4) return !CLOSED.check(address, "ipv4");
	return kind === 6 && OPEN6.check(address, "ipv6") && !CLOSED.check(address, "ipv6");
}

/** An address a hop may ask: https on its usual port, by a public name. */
export function mayFollow(url: URL): boolean {
	const host = url.hostname.replace(/^\[|\]$/gu, "").replace(/\.$/u, "");
	if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
	if (isIP(host) !== 0) return isPublic(host);
	return host.includes(".") && !/\.(?:local|localhost|internal|lan|home|arpa|ts\.net)$/iu.test(host);
}

// The connection goes to the very address checked here, so a name can't answer twice.
const publicLookup: LookupFunction = (host, options, done) => {
	dnsLookup(host, { family: options.family, hints: options.hints, all: true }, (error, addresses) => {
		const [first] = error === null ? addresses : [];
		if (first === undefined) return done(error ?? new Error(`${host} has no address`), "", 0);
		if (!addresses.every(({ address }) => isPublic(address))) return done(new Error(`${host} isn't public`), "", 0);
		if (options.all) done(null, addresses);
		else done(null, first.address, first.family);
	});
};

/** Asks an address only where it leads: reads the Location header and hangs up. */
export const leadsOf: Leads = (url) =>
	new Promise((resolve) => {
		const asked = request(
			url,
			{ method: "GET", lookup: publicLookup, signal: AbortSignal.timeout(5_000) },
			(answer) => {
				const { statusCode = 0, headers } = answer;
				resolve(statusCode >= 300 && statusCode < 400 ? headers.location : undefined);
				answer.destroy();
			},
		);
		asked.on("error", () => resolve(undefined));
		asked.end();
	});

/** Follows a link until it is one we know, at most five hops; nothing when it ends at a site we don't. */
export async function follow(leads: Leads, start: URL): Promise<Link | undefined> {
	let url = start;
	for (let hop = 0; ; hop++) {
		const link = linkOf(url);
		if (link.kind !== "other") return link;
		if (hop === HOPS_MAX || !mayFollow(url)) return undefined;
		const to = await leads(url).catch(() => undefined);
		const next = to === undefined ? null : URL.parse(to, url);
		if (next === null) return undefined;
		url = next;
	}
}
