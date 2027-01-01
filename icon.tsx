// The app's picture on Home, a plug on its pixel grid; and a star.

import type { PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";

export const GLYPH: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 1, "coral"],
		[0, 3, "coral"],
		[1, 1, "coral"],
		[1, 3, "coral"],
		[2, 0, "blue"],
		[2, 1, "blue"],
		[2, 2, "blue"],
		[2, 3, "blue"],
		[2, 4, "blue"],
		[3, 1, "blue"],
		[3, 2, "blue"],
		[3, 3, "blue"],
		[4, 2, "yellow"],
	],
};

/** A microphone, as Pi's own icons are drawn: Pi lends plugins none. */
export function MicrophoneIcon() {
	return (
		<svg width="1em" height="1em" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path d="M12 14a3 3 0 0 1-3-3V5a3 3 0 0 1 6 0v6a3 3 0 0 1-3 3Zm-1 7v-3.1A7 7 0 0 1 5 11h2a5 5 0 0 0 10 0h2a7 7 0 0 1-6 6.900V21z" />
		</svg>
	);
}

/** A star, for how many people starred a plugin. */
export function StarIcon() {
	return (
		<svg width="1em" height="1em" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path d="m12 2.5 2.9 6.2 6.8.8-5 4.7 1.3 6.7-6-3.3-6 3.3 1.3-6.7-5-4.7 6.8-.8z" />
		</svg>
	);
}
