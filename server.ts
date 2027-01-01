// The plugin on the server: Remixer for the Pi's owners, AgentRemixer for agents that may work on This device, and the
// tools' switches. The engine does the work; this file says who may ask and whether a plugin is here already.

import { join } from "node:path";
import { allow, contribute, defineFacet, deny, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, callerOfPrincipal, givesTo, Http, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { machineAvailable } from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { Catalogue } from "./catalogue.ts";
import { AgentRemixer, type Detail, Remixer, RemixTools, TOOLS } from "./contract.ts";
import { type Engine, Problem } from "./engine.ts";
import { engineOf } from "./make-engine.ts";
import { messages } from "./messages.ts";
import { remixPlugin } from "./plugin.ts";

const Switches = remixPlugin.thingValue(RemixTools, "switches", switchesValue(TOOLS));

/** Our own words about what went wrong reach whoever asked; anything else stays Pi's to word. */
async function asked<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (error) {
		if (error instanceof Problem)
			throw invalid("args", `remix: ${error.message}`, { message: messages.message("problem", error.message) });
		throw error;
	}
}

export default defineFacet((host) => {
	// One for both objects, so what the catalogue has read serves the page and the agents alike.
	let made: Engine | undefined;
	const engine = (runtime: ServerRuntime) => {
		made ??= engineOf({
			home: runtime.home,
			catalogue: new Catalogue({ folder: join(runtime.home, ".cache", "khosla-remix", "list") }),
		});
		return made;
	};

	/** What the owner and the agents may both ask. */
	const shared = (runtime: ServerRuntime) => ({
		find: ({ text }: { text: string }) => asked(() => engine(runtime).find(text)),
		plugin: ({ key }: { key: string }) =>
			asked(async (): Promise<Detail> => {
				const plugin = await engine(runtime).plugin(key);
				// Also one that is switched off: it is here and needs no second install.
				const installed = runtime.plugins
					.rows()
					.all.some(({ verdict, manifest }) => verdict.kind === "chosen" && manifest?.name === plugin.name);
				return { ...plugin, installed };
			}),
		mine: () => asked(() => engine(runtime).mine()),
		remix: ({ key, wish }: { key: string; wish: string }) => asked(() => engine(runtime).remix(key, wish)),
		news: ({ name }: { name: string }) => asked(() => engine(runtime).news(name)),
	});

	// The page plays the clip it just recorded.
	contribute(host, remixPlugin.id("clip-preview"), (self) =>
		self.contribute(Http, { csp: { "media-src": ["blob:"] } }),
	);
	serveToolSwitches(host, RemixTools, TOOLS, Switches);

	host.serve(
		Remixer,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime).value;
			return {
				...shared(runtime),
				start: () => asked(() => engine(runtime).start()),
				list: ({ list, from }) => asked(() => engine(runtime).list(list, from)),
				have: ({ sources }) => asked(() => engine(runtime).have(sources)),
				changes: ({ key, from }) => asked(() => engine(runtime).changes(key, from)),
				pictures: ({ keys }) => asked(() => engine(runtime).pictures(keys)),
				download: ({ key, commit }) => asked(async () => ({ folder: await engine(runtime).download(key, commit) })),
			};
		},
		{ admit: admitOwner },
	);

	const denied = deny("remix: Work on This device required", messages.message("noWork"));
	host.serve(AgentRemixer, (_params, _principal, _admitted, self) => shared(self.registry(ServerRuntime).value), {
		// A remix writes a folder on this machine: agents make one where they could write it themselves.
		admit: (params, principal: PiRoamPrincipal, self) => {
			const caller = callerOfPrincipal(principal);
			if (caller.kind !== "agent") return admitOwner(params, principal, self);
			return self.derive([givesTo(self, params.workspace, caller)], ([answers]) =>
				Object.values(answers).some((a) => a.kind === ThisDevice.name && machineAvailable(caller, a))
					? allow({})
					: denied,
			);
		},
	});
});
