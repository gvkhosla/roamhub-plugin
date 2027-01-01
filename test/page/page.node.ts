// What the page's tests need from the test's own process: a model to start sessions with, and a remix's folder.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { caseServer, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";

/** What each case's server starts with beside the plugin. */
export function server() {
	return { options: { plugins: [TEST_MODEL_PROVIDER] } };
}

export async function modelIn(workspace: WorkspaceId, person: PersonId): Promise<void> {
	await testModelProvider(
		caseServer(),
		{ workspace, by: { kind: "person", person } as never, script: ["On it."] },
		BACKGROUND_CONTEXT,
	);
}

export async function remixFolder(): Promise<string> {
	return mkdtemp(join(tmpdir(), "remix-page-"));
}
