/**
 * Where a person's full name is written in text (HIST-30): what an erasure takes out, and what a position's title may not hold.
 * memoryDoor asks it for both, and the move (moveAccess.ts) for its titles, so all three find the same names. Rust
 * (core/engine/access/src/names.rs) and Apex (KvellErase) find them alike, held to the doors' and the move's shared cases.
 */

/** The spaces between a name's words, and those trimmed from either end of an ID number, the same in every keeper (not JavaScript's whole trim set: no U+FEFF). */
export const SPACE = '[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
/** Text as a pattern that finds only itself. */
export const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** HIST-30: the apostrophes that count alike: straight ('), and curly (U+2018, U+2019). */
const APOSTROPHES = "'\u2018\u2019";
/** The character (a whole code point) at `i` in `s`, or undefined past its end. */
export const pointAt = (s: string, i: number): string | undefined => (i >= 0 && i < s.length ? String.fromCodePoint(s.codePointAt(i)!) : undefined);
/** The character (a whole code point) ending just before `i` in `s`, or undefined at its start. */
export function pointBefore(s: string, i: number): string | undefined {
    if (i <= 0) return undefined;
    const low = s.charCodeAt(i - 1);
    const high = i >= 2 ? s.charCodeAt(i - 2) : 0;
    return low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? s.slice(i - 2, i) : s[i - 1];
}
/** HIST-30: a letter, a digit or a mark joined to a letter: what makes a word longer. */
export const wordy = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}\p{M}]/u.test(ch);
const apostrophe = (ch: string | undefined): boolean => ch !== undefined && APOSTROPHES.includes(ch);
/** HIST-30: the words of a name, split at any spaces (SPACE). */
export const nameWords = (name: unknown): string[] => String(name ?? '').split(new RegExp(`${SPACE}+`)).filter(Boolean);
/** HIST-30: a name as a pattern: its words with any spaces between them, any kind of apostrophe, letter case ignored. */
const namePattern = (words: string[]): RegExp => new RegExp(words.map((w) => escaped(w).replace(/['\u2018\u2019]/g, "['\\u2018\\u2019]")).join(`${SPACE}+`), 'giu');
/**
 * HIST-30: whether a name found at text[start, end) stands whole: no letter, digit or hyphen touches either end, nor an
 * apostrophe that joins it to a letter ("O'Kim Sample", "Kim Sample'son" are other names); "'s" or a bare apostrophe
 * after it is its possessive ("Kim Sample's", "Kim Sample'"), and quotes about it ('Kim Sample') don't join.
 */
function standsWhole(text: string, start: number, end: number): boolean {
    const before = pointBefore(text, start);
    if (wordy(before) || before === '-') return false;
    if (apostrophe(before) && wordy(pointBefore(text, start - 1))) return false;
    const after = pointAt(text, end);
    if (wordy(after) || after === '-') return false;
    const next = pointAt(text, end + 1);
    if (!apostrophe(after) || !wordy(next)) return true;
    return (next === 's' || next === 'S') && !wordy(pointAt(text, end + 2)) && pointAt(text, end + 2) !== '-';
}
/** HIST-30: where `name` stands whole in `text`, as [start, end) pairs, first to last. */
export function wholeNameAt(text: unknown, name: unknown): [number, number][] {
    const found: [number, number][] = [];
    const words = nameWords(name);
    if (typeof text !== 'string' || !words.length) return found;
    const pattern = namePattern(words);
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
        if (standsWhole(text, m.index, m.index + m[0].length)) found.push([m.index, m.index + m[0].length]);
        else pattern.lastIndex = m.index + (text.codePointAt(m.index)! > 0xffff ? 2 : 1); // a whole one may start inside one that wasn't
    }
    return found;
}
/** Whether `text` holds any of these names whole, of those with two words or more: a position's title may not. */
export const namesSomeone = (text: unknown, names: unknown[]): boolean => names.some((name) => nameWords(name).length > 1 && wholeNameAt(text, name).length > 0);

/** Whether any text in `x` holds half a character or U+FFFD, which not every keeper keeps alike. */
export const halfText = (x: unknown): boolean =>
    typeof x === 'string' ? /[\uD800-\uDFFF\uFFFD]/u.test(x) : typeof x === 'object' && x !== null && Object.entries(x).flat().some(halfText);
