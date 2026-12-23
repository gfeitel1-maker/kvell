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
 * Plain TypeScript with no Salesforce import.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

import type { Id } from 'kvell/types';

/** the question open */
export type Asking = { id: Id, question: string, [more: string]: unknown };

export const NOT_ASKING: Asking | null = null;

export function ask(id: Id, question: string, more: object = {}): Asking {
    return { ...more, id, question };
}

export function isAsked(asking: Asking | null | undefined, id: Id): boolean {
    // Boolean() doesn't tell the checker `asking` is there; the && does, at run time.
    return Boolean(asking) && (asking as Asking).id === id;
}

export function questionFor(asking: Asking | null | undefined, id: Id): string {
    // isAsked is true only for a question that is there (with this id).
    return isAsked(asking, id) ? (asking as Asking).question : '';
}

export function escapeKeeps(event: { key?: string, stopPropagation?: () => void, preventDefault?: () => void } | null | undefined): boolean {
    if (event?.key !== 'Escape') return false;
    event.stopPropagation?.();
    event.preventDefault?.();
    return true;
}
