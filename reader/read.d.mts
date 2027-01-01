// What of the site's reader this plugin uses. The two .mjs files beside it are the site's own (live/reach in RoamHub), taken
// over, so that the site and the app say the same of a plugin: change them there.

export declare const wanted: (path: string) => boolean;

/** What a plugin's code can touch. */
export type Read = {
	reach: string[];
	hosts?: string[];
	more?: string[];
	/** Where each was seen, as file:line. */
	at: Record<string, string>;
};

export declare class Project {
	constructor(project: {
		/** The text of every file that is wanted and can be read, by its path. */
		files: Map<string, string>;
		sizes: Map<string, number>;
		links: Map<string, string>;
	});
}

/** What the plugin in `folder` ("" at the top) can touch; undefined when there is no code to read. */
export declare function reach(project: Project, folder: string): Read | undefined;
