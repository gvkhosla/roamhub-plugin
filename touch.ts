// What a plugin's code can touch as the list says it, in the site's sentences: as lines for a plugin's sheet while its
// code is being read, and in a few words for a card.

import type { Line, What } from "./contract.ts";
import { gaps } from "./reader/words.mjs";

/** The site's sentences (reader/words.mjs): the sign each goes with, and the word a card has for it. */
const SAID = {
	"Runs programs on your computer": ["commands", "touchPrograms"],
	"Reads and changes files": ["files", "touchFiles"],
	"Reads files": ["files", "touchFiles"],
	"Goes online": ["network", "touchInternet"],
	"Talks to other programs": ["network", "touchOthers"],
	"Looks for keys saved on your computer": ["secrets", "touchSavedKeys"],
	"Uses the AI accounts you have in Pi": ["secrets", "touchAccounts"],
	"Keeps a key or password you give it": ["secrets", "touchKey"],
	"Uses your microphone": ["microphone", "touchMicrophone"],
	"Uses your camera": ["camera", "touchCamera"],
	"Can see your screen": ["screen", "touchScreen"],
	"Reads your chats and writes in them": ["agents", "touchChats"],
	"Reads your chats": ["agents", "touchChats"],
	"Writes to your agents": ["agents", "touchAgents"],
	"Gives your agents new tools": ["agents", "touchAgents"],
	"Takes part in what your agents do": ["agents", "touchAgents"],
	"Only changes Pi’s own pages": ["inside", undefined],
	"Stays inside Pi": ["inside", undefined],
} as const;
type Said = (typeof SAID)[keyof typeof SAID];
export type Word = NonNullable<Said[1]>;

/** For what the sentences leave out, or say in words this version doesn't know. */
const PLAIN = {
	commands: "touchPrograms",
	files: "touchFiles",
	network: "touchInternet",
	secrets: "touchKey",
	agents: "touchAgents",
} as const satisfies Partial<Record<What, Word>>;

const said = (what: string): Said | undefined =>
	Object.hasOwn(SAID, what) ? SAID[what as keyof typeof SAID] : undefined;

/** The sentences as lines: "Goes online (api.x.com)." is one, with what stands in brackets beside it. */
export function linesOf(says: string): Line[] {
	return [...says.matchAll(/([^.()]{1,100}?)(?: \(([^()]{0,300})\))?\.(?= |$)/gu)].map(([, what = "", more = ""]) => ({
		sign: said(what.trim())?.[0] ?? "unclear",
		what: what.trim(),
		more,
	}));
}

export type OnCard =
	| { readonly kind: "words"; readonly words: readonly Word[]; readonly unread: boolean }
	/** Nothing outside Pi: in the site's own sentences. */
	| { readonly kind: "said"; readonly text: string };

/** What a card says; undefined where nobody read it. Every kind that was found is named, and that something wasn't read. */
export function touchOf(touches: readonly What[] | null, says: string): OnCard | undefined {
	if (touches === null) return undefined;
	const lines = linesOf(says);
	const found = lines.flatMap(({ what }): Word[] => {
		const word = said(what)?.[1];
		return word === undefined ? [] : [word];
	});
	const signs = new Set<string>(lines.map(({ sign }) => sign));
	const missing = touches.flatMap((each): Word[] =>
		each in PLAIN && !signs.has(each) ? [PLAIN[each as keyof typeof PLAIN]] : [],
	);
	const words = [...new Set([...found, ...missing])];
	const gap = gaps({ reach: [...touches], at: {} });
	const outside = words.some((word) => word !== "touchAgents" && word !== "touchChats");
	if (lines.length > 0 && (words.length === 0 || (!outside && gap === "")))
		return { kind: "said", text: [...lines.map(({ what }) => `${what}.`), gap].join(" ").trim() };
	return { kind: "words", words, unread: gap !== "" };
}
