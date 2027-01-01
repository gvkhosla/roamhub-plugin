// A plugin's card, the same everywhere: in the app and under the agents' tool calls in a chat.

import { Button, Skeleton } from "@earendil-works/elanor-react";
import { CheckIcon, useHost, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ItemCall } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ReactNode } from "react";
import type { Row } from "./contract.ts";
import { hasNewer, sourceOf, useHaveChanges, useOwner, usePicture, useRows, useSources } from "./hold.ts";
import { StarIcon } from "./icon.tsx";
import { getPlugin } from "./job.ts";
import { messages } from "./messages.ts";
import styles from "./remix.module.css";
import { touchOf } from "./touch.ts";

export function PluginCard({ row }: { readonly row: Row }) {
	const { t } = useMessages(messages);
	const host = useHost();
	const source = sourceOf(row.key, useSources());
	useHaveChanges();
	const state = source === undefined ? "install" : hasNewer(source) ? "newer" : "installed";
	const about = () => void getPlugin(host, row);
	return (
		<article className={styles.card} data-plugin={row.key} data-state={state}>
			<Picture row={row} />
			<div className={styles.cardWords}>
				<h3 className={styles.cardTitle}>
					<button
						aria-label={t("aboutPlugin", row.title)}
						className={styles.cardOpen}
						onClick={about}
						type="button"
					>
						{row.title}
					</button>
				</h3>
				<p className={styles.cardText}>{row.why ?? row.text}</p>
				<Touches row={row} />
				<Facts row={row} />
			</div>
			<div className={styles.cardButtons}>
				<Button
					aria-label={
						state === "install"
							? t("installPlugin", row.title)
							: state === "newer"
								? t("newerPlugin", row.title)
								: undefined
					}
					hierarchy={state === "installed" ? "tertiary" : "secondary"}
					iconStart={state === "installed" ? <CheckIcon /> : undefined}
					onClick={about}
				>
					{t(state)}
				</Button>
			</div>
		</article>
	);
}

/** What the list says its code can touch; the sheet reads the code itself. */
function Touches({ row }: { readonly row: Row }) {
	const { t } = useMessages(messages);
	const touch = touchOf(row.touches, row.says);
	if (touch === undefined) return null;
	if (touch.kind === "said") return <p className={styles.touches}>{touch.text}</p>;
	const words = [...touch.words.map((word) => t(word)), ...(touch.unread ? [t("touchUnread")] : [])];
	return <p className={styles.touches}>{words.length === 0 ? t("touchNothing") : t("touches", words)}</p>;
}

/** Who made it, its stars, and where it matters that it states no licence. */
export function Facts({
	row,
	whole = false,
	children,
}: {
	readonly row: Row;
	/** Its project by its whole name: two makers may call theirs the same. */
	readonly whole?: boolean;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<p className={styles.facts}>
			<span className={styles.maker}>{whole ? row.key.split("/").slice(0, 2).join("/") : t("by", row.maker)}</span>
			{row.stars === 0 ? null : (
				<span aria-label={t("stars", row.stars)} className={styles.stars} role="img">
					<StarIcon />
					{row.stars}
				</span>
			)}
			{row.gain === 0 ? null : <span className={styles.gain}>{t("gain", row.gain)}</span>}
			{children}
		</p>
	);
}

/** The plugin's picture, or its first letter until there is one, and where there is none. */
export function Picture({ row }: { readonly row: Row }) {
	const { picture, see } = usePicture(row.key);
	return (
		<div aria-hidden="true" className={styles.picture} data-color={(hash(row.kind) % 4) + 1} ref={see}>
			{picture === "" ? (
				<span className={styles.letter}>{letterOf(row.title)}</span>
			) : (
				<img alt="" decoding="async" src={picture} />
			)}
		</div>
	);
}

const letterOf = (title: string): string => /[\p{L}\p{N}]/u.exec(title.normalize("NFC"))?.[0].toUpperCase() ?? "";

function hash(text: string): number {
	let sum = 2166136261;
	for (let at = 0; at < text.length; at++) sum = Math.imul(sum ^ text.charCodeAt(at), 16777619);
	return (sum ^ (sum >>> 15)) >>> 0;
}

export function CardWaiting() {
	return (
		<div aria-hidden="true" className={styles.card}>
			<Skeleton className={styles.pictureWaiting} />
			<div className={styles.cardWords}>
				<Skeleton>A plugin's name</Skeleton>
				<Skeleton>What it does in a few words, on two lines</Skeleton>
			</div>
		</div>
	);
}

// Under a tool call in a chat

const CHAT_MAX = 6;

/** The plugins a call of an agent's was about, by their keys: they show again after a reload. */
export function CallPlugins({ call }: { readonly call: ItemCall }) {
	const keys = keysOf(call);
	// Other people see the call's words alone.
	return useOwner() && keys.length > 0 ? <PluginsByKey keys={keys} /> : null;
}

function PluginsByKey({ keys }: { readonly keys: readonly string[] }) {
	const { t } = useMessages(messages);
	const rows = useRows(keys);
	if (rows.every((row) => row === null)) return <p className={styles.quiet}>{t("cardGone")}</p>;
	return (
		<div className={styles.inChat}>
			<div className={`${styles.grid} ${styles.strip}`}>
				{rows.map((row, at) =>
					row === null ? null : row === undefined ? (
						<CardWaiting key={keys[at]} />
					) : (
						<PluginCard key={row.key} row={row} />
					),
				)}
			</div>
		</div>
	);
}

/** What the call kept: `{ keys }` of a search, `{ key }` of a plugin read or remixed. */
export function keysOf({ subject }: Pick<ItemCall, "subject">): readonly string[] {
	const { keys, key } = (subject ?? {}) as { readonly keys?: unknown; readonly key?: unknown };
	const all = Array.isArray(keys) ? keys : [key];
	return [...new Set(all.filter((each): each is string => typeof each === "string" && each !== ""))].slice(
		0,
		CHAT_MAX,
	);
}
