// Starting a session from the page: in a folder on This device (or a new empty one), with a first message.

import {
	type Context,
	idOf,
	PI_WORKSPACE,
	type SessionId,
	sessionOf,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	plugin,
	useHost,
	useLinks,
	useMessages,
	usePageSlot,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { using } from "./hold.ts";
import { messages } from "./messages.ts";

const INFO = ["info"] as const;
const DEVICE = { kind: ThisDevice } as const;
const IN_CODING = { kind: "app", app: CodingApp } as const;
const NAME_MAX = 100;

/** Which session a remix was last worked on in, by the remix's name, on this device. */
const Sessions = plugin("khosla.remix").pageSlot<Readonly<Record<string, string>>>("sessions", {
	initial: {},
	stored: {
		version: 1,
		parse: (value) =>
			typeof value === "object" &&
			value !== null &&
			!Array.isArray(value) &&
			Object.values(value).every((id) => typeof id === "string")
				? (value as Record<string, string>)
				: undefined,
	},
});

export type Starting = {
	readonly name: string;
	/** Where it works; none: a new empty folder. */
	readonly folder?: string;
	/** The remix it is for. */
	readonly remix?: string;
};

export function useSessions() {
	const { t } = useMessages(messages);
	const host = useHost();
	const links = useLinks();
	const place = useWorkspace(PI_WORKSPACE, INFO);
	// Models and defaults are asked by Pi's own id: `PI_WORKSPACE` finds none.
	const pi = place.kind === "ready" ? place.held.data.info.workspace : undefined;
	const nearest = useNearestDefaults(pi ?? PI_WORKSPACE);
	const offered = useSessionModels(pi, "new");
	const devices = useThings(PI_WORKSPACE, DEVICE);
	const [sessions, setSessions] = usePageSlot(Sessions);

	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	const model = defaults?.model ?? (offered.kind === "ready" ? firstOffered(offered.rows) : undefined);
	const loading =
		place.kind === "loading" ||
		(pi !== undefined && [nearest, offered, devices].some(({ kind }) => kind === "loading"));

	const make = async ({ name, folder, remix }: Starting, ctx: Context): Promise<SessionId> => {
		if (loading) throw new Error(t("loading"));
		const can = place.kind === "ready" ? place.held.can.make : undefined;
		if (can === undefined) throw new Error(t("noSessions"));
		if (model == null) throw new Error(t("noModel"));
		const row = devices.kind === "ready" ? devices.rows[0] : undefined;
		const machine = row === undefined ? undefined : idOf(ThisDevice, row);
		if (folder !== undefined && machine === undefined) throw new Error(t("noDevice"));
		const { workspace } = await can.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1).trimEnd()}…` : name,
				input: {
					model,
					...(defaults?.shared === false ? { shared: false } : {}),
					location:
						folder === undefined || machine === undefined
							? null
							: { kind: "folder", location: { machine, folder } },
				},
			},
			ctx,
		);
		if (remix !== undefined) setSessions((before) => ({ ...before, [remix]: workspace }));
		return sessionOf(workspace);
	};

	return {
		loading,
		make,
		/** Sends a first message; the same `requestId` again is taken once. */
		say: (session: SessionId, text: string, requestId = uuidv7()) =>
			using(host, AgentConversation, { session, conversation: ROOT_MAIN }, async (conversation, ctx) => {
				const send = withTicks(conversation, "send");
				if (send === undefined) throw new Error(t("noSessions"));
				await send.submit({ parts: [text], whenBusy: "followUp", requestId }, ctx);
			}),
		open: (session: SessionId) =>
			// A session is a workspace, by the same id.
			links.open({ kind: "workspace", workspace: session as string as WorkspaceId }, IN_CODING),
		/** The remix's session, if it is still there. */
		known: async (remix: string): Promise<SessionId | undefined> => {
			const workspace = sessions[remix] as WorkspaceId | undefined;
			if (workspace === undefined) return undefined;
			return using(host, Workspace, { workspace }, async () => sessionOf(workspace)).catch(() => undefined);
		},
	};
}
