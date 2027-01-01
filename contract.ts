// What the plugin's parts share: the app, the shapes, the owner's object on the server (Remixer), the one the agents'
// tools call (AgentRemixer) and the tools' switches. Data only.

import {
	arr,
	bool,
	described,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { remixPlugin } from "./plugin.ts";

export const RemixApp = remixPlugin.app("app");

/** A plugin's key: owner/repo, with /its/folder when it isn't at the top. As on the map. */
export const Key = str({ min: 3, max: 300 });
const Name = str({ min: 3, max: 120 });

/** What a plugin's code can touch, the gravest first. */
export const REACHES = ["commands", "files", "network", "secrets", "agents", "page", "packages", "unclear"] as const;
const What = oneOf(...REACHES);
export type What = Static<typeof What>;

/** A plugin as lists and cards show it. */
export const Row = obj({
	key: Key,
	title: str(),
	text: str(),
	maker: str(),
	kind: described(str(), "What kind of plugin it is."),
	stars: int({ min: 0 }),
	gain: described(int({ min: 0 }), "How many of its stars came in the last 24 hours."),
	licence: described(str(), "Its licence's name; empty when it states none."),
	found: described(str(), "The day it was found (YYYY-MM-DD); 2026-12-28 for all of the first week."),
	begun: described(str(), "The day its project was begun on GitHub; empty when not known."),
	tested: bool(),
	touches: described(
		union([nul(), arr(What)]),
		"A first answer to what its code can touch, from the list; null: not read yet. `look` reads the code itself.",
	),
	says: described(str(), "That answer in words."),
	why: opt(described(str(), "Why the collection asked for holds it.")),
});
export type Row = Static<typeof Row>;

/** One thing a plugin's code can touch, in words: `more` says where or with what, short. */
export const Line = obj({ sign: str(), what: str(), more: str() });
export type Line = Static<typeof Line>;

/** What a plugin's code can touch, found by reading it. Finding nothing is no promise. */
export const Touches = obj({
	reach: arr(What),
	says: described(arr(Line), "The same in words, and a little more exactly: tell the person these."),
	gap: described(str(), "What of its code could not be read, in a sentence; empty when all of it could."),
});
export type Touches = Static<typeof Touches>;

/** Everything a person needs to decide. */
export const Detail = obj({
	row: Row,
	about: described(str(), "What its maker says it does, in full."),
	name: described(str(), "The plugin's name in its plugin.json."),
	version: str(),
	source: described(str(), "Its page on GitHub, at the commit read."),
	commit: str(),
	install: described(
		union([nul(), str()]),
		"What Pi installs it from in one step; null: its folder is downloaded first.",
	),
	mayCopy: described(bool(), "Whether its licence lets anyone change and share it."),
	requires: arr(str()),
	touches: Touches,
	installed: described(bool(), "Whether this Pi has it now."),
});
export type Detail = Static<typeof Detail>;

export const Post = obj({ url: str(), author: str(), text: str() });
export type Post = Static<typeof Post>;

/** Plugins somebody put together for a reason. Its words are theirs. */
export const Collection = obj({ slug: str(), title: str(), line: str(), by: str(), count: int({ min: 0 }) });
export type Collection = Static<typeof Collection>;
export const Kind = obj({ slug: str(), name: str(), count: int({ min: 0 }) });
export type Kind = Static<typeof Kind>;

const OF = oneOf("trending", "new", "popular", "collection", "kind");
/** What a list is: `popular` also where nothing is trending today; `name`, `line` and `by` say which collection or kind. */
const NAMED = { of: OF, name: str(), line: str(), by: str() };
export const Named = obj(NAMED);
export type Named = Static<typeof Named>;
/** Which list: `name` is a collection's or a kind's slug, empty for the others. */
export const ListName = obj({ of: OF, name: str({ max: 100 }) });
export type ListName = Static<typeof ListName>;
/** So many plugins of a list at a time. */
export const LIST_PAGE = 24;
export const List = obj({ ...NAMED, total: int({ min: 0 }), rows: arr(Row) });
export type List = Static<typeof List>;

/** What a link, a name or a wish leads to. */
export const Found = obj({
	/** The X post, when a post's link was given. */
	post: union([nul(), Post]),
	/** Whether the first row is the very plugin meant (it was linked), not a guess. */
	sure: bool(),
	/** The list asked for by name; null when it was a search. */
	list: union([nul(), Named]),
	rows: arr(Row),
	/** The collections asked for, or those a search speaks of. */
	collections: arr(Collection),
});
export type Found = Static<typeof Found>;

/** What the page opens with. */
export const Start = obj({
	total: int(),
	updated: str(),
	reached: described(bool(), "Whether the site answered; if not, this is the last list that was read."),
	quiet: described(bool(), "Nothing much is trending: `trending` holds the most starred."),
	trending: arr(Row),
	fresh: arr(Row),
	collections: arr(Collection),
	kinds: arr(Kind),
});
export type Start = Static<typeof Start>;

/** A source of Pi's plugins; `commit`: the one it is pinned to, else empty. */
const Installed = obj({ source: str({ max: 4096 }), commit: str({ max: 40 }) });
export type Installed = Static<typeof Installed>;
/** What of the list a source is. `newer`: its maker's newer version, where Pi doesn't look for one itself. */
export const Have = obj({ source: str(), row: Row, others: int({ min: 0 }), version: str(), newer: str() });
export type Have = Static<typeof Have>;

/** What changed in a plugin since `from`, and what its code can touch now that it couldn't before. */
export const Changes = obj({
	changed: bool(),
	from: described(str(), "Its version then."),
	to: str(),
	commit: str(),
	more: arr(Line),
});
export type Changes = Static<typeof Changes>;

/** A remix of this Pi: what its folder's remix.json says. */
export const Mine = obj({
	name: Name,
	title: str(),
	folder: str(),
	/** The plugin it came from. */
	from: Key,
	fromTitle: str(),
	fromMaker: str(),
	commit: str(),
	/** "copy": it started as the original's code; "fresh": built anew from the idea alone, its licence allows no copy. */
	mode: oneOf("copy", "fresh"),
	wish: str(),
	made: str(),
});
export type Mine = Static<typeof Mine>;

export const Remixed = obj({
	mine: Mine,
	brief: described(str(), "What the agent that builds it should be told: the wish, the folder, the rules."),
});
export type Remixed = Static<typeof Remixed>;

/** What the original has gained since the remix was made. */
export const News = obj({ commit: str(), changed: bool(), diff: str() });
export type News = Static<typeof News>;

export const Text = str({ min: 1, max: 1000 });
const Wish = str({ min: 1, max: 4000 });

const READING = {
	/** A post's link, a GitHub or npm link, a plugin's name, a list's name, or what somebody wants. */
	find: method(obj({ text: Text }), Found),
	plugin: method(obj({ key: Key }), Detail),
	mine: method(undefined, arr(Mine)),
};
const MAKING = {
	/** Makes the remix's folder and its remix.json. Runs nothing of the plugin's and installs nothing. */
	remix: method(obj({ key: Key, wish: Wish }), Remixed),
	news: method(obj({ name: Name }), News),
};

/** For the Pi's owners, from the page. */
export const Remixer = remixPlugin.remote("remixer", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		...READING,
		...MAKING,
		start: method(undefined, Start),
		list: method(obj({ list: ListName, from: int({ min: 0 }) }), List),
		have: method(obj({ sources: arr(Installed, { max: 500 }) }), arr(Have)),
		/** What is new in a plugin since `from`, the commit this Pi has. */
		changes: method(obj({ key: Key, from: str({ max: 40 }) }), Changes),
		/** Pictures as data addresses, for the page may load none from elsewhere; a plugin without one is left out. */
		pictures: method(obj({ keys: arr(Key, { max: 12 }) }), arr(obj({ key: Key, data: str() }))),
		/** Downloads a plugin Pi can't install in one step, at the commit `plugin` read; answers the folder to install. Runs none of its code. */
		download: method(obj({ key: Key, commit: str({ max: 40 }) }), obj({ folder: str() })),
	},
});

/** For a session's agents, where they have Work on This device. */
export const AgentRemixer = remixPlugin.remote("agent-remixer", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { ...READING, ...MAKING },
});

export const TOOLS = ["find", "look", "remix", "mine", "news"] as const;
export const RemixTools = remixPlugin.thing("tools", toolSwitches(TOOLS, "Remix"));
