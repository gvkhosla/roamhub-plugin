// Remixing a plugin: one question, then its folder, a session in it, and the wish as the session's first message.

import { Button, Chip, Field, Text, TextArea } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ErrorLine, SheetFrame, useAction, useHost, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { type Remixed, Remixer, type Row } from "./contract.ts";
import { readDetail, using } from "./hold.ts";
import { closeSheet } from "./job.ts";
import { messages } from "./messages.ts";
import styles from "./remix.module.css";
import { useSessions } from "./start.ts";

const IDEAS = ["idea1", "idea2", "idea3"] as const;
const WISH_MAX = 4000;

export function RemixSheet({ row }: { readonly row: Row }) {
	const { t } = useMessages(messages);
	const host = useHost();
	const sessions = useSessions();
	const action = useAction();
	const reading = useAction();
	const [wish, setWish] = useState("");
	const [mayCopy, setMayCopy] = useState<boolean>();
	const field = useRef<HTMLTextAreaElement>(null);
	/** What a try that stopped halfway made already: the next one goes on from there. */
	const made = useRef<{ wish: string; id: string; remixed?: Remixed; session?: SessionId }>(undefined);
	const { overlap } = reading;
	useEffect(() => {
		void overlap(async () => setMayCopy((await readDetail(host, row.key)).mayCopy));
	}, [host, overlap, row.key]);

	const start = async () => {
		const asked = wish.trim();
		if (asked === "") return field.current?.focus();
		if (made.current?.wish !== asked) made.current = { wish: asked, id: uuidv7() };
		const so = made.current;
		const done = await action.run(async (ctx) => {
			so.remixed ??= await using(host, Remixer, {}, (remixer, on) =>
				remixer.remix({ key: row.key, wish: asked }, on),
			);
			const { mine, brief } = so.remixed;
			so.session ??= await sessions.make(
				{ name: t("sessionName", mine.title), folder: mine.folder, remix: mine.name },
				ctx,
			);
			await sessions.say(so.session, brief, so.id);
			return so.session;
		});
		if (done.kind !== "done") return;
		sessions.open(done.value);
		closeSheet(host);
	};
	return (
		<SheetFrame onClose={() => closeSheet(host)} title={t("remixTitle", row.title)}>
			<form
				className={styles.sheet}
				onSubmit={(event) => {
					event.preventDefault();
					void start();
				}}
			>
				<Field.Root>
					<Field.Label>{t("wish")}</Field.Label>
					<TextArea
						autoFocus
						className={styles.words}
						disabled={action.pending}
						maxLength={WISH_MAX}
						onKeyDown={(event) => {
							if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void start();
						}}
						onValueChange={setWish}
						ref={field}
						rows={3}
						value={wish}
					/>
				</Field.Root>
				<div className={styles.ideas}>
					{IDEAS.map((idea) => (
						<Chip.Root
							key={idea}
							render={
								<button
									disabled={action.pending}
									onClick={() => {
										setWish(t(idea));
										field.current?.focus();
									}}
									type="button"
								/>
							}
							variant="soft"
						>
							<Chip.Label>{t(idea)}</Chip.Label>
						</Chip.Root>
					))}
				</div>
				<Text className={styles.quiet}>
					{mayCopy === undefined
						? reading.error === undefined
							? t("reading")
							: null
						: t(mayCopy ? "fromCode" : "fromIdea")}
				</Text>
				<ErrorLine text={action.error ?? reading.error} />
				<div className={styles.acts}>
					<Button
						disabled={wish.trim() === "" || sessions.loading}
						hierarchy="primary"
						pending={action.pending}
						type="submit"
					>
						{t(action.pending ? "starting" : "start")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}
