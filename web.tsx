// The plugin on the page: the app and its tile on Home, the sheets over every page, its tools' cards and switches.

import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	CheckRow,
	homePath,
	PlugConnectIcon,
	pageHold,
	useHost,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { type HomeTileProps, homePart } from "@earendil-works/pi-roam/v1/web/home";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect, useRef } from "react";
import { RemixAppView } from "./app.tsx";
import { CallPlugins } from "./card.tsx";
import { RemixApp, RemixTools, TOOLS } from "./contract.ts";
import { GetSheet } from "./get.tsx";
import { useOwner } from "./hold.ts";
import { GLYPH } from "./icon.tsx";
import { closeSheet, useOpenSheet } from "./job.ts";
import { messages } from "./messages.ts";
import { remixPlugin } from "./plugin.ts";
import { RemixSheet } from "./remix-sheet.tsx";
import { PlaceRoute } from "./route.ts";
import { NewsSheet, ShareSheet } from "./share.tsx";

/** For each tool: its words when done and while running, and whether it shows the plugins it was about. */
const CARDS = {
	find: ["cardFound", "cardFinding", true],
	look: ["cardLooked", "cardLooking", true],
	remix: ["cardRemixed", "cardRemixing", true],
	mine: ["cardMine", "cardMineNow", false],
	news: ["cardNews", "cardNewsNow", false],
} as const;

export default defineFacet((_host, self) => {
	appView(self, {
		id: RemixApp,
		title: messages.message("app"),
		icon: PlugConnectIcon,
		component: RemixAppView,
		route: PlaceRoute,
	});
	homePart(self, { slot: "tile", part: remixPlugin.id("tile"), component: Tile });
	pageHold(self, Sheets);
	for (const tool of TOOLS) {
		const [done, running, plugins] = CARDS[tool];
		toolCard(self, agentTool(RemixTools.name, tool), {
			describe: () => ({ kind: "search", verb: messages.message(done) }),
			running: () => ({ kind: "search", verb: messages.message(running) }),
			summary: (count, place) => ({ message: messages.message("cardSteps", count, place), count }),
			...(plugins ? { standalone: true as const, item: CallPlugins } : {}),
		});
	}
	switchesPage(self, RemixTools, {
		title: messages.message("app"),
		icon: PlugConnectIcon,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: TOOLS,
		makeRow: CheckRow,
		labels: {
			find: { label: messages.message("toolFind") },
			look: { label: messages.message("toolLook") },
			remix: { label: messages.message("toolRemix") },
			mine: { label: messages.message("toolMine") },
			news: { label: messages.message("toolNews") },
		},
	});
	self.contribute(Translations, messages.translations);
});

function Tile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const title = t("app");
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph: GLYPH, path: homePath([], RemixApp) } : null);
	}, [onTile, owner, title]);
	return null;
}

const SHEET = "remix";

/** The open sheet, over whatever page it was opened from; Back closes it. */
function Sheets() {
	const host = useHost();
	const open = useOpenSheet();
	const { open: show, close, isOpen } = useSheet();
	const mounted = useRef(false);
	useLayoutEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);
	const wanted = open !== undefined;
	useEffect(() => {
		if (!wanted) return close();
		// Pi drawing its page anew ends the sheet too: the job goes on, and the new page shows it again.
		show(SHEET, { ended: () => mounted.current && closeSheet(host) });
	}, [wanted, show, close, host]);
	if (open === undefined || !isOpen(SHEET)) return null;
	switch (open.kind) {
		case "get":
			return <GetSheet job={open} />;
		case "remix":
			return <RemixSheet key={open.row.key} row={open.row} />;
		case "share":
			return <ShareSheet key={open.mine.name} mine={open.mine} />;
		case "news":
			return <NewsSheet key={open.mine.name} mine={open.mine} />;
	}
}
