// What the server part asks of the engine: the catalogue, links, a plugin's code, and remixes on disk.
// The signatures are fixed; the work is in the files beside it.

import type {
	Changes,
	Detail,
	Found,
	Have,
	Installed,
	List,
	ListName,
	Mine,
	News,
	Remixed,
	Start,
} from "./contract.ts";

/** What went wrong, in words for the person. */
export class Problem extends Error {}

export type Engine = {
	start(): Promise<Start>;
	find(text: string): Promise<Found>;
	list(name: ListName, from: number): Promise<List>;
	have(sources: readonly Installed[]): Promise<Have[]>;
	/** What is new since the commit `from`. */
	changes(key: string, from: string): Promise<Changes>;
	/** Without `installed`, which only the server knows. */
	plugin(key: string): Promise<Omit<Detail, "installed">>;
	pictures(keys: readonly string[]): Promise<{ key: string; data: string }[]>;
	/** As it was at `commit`: the one whose reach the person was shown. */
	download(key: string, commit: string): Promise<string>;
	remix(key: string, wish: string): Promise<Remixed>;
	mine(): Promise<Mine[]>;
	news(name: string): Promise<News>;
};
