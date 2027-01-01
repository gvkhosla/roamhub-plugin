// Where in the app the person is, in the address: the first page, one of the lists, or what they have.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { ListName } from "./contract.ts";

export type Place =
	| { readonly at: "start" }
	| { readonly at: "yours" }
	| { readonly at: "list"; readonly list: ListName };

const PLAIN = ["trending", "new", "popular"] as const;
const NAMED = ["collection", "kind"] as const;
const SLUG = /^[\p{L}\p{N}-]{1,100}$/u;

export const PlaceRoute: RouteShape<Place> = {
	parse: (segments) => {
		const [first, second, ...more] = segments;
		if (first === undefined) return { value: { at: "start" }, inner: [] };
		if (more.length > 0) return undefined;
		if (second === undefined) {
			if (first === "yours") return { value: { at: "yours" }, inner: [] };
			const of = PLAIN.find((each) => each === first);
			return of && { value: { at: "list", list: { of, name: "" } }, inner: [] };
		}
		const of = NAMED.find((each) => each === first);
		return of && SLUG.test(second) ? { value: { at: "list", list: { of, name: second } }, inner: [] } : undefined;
	},
	format: (place) =>
		place.at === "start"
			? []
			: place.at === "yours"
				? ["yours"]
				: place.list.name === ""
					? [place.list.of]
					: [place.list.of, place.list.name],
};
