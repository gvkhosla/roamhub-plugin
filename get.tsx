// One plugin, in a sheet: what it does, what it can touch and which version was read, then one Install. What this Pi has
// shows what is new in it instead. Nothing is installed or updated before the press.

import { Button, Link, Text } from "@earendil-works/elanor-react";
import type { SourceRow } from "@earendil-works/pi-roam/v1/control";
import {
	AutoAwesomeIcon,
	ErrorLine,
	FolderIcon,
	HomeIcon,
	KeyIcon,
	PublicIcon,
	RowNote,
	SheetFrame,
	SmartToyIcon,
	TerminalIcon,
	useErrorText,
	useHost,
	useMessages,
	VisibilityIcon,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useEffect, useState } from "react";
import { agoOf } from "./ago.ts";
import { Facts, Picture } from "./card.tsx";
import type { Line } from "./contract.ts";
import { isFrom, linkOf, pageOf, runsAt, sourceOf, useSources } from "./hold.ts";
import { MicrophoneIcon } from "./icon.tsx";
import {
	closeSheet,
	compare,
	type Getting,
	getPlugin,
	install,
	mayUpdate,
	openSheet,
	remove,
	update,
	type Why,
} from "./job.ts";
import { messages } from "./messages.ts";
import styles from "./remix.module.css";
import { linesOf } from "./touch.ts";

const SIGNS: Readonly<Record<string, ComponentType>> = {
	commands: TerminalIcon,
	files: FolderIcon,
	network: PublicIcon,
	secrets: KeyIcon,
	microphone: MicrophoneIcon,
	camera: VisibilityIcon,
	screen: VisibilityIcon,
	agents: SmartToyIcon,
	inside: HomeIcon,
};

export function GetSheet({ job }: { readonly job: Getting }) {
	const { t } = useMessages(messages);
	const host = useHost();
	const { row, detail, step, preview } = job;
	const why = useWhy(job.why);
	const has = sourceOf(row.key, useSources());
	// One with this name from another place may be a different plugin: that one isn't ours to touch.
	const source = has !== undefined && isFrom(row.key, has) ? has : undefined;
	const [asking, setAsking] = useState(false);
	const close = () => closeSheet(host);
	const over = step === "installed" || step === "updated" || step === "removed";
	const status =
		step === "installed"
			? `${t("done", row.title)}${job.restart ? ` ${t("doneRestart")}` : ""}`
			: step === "updated"
				? t("updated", row.title)
				: step === "removed"
					? t("removed", row.title)
					: "";
	return (
		<SheetFrame onClose={close} title={row.title}>
			<div className={styles.sheet} data-get={step}>
				<Picture row={row} />
				<div className={styles.about}>
					<Text>{detail?.about || row.text}</Text>
					<Facts row={row} whole>
						<span className={styles.licence}>{row.licence === "" ? t("noLicence") : row.licence}</span>
						<Begun day={row.begun} />
					</Facts>
				</div>
				{over ? null : (
					<section>
						<h3 className={styles.small}>{t("canTouch")}</h3>
						<Lines lines={detail?.touches.says ?? linesOf(row.says)} />
						<p aria-live="polite" className={styles.quiet}>
							{detail === undefined ? (
								step === "reading" ? (
									t("reading")
								) : null
							) : (
								<>
									{detail.touches.gap === "" ? "" : `${detail.touches.gap} `}
									{detail.version === "" ? t("readNow") : t("readVersion", detail.version)}
								</>
							)}
						</p>
						<p className={styles.links}>
							<Link href={detail?.source ?? linkOf(row.key)} rel="noreferrer" target="_blank" variant="inherit">
								{t("source")}
							</Link>
							<Link href={pageOf(row.key)} rel="noreferrer" target="_blank" variant="inherit">
								{t("onSite")}
							</Link>
						</p>
					</section>
				)}
				{step === "has" && source !== undefined ? <Newer job={job} source={source} /> : null}
				{preview === undefined || preview.offered.length === 0 ? null : (
					<RowNote>{t("alsoOn", preview.offered.join(", "))}</RowNote>
				)}
				{preview?.warnings.map((warning) => (
					<RowNote key={warning}>{warning}</RowNote>
				))}
				{status === "" ? null : (
					<div aria-live="polite">
						<Text>{status}</Text>
						{step === "installed" ? <Text>{t("doneNext")}</Text> : null}
					</div>
				)}
				{step === "has" && source === undefined ? (
					<RowNote>{t(has === undefined ? "has" : "sameName")}</RowNote>
				) : null}
				{why === undefined ? null : <ErrorLine text={why} />}
				{(step === "has" && asking) || step === "removing" ? (
					<Removing asked={() => setAsking(false)} job={job} source={source} />
				) : (
					<Acts job={job} remove={() => setAsking(true)} source={source} />
				)}
				{over || step === "has" ? null : <p className={styles.quiet}>{t("trust")}</p>}
			</div>
		</SheetFrame>
	);
}

function Acts({
	job,
	source,
	remove: ask,
}: {
	readonly job: Getting;
	readonly source: SourceRow | undefined;
	readonly remove: () => void;
}) {
	const { t } = useMessages(messages);
	const host = useHost();
	const { row, detail, step } = job;
	const version = detail?.version ?? "";
	const mine = (hierarchy: "primary" | "secondary" | "tertiary") => (
		<Button
			hierarchy={hierarchy}
			iconStart={<AutoAwesomeIcon />}
			onClick={() => {
				closeSheet(host);
				openSheet({ kind: "remix", row });
			}}
		>
			{t("remix")}
		</Button>
	);
	if (step === "removed") return null;
	if (step === "installed" || step === "updated") return <div className={styles.acts}>{mine("primary")}</div>;
	if (step === "has" || step === "updating") {
		const newer = source !== undefined && mayUpdate(source) && job.changes?.changed === true;
		return (
			<div className={styles.acts}>
				{newer || step === "updating" ? (
					<Button
						hierarchy="primary"
						onClick={() => source && void update(host, job, source)}
						pending={step === "updating"}
					>
						{step === "updating"
							? t("updating")
							: version !== "" && version !== job.changes?.from
								? t("updateTo", version)
								: t("update")}
					</Button>
				) : null}
				{step === "updating" ? null : mine(newer ? "secondary" : "primary")}
				{source === undefined || step === "updating" ? null : (
					<Button hierarchy="tertiary" onClick={ask} semantic="negative">
						{t("remove")}
					</Button>
				)}
			</div>
		);
	}
	return (
		<div className={styles.acts}>
			{step === "stopped" ? (
				<Button hierarchy="primary" onClick={() => void getPlugin(host, row)}>
					{t("tryAgain")}
				</Button>
			) : (
				<Button
					disabled={step === "reading" || step === "checking"}
					hierarchy="primary"
					onClick={() => void install(host, job)}
					pending={step === "installing"}
				>
					{step === "installing"
						? t("installing")
						: step === "checking"
							? t("checking")
							: version === ""
								? t("install")
								: t("installVersion", version)}
				</Button>
			)}
			{step === "installing" ? null : mine("tertiary")}
		</div>
	);
}

/** What is new since the version this Pi has, and above all what the new one can touch that the old one couldn't. */
function Newer({ job, source }: { readonly job: Getting; readonly source: SourceRow }) {
	const { t } = useMessages(messages);
	const host = useHost();
	const { changes } = job;
	const at = runsAt(source);
	const wanted = changes === undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: asked once for what the sheet opened with.
	useEffect(() => {
		if (wanted) void compare(host, job, source);
	}, [wanted, at]);
	if (changes === undefined) return <Text role="status">{t("looking")}</Text>;
	if (changes === null) return <Text role="status">{t("has")}</Text>;
	if (!changes.changed) return <Text role="status">{t("hasLatest")}</Text>;
	return (
		<section aria-live="polite" className={styles.newer}>
			<Text>
				{changes.from === changes.to || changes.to === ""
					? t("newerSame")
					: t("newerVersion", changes.from, changes.to)}
			</Text>
			{changes.more.length === 0 ? (
				<Text>{t("sameTouch")}</Text>
			) : (
				<>
					<h3 className={styles.small}>{t("moreTouch")}</h3>
					<Lines lines={changes.more} />
				</>
			)}
			{mayUpdate(source) ? null : <Text className={styles.quiet}>{t("ownList")}</Text>}
		</section>
	);
}

/** When its project was begun: a very young one deserves a second look. */
function Begun({ day }: { readonly day: string }) {
	const { t } = useMessages(messages);
	const ago = agoOf(day);
	return ago === undefined ? null : <span className={styles.licence}>{t("begun", t("ago", ...ago))}</span>;
}

function Removing({
	job,
	source,
	asked,
}: {
	readonly job: Getting;
	readonly source: SourceRow | undefined;
	readonly asked: () => void;
}) {
	const { t } = useMessages(messages);
	const host = useHost();
	const busy = job.step === "removing";
	const others = source?.plugins.filter((name) => name !== job.detail?.name) ?? [];
	return (
		<section className={styles.part}>
			<Text>{t("removeAsk", job.row.title)}</Text>
			{others.length === 0 ? null : <Text>{t("removeMany", others.join(", "))}</Text>}
			<div className={styles.buttons}>
				<Button
					hierarchy="primary"
					onClick={() => source && void remove(host, job, source)}
					pending={busy}
					semantic="negative"
				>
					{t(busy ? "removing" : "remove")}
				</Button>
				<Button autoFocus disabled={busy} hierarchy="secondary" onClick={asked}>
					{t("cancel")}
				</Button>
			</div>
		</section>
	);
}

function Lines({ lines }: { readonly lines: readonly Line[] }) {
	return (
		<ul className={styles.reach}>
			{lines.map(({ sign, what, more }) => {
				const Icon = SIGNS[sign] ?? WarningIcon;
				return (
					<li key={`${sign} ${what}`}>
						<Icon />
						<span>
							{what}
							{more === "" ? null : <small>{more}</small>}
						</span>
					</li>
				);
			})}
		</ul>
	);
}

function useWhy(why: Why | undefined): string | undefined {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	if (why === undefined) return undefined;
	if ("error" in why) return errorText(why.error);
	if ("words" in why) return why.words;
	if ("npm" in why) return t("npm", why.npm);
	if ("key" in why) return t(why.key === "back" ? "putBack" : why.key);
	return t("notRunning", why.after ?? t("notStarted"));
}
