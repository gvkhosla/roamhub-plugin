import type { Read } from "./read.mjs";

/** What was found, in words: [sign, what it does, more]. */
export declare function lines(read: Read): (readonly [sign: string, what: string, more?: string])[];
/** What could not be read, in a sentence; empty when everything could. */
export declare const gaps: (read: Read) => string;
