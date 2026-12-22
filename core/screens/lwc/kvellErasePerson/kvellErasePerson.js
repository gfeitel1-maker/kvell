// @ts-check
/** @import { Records, Id, DateText, Teacher } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { word } from 'c/kvellWords';
import { escapeKeeps } from 'c/kvellAskFirst';

let tokens = 0; // each erasure's own token, so only the answer to it settles it

/** DATA-67: what an erased person is called everywhere (the door names them so). */
export const FORMER = 'Former teacher';
/** TEACH-669: what Kvell can't reach, the copies its host keeps; part-neutral, since the screens name no part (SHOW-800). */
const HOST_COPIES = 'the copies its host keeps for a while (backups kept by whoever runs Kvell)';

/**
 * HIST-25: a person's name as the door compares it: spaces squeezed, letter case ignored (memoryDoor's sameName).
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export const sameName = (a, b) => String(a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * HIST-25, TEACH-668: what stands in the way of erasing `t` on `today` (the location's clock), in the door's own
 * words and order, without its "Nothing was erased.": still active, then what is planned for them from today on
 * (covers, their own or standing in for them; usual blocks and meeting places not ended; open time-off requests;
 * one-day changes), each kind counted when more than one. Empty when nothing is in the way. The records held are
 * only a window of dates, so the door may still find a cover further on, and its refusal says so.
 * @param {Records} data
 * @param {Teacher} t
 * @param {DateText} today
 * @returns {string[]}
 */
export function inTheWay(data, t, today) {
    const name = t.name?.trim() || 'This person';
    const out = [];
    if (t.active !== false && !(t.inactiveFrom && t.inactiveFrom <= today)) out.push(`${name} is still active. Make them inactive first.`);
    /** @type {(r: { effectiveUntil?: DateText | null }) => boolean} */
    const upTo = (r) => !r.effectiveUntil || r.effectiveUntil >= today;
    const found = /** @type {[number, string, string][]} */ ([
        [(data.covers ?? []).filter((c) => (c.teacherId === t.id || c.standsInFor === t.id) && c.date >= today).length, 'a cover from today on', 'covers from today on'],
        [(data.usualBlocks ?? []).filter((b) => b.teacherId === t.id && upTo(b)).length, 'a usual schedule block', 'usual schedule blocks'],
        [(data.requests ?? []).filter((r) => r.teacherId === t.id && r.status === 'new').length, 'an open time-off request', 'open time-off requests'],
        [(data.meetings ?? []).filter((m) => m.teacherId === t.id && upTo(m)).length, 'a meeting place', 'meeting places'],
        [(data.dayChanges ?? []).filter((d) => d.teacherId === t.id && d.date >= today).length, 'a one-day change', 'one-day changes']
    ])
        .filter(([n]) => n > 0)
        .map(([n, one, many]) => (n === 1 ? one : `${n} ${many}`));
    if (found.length) out.push(`${name} still has ${found.length < 2 ? found[0] : `${found.slice(0, -1).join(', ')} and ${found.at(-1)}`}. Take those off first.`);
    return out;
}

/**
 * TEACH-669, HIST-30: said before the overseer can go on when the name will be left in other people's text: another
 * teacher of the location has the same full name, or the name is one word. Empty otherwise.
 * @param {Records} data
 * @param {Teacher} t
 * @returns {string}
 */
export function nameLeft(data, t) {
    if ((data.teachers ?? []).some((o) => o.id !== t.id && sameName(o.name, t.name))) return "Another teacher here has the same name, so it will be left in other people's messages and notes.";
    if (String(t.name ?? '').trim().split(/\s+/).length < 2) return "This name is one word, so it will be left in other people's messages and notes.";
    return '';
}

/**
 * "Erase this person" (TEACH-668, TEACH-669, D282, D291): the last section of a teacher's card, shown by the card only
 * for someone who may erase (`canErase`, ACCESS-52). For someone still active or with anything planned from today on
 * it says what is in the way and offers nothing; for someone erased, that their details were erased. Otherwise its
 * button opens the shared question box (kv-ask) with the warning: what goes, what stays, what Kvell can't reach,
 * "This can't be undone.", the hours for payroll first, a notice when their name will be left in other people's text,
 * and the person's name to type; the erasure is sent once, with a token, only when the name typed matches (as the
 * door compares it), "Erasing…" said until the answer to that token, then the door's own words. Keep and Escape
 * send nothing.
 *
 * Inputs: `data` (the records held), `teacherId`, `today` (the location's own today), `saved` { token, ok, error, said }.
 * Events: `erase` { change: { type: 'erase', teacherId, name, token } }, which the card sends on as a change.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ token?: unknown, ok?: boolean, error?: unknown, said?: unknown }} Saved the answer to an erasure sent
 */
export default class KvellErasePerson extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {Id | undefined} */
    @api teacherId;
    /** @type {DateText | undefined} */
    @api today;
    asking = false;
    typed = '';
    /** @type {string | null} the erasure sent, waiting for its answer */
    token = null;
    /** What the last erasure's answer said, or "Erasing…" while it waits. */
    status = '';
    /** @type {string | null} what takes focus once drawn */
    focusAfter = null;
    /** @type {Saved | undefined} */
    _saved;

    /** @type {Saved | undefined} */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (!value?.token || value.token !== this.token) return;
        this.token = null;
        // TEACH-669: the door's answer in its words; a refusal leaves everything as it was, the question still open.
        this.status = value.ok ? String(value.said || "Erased a person's details.") : String(value.error || "That person's details weren't erased. Nothing was erased.");
        if (value.ok) {
            this.asking = false;
            this.typed = '';
        }
    }

    /** @returns {Teacher | undefined} */
    get teacher() {
        return (this.data?.teachers ?? []).find((t) => t.id === this.teacherId);
    }

    get erased() {
        return Boolean(this.teacher?.erased);
    }

    /** What is in the way, each a line; nothing while erased (said apart) or with no day to judge from. */
    get blocks() {
        const t = this.teacher;
        if (!t || t.erased || !this.today || !this.data) return [];
        return inTheWay(this.data, t, this.today).map((text, i) => ({ key: String(i), text }));
    }

    get hasBlocks() {
        return this.blocks.length > 0;
    }

    /** Offered only for someone not erased with nothing in the way (or while an erasure of them still waits). */
    get offered() {
        return Boolean(this.teacher) && !this.erased && (!this.hasBlocks || this.sent);
    }

    get name() {
        return this.teacher?.name?.trim() || '';
    }

    get expanded() {
        return String(this.asking);
    }

    get sent() {
        return this.token !== null;
    }

    get goes() {
        return `Erasing takes away ${this.name}'s name, email, mobile and ID number, the reasons for their time out, what they wrote in requests and the messages to them, and their name in the history, messages and notes.`;
    }

    get stays() {
        return `Their schedule, covers and time out dates stay, so past weeks and ratios still add up, shown as "${FORMER}".`;
    }

    get unreached() {
        return `Kvell can't reach Kvell files, spreadsheets and pages already downloaded or printed, which bring the person back when opened, messages already sent, or ${HOST_COPIES}.`;
    }

    /** TEACH-669: the hours for payroll first, where the center works them out (Time off's Hours, LEAVE-500). */
    get hoursFirst() {
        return this.data?.center?.payrollHours
            ? 'Download the hours for payroll first (Time off, Hours), in case they must be kept.'
            : `Keep whatever your ${word('center', this.data?.words)} must keep for payroll first.`;
    }

    get notice() {
        const t = this.teacher;
        return t && this.data ? nameLeft(this.data, t) : '';
    }

    get typeLabel() {
        return `Type ${this.name} to erase their details`;
    }

    get yesLabel() {
        return `Erase ${this.name}'s details`;
    }

    /** TEACH-669: unavailable until the name typed matches, ignoring letter case and extra spaces, and while one waits. */
    get yesDisabled() {
        return this.sent || !sameName(this.typed, this.teacher?.name);
    }

    start() {
        this.asking = true;
        this.status = '';
        this.focusAfter = '[data-field="erase-name"]';
    }

    keep() {
        if (this.sent) return;
        this.asking = false;
        this.typed = '';
        this.focusAfter = '[data-action="erase"]';
    }

    /** @param {KeyboardEvent} event */
    keys(event) {
        if (!this.sent && escapeKeeps(event)) this.keep();
    }

    /** @param {{ target: { value: string } }} event */
    type(event) {
        this.typed = event.target.value;
    }

    /** TEACH-669, HIST-25: sent once, with a token; Enter in the name does the same. */
    erase() {
        if (this.yesDisabled) return;
        this.token = `erase-${++tokens}`;
        this.status = 'Erasing…';
        this.dispatchEvent(new CustomEvent('erase', { detail: { change: { type: 'erase', teacherId: this.teacherId, name: this.typed, token: this.token } } }));
    }

    /** @param {KeyboardEvent} event */
    nameKey(event) {
        if (event.key === 'Enter') this.erase();
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        // A screen with its own shadow root (not light DOM), so it has a template.
        const root = /** @type {NonNullable<typeof this.template>} */ (this.template);
        const target = /** @type {HTMLElement | null} */ (root.querySelector(this.focusAfter));
        this.focusAfter = null;
        if (target) target.focus();
    }
}
