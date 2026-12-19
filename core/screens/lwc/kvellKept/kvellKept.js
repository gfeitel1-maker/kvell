// @ts-check
/**
 * What this browser keeps for Kvell between visits (D206: the rail folded and its width, SHOW-602): a small
 * value under a key, read back the next time. Where the browser's storage can't be used (Salesforce's
 * Locker, a private window) nothing is kept and nothing is read, so the caller falls back to its default.
 * The trial site (D202, CLOUD-581) keeps nothing at all: its build swaps this file for one that never
 * touches storage (cloudflare/trial/kept.js).
 */

/**
 * The value kept under `key`, or null when there is none or it can't be read.
 * @param {string} key
 * @returns {unknown}
 */
export function recall(key) {
    try {
        return JSON.parse(window.localStorage.getItem(key) ?? 'null');
    } catch {
        return null;
    }
}

/**
 * Keeps `value` under `key`; where it can't be kept, it lasts for this page only (the caller holds it).
 * @param {string} key
 * @param {unknown} value
 */
export function keep(key, value) {
    try {
        window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // Kept for this page only.
    }
}
