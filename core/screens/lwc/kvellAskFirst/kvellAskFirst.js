// @ts-check
/** @import { Id } from 'kvell/types' */
/**
 * Asking first before a removal, the same way everywhere (D108 keeps it: removing is the one thing
 * that still asks). One question is open at a time, in place on the line of what it removes, with
 * the removal and Keep; Keep and Escape send nothing and put focus back on the Remove pressed.
 *
 * The question is a plain value, or null when nothing is asked:
 *
 *   NOT_ASKING                     -> null
 *   ask(id, question, more?)       -> { id, question, ...more }: the question about `id`
 *   isAsked(asking, id)            -> that question is open
 *   questionFor(asking, id)        -> its words, or '' when it isn't the one asked
 *   escapeKeeps(event)             -> true (and the key is used up, so nothing else closes) when
 *                                     it is Escape: the screen then keeps, as Keep does
 *
 * Plain JavaScript with no Salesforce import.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id: Id, question: string, [more: string]: unknown }} Asking the question open
 */

/** @type {Asking | null} */
export const NOT_ASKING = null;

/**
 * @param {Id} id
 * @param {string} question
 * @param {object} [more]
 * @returns {Asking}
 */
export function ask(id, question, more = {}) {
    return { ...more, id, question };
}

/**
 * @param {Asking | null | undefined} asking
 * @param {Id} id
 * @returns {boolean}
 */
export function isAsked(asking, id) {
    // Boolean() doesn't tell the checker `asking` is there; the && does, at run time.
    return Boolean(asking) && /** @type {Asking} */ (asking).id === id;
}

/**
 * @param {Asking | null | undefined} asking
 * @param {Id} id
 * @returns {string}
 */
export function questionFor(asking, id) {
    // isAsked is true only for a question that is there (with this id).
    return isAsked(asking, id) ? /** @type {Asking} */ (asking).question : '';
}

/**
 * @param {{ key?: string, stopPropagation?: () => void, preventDefault?: () => void } | null | undefined} event
 * @returns {boolean}
 */
export function escapeKeeps(event) {
    if (event?.key !== 'Escape') return false;
    event.stopPropagation?.();
    event.preventDefault?.();
    return true;
}
