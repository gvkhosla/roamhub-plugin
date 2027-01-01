// What a post about a remix says, how long X takes it to be, and X's own page to write it on.

export const POST_MAX = 280;

const LINK = /https?:\/\/\S+/gu;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
const letters = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The letters X counts once; all others count twice. */
const light = (point: number) =>
	point <= 4351 ||
	(point >= 8192 && point <= 8205) ||
	(point >= 8208 && point <= 8223) ||
	(point >= 8242 && point <= 8247);

/** A link counts 23, an emoji and most non-Latin letters 2, the rest 1. X has the last word. */
export function lengthOnX(text: string): number {
	let length = 23 * (text.match(LINK)?.length ?? 0);
	for (const { segment } of letters.segment(text.replace(LINK, "").normalize("NFC"))) {
		if (EMOJI.test(segment)) length += 2;
		else for (const letter of segment) length += light(letter.codePointAt(0) ?? 0) ? 1 : 2;
	}
	return length;
}

/** The post with as much of the wish as fits. */
export function fitted(wish: string, write: (wish: string) => string): string {
	const line = wish.replace(/\s+/gu, " ").trim();
	if (lengthOnX(write(line)) <= POST_MAX) return write(line);
	const words = line.split(" ");
	while (words.length > 0) {
		words.pop();
		const post = write(`${words.join(" ")}…`);
		if (lengthOnX(post) <= POST_MAX) return post;
	}
	return write("…");
}

export const composeOnX = (text: string) => `https://x.com/intent/post?${new URLSearchParams({ text })}`;
