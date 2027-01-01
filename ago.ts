// How long ago something was, in the largest unit that fits; a day without an hour counts in days.

export type Ago = [amount: number, unit: "minute" | "hour" | "day" | "month" | "year"];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export function agoOf(when: string, now = Date.now()): Ago | undefined {
	const at = Date.parse(when);
	if (Number.isNaN(at)) return undefined;
	const passed = Math.max(0, now - at);
	const days = Math.floor(passed / DAY);
	if (days >= 365) return [Math.floor(days / 365), "year"];
	if (days >= 60) return [Math.floor(days / 30), "month"];
	if (days >= 1 || !when.includes("T")) return [days, "day"];
	const minutes = Math.floor(passed / MINUTE);
	return minutes >= 60 ? [Math.floor(minutes / 60), "hour"] : [minutes, "minute"];
}
