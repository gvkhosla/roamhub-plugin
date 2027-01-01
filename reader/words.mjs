// What the reader found, in words anybody understands: three to five lines [sign, what it does, more]. One place for the window, plugins' pages, agents and Remix.
const few = (l, more = 0) => { const a = l.slice(0, l.length + more > 3 ? 2 : 3), n = l.length + more - a.length; return a.join(", ") + (n ? ` and ${n} more` : ""); };
const OUT = ["commands", "files", "network", "secrets"];
/** Runs nothing, opens nothing, asks nobody and writes to no agent (which could do all that for it), as far as its code shows; and all of that could be read. */
export const inside = (p) => !OUT.some((w) => p.reach.includes(w)) && !p.reach.includes("unclear") && !p.reach.includes("packages") && !(p.more ?? []).some((m) => ["microphone", "camera", "screen", "writes"].includes(m));
export function lines(p) {
	const has = (w) => p.reach.includes(w), more = (m) => (p.more ?? []).includes(m), out = [], say = (...l) => out.push(l.filter((x) => x !== ""));
	if (has("commands")) say("commands", "Runs programs on your computer", p.runs?.length ? few(p.runs) : "");
	if (has("files")) say("files", more("changes") ? "Reads and changes files" : "Reads files");
	if (has("network")) { if (p.hosts) say("network", "Goes online", few(p.hosts, p.hostsMore)); else if (p.local || more("socket")) say("network", "Talks to other programs", "on your computer or network"); else say("network", "Goes online", "we could not tell where"); }
	if (has("secrets")) say("secrets", more("found") ? "Looks for keys saved on your computer" : more("accounts") ? "Uses the AI accounts you have in Pi" : "Keeps a key or password you give it");
	if (more("microphone")) say("microphone", "Uses your microphone"); if (more("camera")) say("camera", "Uses your camera"); if (more("screen")) say("screen", "Can see your screen");
	if (has("agents")) say("agents", more("reads") ? (more("writes") ? "Reads your chats and writes in them" : "Reads your chats") : more("writes") ? "Writes to your agents" : more("tools") ? "Gives your agents new tools" : "Takes part in what your agents do");
	if (inside(p)) say("inside", p.only && !has("agents") ? "Only changes Pi’s own pages" : "Stays inside Pi", "no programs, files or internet found");
	if (!out.length) say("unclear", "We found nothing outside Pi");
	return out.slice(0, 5);
}
/** What could not be read, in a sentence; empty when everything could. */
export const gaps = (p) => (p.reach.includes("unclear") ? "Part of its code could not be read." : p.reach.includes("packages") ? `It also uses code by others, which was not read.` : "");
