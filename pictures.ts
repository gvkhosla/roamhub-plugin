// Pictures of plugins: the ones their makers show, in their README or as the list names them.

const NOT_ONE = /badge|shield|logo|icon|favicon|avatar|star-history|sponsor/iu;
const SHOWN =
	/!\[([^\]]{0,300})\]\(\s{0,9}<?([^\s)>]{1,999})>?(?:\s[^)]{0,300})?\)|!\[([^\]]{0,300})\]\[([^\]]{0,300})\]|<img\b[^<>]{0,999}?\bsrc\s{0,9}=\s{0,9}["']([^"'<>]{1,999})["'][^<>]{0,999}>/giu;

/** The address to fetch a picture from: a file of a GitHub repository, nothing else. */
export function pictureAt(url: URL | null): string | undefined {
	if (url === null) return undefined;
	// GitHub's own page of a file, instead of the file.
	const page = url.hostname === "github.com" && /^\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/u.exec(url.pathname);
	const address = page ? URL.parse(`https://raw.githubusercontent.com/${page[1]}/${page[2]}`) : new URL(url);
	if (address?.protocol !== "https:" || address.host !== "raw.githubusercontent.com" || address.username !== "")
		return undefined;
	address.search = "";
	address.hash = "";
	return /\.(?:png|jpe?g|gif|webp)$/iu.test(address.pathname) ? address.href : undefined;
}

/** The addresses of a README's pictures in their order, only those kept in a GitHub repository; badges and logos left out. */
export function picturesIn(readme: string, from: { beside: string; top: string }): string[] {
	// What stands in code is an example, not a picture.
	const shown = readme
		.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1/gmu, "")
		.replace(/(`{1,3})[^`\n]{1,999}\1/gu, "");
	const named = new Map(
		[...shown.matchAll(/^ {0,3}\[([^\]\n]{1,300})\]:\s{0,9}<?([^\s>]{1,999})>?/gmu)].map((found) => [
			(found[1] ?? "").toLowerCase(),
			found[2] ?? "",
		]),
	);
	const found: string[] = [];
	for (const [whole, alt, plain, altNamed, name, tag] of shown.matchAll(SHOWN)) {
		const written = plain ?? tag ?? named.get((name || altNamed || "").toLowerCase());
		if (written === undefined) continue;
		const url =
			written.startsWith("/") && !written.startsWith("//")
				? URL.parse(`.${written}`, from.top)
				: URL.parse(written, from.beside);
		const address = pictureAt(url);
		if (address === undefined) continue;
		const file = new URL(address).pathname.split("/").at(-1) ?? "";
		if (NOT_ONE.test(file) || NOT_ONE.test(alt ?? altNamed ?? /\balt\s*=\s*["']([^"']*)/iu.exec(whole)?.[1] ?? ""))
			continue;
		found.push(address);
	}
	return [...new Set(found)];
}

/** What kind of picture these bytes are by how they begin, whatever their name says; nothing for anything else. */
export function typeOf(bytes: Buffer): string | undefined {
	if (bytes.length < 100) return undefined;
	if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
	if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
	const head = bytes.toString("latin1", 0, 12);
	if (/^GIF8[79]a/u.test(head)) return "image/gif";
	if (/^RIFF[\s\S]{4}WEBP$/u.test(head)) return "image/webp";
	return undefined;
}
