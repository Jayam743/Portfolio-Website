// Pure helpers for sync-projects.mjs.
// The JSON schema counts code points, not UTF-16 code units.
export const strLen = (s) => [...s].length;
export const isStr = (v, min, max) => typeof v === "string" && strLen(v) >= min && strLen(v) <= max;
