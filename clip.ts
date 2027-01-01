// A short clip of the screen, recorded by the browser. It stays in the page until the person saves it. Outside React:
// the person closes the sheet to show the remix while it records.

import { useSyncExternalStore } from "react";
import { signal } from "./hold.ts";

export const CLIP_SECONDS = 30;
const TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"];

export type Clip =
	| { readonly kind: "none" }
	/** `remix`: whose clip it is. */
	| { readonly kind: "recording"; readonly remix: string; readonly ends: number }
	| { readonly kind: "done"; readonly remix: string; readonly url: string; readonly file: string }
	| { readonly kind: "failed"; readonly remix: string };

let clip: Clip = { kind: "none" };
let recorder: MediaRecorder | undefined;
const changes = signal();

function set(next: Clip): void {
	if (clip.kind === "done") URL.revokeObjectURL(clip.url);
	clip = next;
	changes.changed();
}

export const useClip = (): Clip => useSyncExternalStore(changes.subscribe, () => clip);

export function canRecord(): boolean {
	return typeof navigator.mediaDevices?.getDisplayMedia === "function" && typeof MediaRecorder === "function";
}

/** The kind of video to record: mp4, which X takes, where the browser can. */
export function videoType(supported: (type: string) => boolean): string | undefined {
	return TYPES.find(supported);
}

/** Asks what to record and records it; `ended` once it is over, however it ends. */
export async function record(remix: string, ended: () => void): Promise<void> {
	let stream: MediaStream;
	try {
		stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
	} catch (error) {
		// "No" to the browser's question is an answer, not a failure.
		if (!(error instanceof DOMException && error.name === "NotAllowedError")) set({ kind: "failed", remix });
		return;
	}
	const stopTracks = () => {
		for (const track of stream.getTracks()) track.stop();
	};
	try {
		const mimeType = videoType((type) => MediaRecorder.isTypeSupported(type));
		const recording = new MediaRecorder(stream, mimeType === undefined ? {} : { mimeType });
		const parts: Blob[] = [];
		recording.ondataavailable = ({ data }) => void parts.push(data);
		const timer = setTimeout(stop, CLIP_SECONDS * 1000);
		recording.onstop = () => {
			clearTimeout(timer);
			stopTracks();
			recorder = undefined;
			const video = new Blob(parts, { type: recording.mimeType });
			const kind = recording.mimeType.startsWith("video/mp4") ? "mp4" : "webm";
			set(
				video.size === 0
					? { kind: "failed", remix }
					: { kind: "done", remix, url: URL.createObjectURL(video), file: `${remix}.${kind}` },
			);
			ended();
		};
		// The browser's own Stop sharing.
		for (const track of stream.getVideoTracks()) track.addEventListener("ended", stop);
		recording.start();
		recorder = recording;
		set({ kind: "recording", remix, ends: Date.now() + CLIP_SECONDS * 1000 });
	} catch {
		stopTracks();
		set({ kind: "failed", remix });
	}
}

export function stop(): void {
	if (recorder?.state === "recording") recorder.stop();
}
