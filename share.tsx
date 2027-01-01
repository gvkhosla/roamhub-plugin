// Sharing a remix: a post to edit, X's own page to post it on, and a clip. And what is new in the original.
// Nothing here posts anything.

import { Button, ButtonLink, CopyButton, Field, Text, TextArea } from "@earendil-works/elanor-react";
import { type KindName, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	SheetFrame,
	useAction,
	useHost,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { CLIP_SECONDS, canRecord, record, stop, useClip } from "./clip.ts";
import { type Mine, type News, Remixer } from "./contract.ts";
import { linkOf, useSources, using } from "./hold.ts";
import { closeSheet, openSheet } from "./job.ts";
import { messages } from "./messages.ts";
import { composeOnX, fitted, lengthOnX, POST_MAX } from "./post.ts";
import styles from "./remix.module.css";

/** What was written, by remix: the sheet is closed and opened again around a clip. */
const written = new Map<string, string>();

export function ShareSheet({ mine }: { readonly mine: Mine }) {
	const { t } = useMessages(messages);
	const host = useHost();
	const [text, setText] = useState(
		() =>
			written.get(mine.name) ??
			fitted(mine.wish, (wish) =>
				t("postText", mine.title, wish, mine.fromTitle, mine.fromMaker, linkOf(mine.from)),
			),
	);
	const left = POST_MAX - lengthOnX(text);
	return (
		<SheetFrame onClose={() => closeSheet(host)} title={t("shareTitle", mine.title)}>
			<div className={styles.sheet}>
				<Field.Root>
					<Field.Label>{t("post")}</Field.Label>
					<TextArea
						className={styles.words}
						onValueChange={(next) => {
							written.set(mine.name, next);
							setText(next);
						}}
						rows={7}
						value={text}
					/>
				</Field.Root>
				<p className={left < 0 ? styles.over : styles.quiet}>{t("left", left)}</p>
				<Recorder mine={mine} />
				<Text className={styles.quiet}>{t("nothingPosted")}</Text>
				<div className={styles.buttons}>
					<ButtonLink hierarchy="primary" href={composeOnX(text)} rel="noreferrer" target="_blank">
						{t("onX")}
					</ButtonLink>
					<CopyButton copiedLabel={t("copied")} hierarchy="secondary" value={text}>
						{t("copy")}
					</CopyButton>
					<DraftInX name={t("draftName", mine.title)} text={text} />
				</div>
			</div>
		</SheetFrame>
	);
}

const X = "khosla.x";
const DRAFT = `${X}.draft` as KindName;
const INFO = ["info"] as const;

/** Makes a draft with the X plugin, where this Pi has it. Named by its id: the plugin isn't needed for the rest. */
function DraftInX(props: { readonly name: string; readonly text: string }) {
	const has = useSources().some(({ plugins }) => (plugins as readonly string[]).includes(X));
	return has ? <MakeDraft {...props} /> : null;
}

function MakeDraft({ name, text }: { readonly name: string; readonly text: string }) {
	const { t } = useMessages(messages);
	const host = useHost();
	const links = useLinks();
	const action = useAction();
	const place = useWorkspace(PI_WORKSPACE, INFO);
	const make = place.kind === "ready" ? place.held.can.make : undefined;
	if (place.kind !== "ready" || make === undefined) return null;
	const { workspace } = place.held.data.info;
	const draft = async () => {
		const made = await action.run((ctx) => make.makeThing({ kind: DRAFT, name, input: { posts: [text] } }, ctx));
		if (made.kind !== "done") return;
		links.open({ kind: "thing", workspace, thing: made.value.thing });
		closeSheet(host);
	};
	return (
		<>
			<Button
				disabled={text.trim() === ""}
				hierarchy="secondary"
				onClick={() => void draft()}
				pending={action.pending}
			>
				{t("draft")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

function Recorder({ mine }: { readonly mine: Mine }) {
	const { t } = useMessages(messages);
	const clip = useClip();
	if (!canRecord()) return null;
	const own = clip.kind !== "none" && clip.remix === mine.name ? clip : undefined;
	// Shown again when the clip is done, had the person closed the sheet to show the remix.
	const begin = () => void record(mine.name, () => openSheet({ kind: "share", mine }));
	if (own?.kind === "recording")
		return (
			<section className={styles.part}>
				<Recording ends={own.ends} />
				<Text className={styles.quiet}>{t("recordingHint")}</Text>
				<Button hierarchy="secondary" onClick={stop}>
					{t("stop")}
				</Button>
			</section>
		);
	return (
		<section className={styles.part}>
			{own?.kind === "done" ? (
				<video aria-label={t("clip")} className={styles.clip} controls muted playsInline src={own.url} />
			) : null}
			{own?.kind === "failed" ? <ErrorLine text={t("clipFailed")} /> : null}
			<div className={styles.buttons}>
				{own?.kind === "done" ? (
					<ButtonLink download={own.file} hierarchy="secondary" href={own.url}>
						{t("save")}
					</ButtonLink>
				) : null}
				<Button
					disabled={clip.kind === "recording"}
					hierarchy={own?.kind === "done" ? "tertiary" : "secondary"}
					onClick={begin}
				>
					{t(own?.kind === "done" ? "recordAgain" : "record")}
				</Button>
			</div>
			{own === undefined ? <Text className={styles.quiet}>{t("recordHint")}</Text> : null}
		</section>
	);
}

function Recording({ ends }: { readonly ends: number }) {
	const { t } = useMessages(messages);
	const [left, setLeft] = useState(CLIP_SECONDS);
	useEffect(() => {
		const tick = () => setLeft(Math.max(0, Math.ceil((ends - Date.now()) / 1000)));
		tick();
		const every = setInterval(tick, 500);
		return () => clearInterval(every);
	}, [ends]);
	return <Text className={styles.recording}>{t("recording", left)}</Text>;
}

export function NewsSheet({ mine }: { readonly mine: Mine }) {
	const { t } = useMessages(messages);
	const host = useHost();
	const [news, setNews] = useState<News>();
	const { overlap, error } = useAction();
	useEffect(() => {
		void overlap(async () =>
			setNews(await using(host, Remixer, {}, (remixer, ctx) => remixer.news({ name: mine.name }, ctx))),
		);
	}, [host, overlap, mine.name]);
	return (
		<SheetFrame onClose={() => closeSheet(host)} title={t("newsTitle", mine.fromTitle)}>
			<div className={styles.sheet}>
				{error !== undefined ? (
					<ErrorLine text={error} />
				) : (
					<Text role="status">{t(news === undefined ? "looking" : news.changed ? "newsSome" : "newsNone")}</Text>
				)}
				{news?.changed ? (
					// biome-ignore lint/a11y/noNoninteractiveTabindex: scrolled with the keyboard.
					<pre className={styles.diff} tabIndex={0}>
						{news.diff.split("\n").map((line, at) => (
							<span
								data-line={/^\+(?!\+\+)/.test(line) ? "new" : /^-(?!--)/.test(line) ? "gone" : undefined}
								// biome-ignore lint/suspicious/noArrayIndexKey: lines of a text that never changes here.
								key={at}
							>
								{line}
								{"\n"}
							</span>
						))}
					</pre>
				) : null}
			</div>
		</SheetFrame>
	);
}
