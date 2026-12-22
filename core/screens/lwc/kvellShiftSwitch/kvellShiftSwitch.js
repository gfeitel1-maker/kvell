// @ts-check
/**
 * Shift switches (D195, D203; R46): on Coverage's day, today or later, "Switch hours" lets the admin pick two
 * or three people scheduled that day and give each new hours for that day only. Each person's hours start
 * filled with the next person's usual hours (the second's for the first, the first's for the last), so a
 * whole-day trade is one click; changing the times trades some hours. Each keeps their own room and their
 * break moves with their hours (R46). One Save sends one change that one Undo takes back; the switches
 * already made that day are listed, each with Put back. The usual week is never touched, and Kvell never
 * suggests who should switch.
 *
 * The form opens as a pop-up over the board, as a room's does (D209, SHOW-622): Close, Cancel, Escape or a
 * click outside it close it with nothing saved, and focus goes back to "Switch hours". While it is open, Tab
 * and Shift+Tab stay inside it (SHOW-623).
 *
 * D253 (SHOW-620): "Switch hours" is never a line of its own: it is an icon button (two arrows trading places)
 * in the board's top-left corner, drawn by this component with `corner` set, which sends `switchhours` when
 * pressed. The one in Coverage's day line (no `corner`) holds the switches made that day and the form: the
 * frame opens it (`openSwitch()`), and when it closes, or a switch is saved or put back, it sends `switchdone`
 * so the frame puts focus back on the corner's button. The rules for when either shows are the same.
 *
 * Inputs: `data` (the center's records), `date`, `today`, `saved` { token, ok, error } (the answer to the
 * change sent), `corner`. Sends `save` { change }, `switchhours`, `switchdone`.
 * Plain JavaScript and LWC.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @import { Records, Id, DateText, TimeText, DayChange, Teacher } from 'kvell/types'
 * @import { Saves, Answer, Settled } from 'c/kvellSaveTracker'
 * @typedef {{ teacherId: Id, start: TimeText, end: TimeText }} Pick a person chosen and the hours typed for them
 * @typedef {{ key: string, people: { teacherId: Id, name: string, change: DayChange }[] }} Switch
 */
import { LightningElement, api } from 'lwc';
import { choosable, dayStatus, usualHours, usualHoursOf, onRulesBack } from 'c/kvellRules';
import { heldDay } from 'c/coverageHeld';
import { nameList } from 'c/kvellCalendarRules';
import { spoken } from 'c/kvellGrid';
import { longDate, checkTimes } from 'c/kvellDateTime';
import { NO_SAVES, send as track, settle, failedWords } from 'c/kvellSaveTracker';
import { keepTabInside, keepFocusIn } from 'c/kvellKeepFocus';

const ROWS = 3;

/** D253: "Switch hours" drawn as two arrows trading places, in kvellNav's line icon set (16 by 16, one path). */
export const SWITCH_ICON = 'M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13';

/** A new switch's key, Kvell's own: what joins its people's records. */
function newKey() {
    return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * A person's name as said.
 * @param {Records | null | undefined} data
 * @param {Id} id
 */
function nameOf(data, id) {
    return (data?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || 'Someone with no name';
}

/**
 * The people who can switch hours on `date`: active, with usual hours that day (R46), A to Z.
 * @param {Records | null | undefined} data
 * @param {DateText} date
 * @returns {{ id: Id, name: string, start: TimeText, end: TimeText }[]}
 */
export function switchable(data, date) {
    if (!data) return [];
    /** @type {{ id: Id, name: string, start: TimeText, end: TimeText }[]} */
    const out = [];
    const active = /** @type {Teacher[]} */ (data.teachers ?? []).filter((t) => choosable(t, date));
    // Everyone's usual hours from one question (T8): the rules prepare the day once, not once a teacher.
    const hours = usualHoursOf(data, active.map((t) => t.id), date);
    active.forEach((t, i) => {
        const usual = hours[i];
        if (usual) out.push({ id: t.id, name: t.name?.trim() || 'Someone with no name', start: usual.start, end: usual.end });
    });
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The switches already made on `date`: its people's new hours, by the key they share (one alone without one).
 * @param {Records | null | undefined} data
 * @param {DateText} date
 * @returns {Switch[]}
 */
export function switchesOn(data, date) {
    /** @type {Map<string, Switch>} */
    const by = new Map();
    for (const c of /** @type {DayChange[]} */ (data?.dayChanges ?? [])) {
        if (c.kind !== 'hours' || c.date !== date) continue;
        const key = c.switchKey || `record:${c.id}`;
        if (!by.has(key)) by.set(key, { key, people: [] });
        /** @type {Switch} */ (by.get(key)).people.push({ teacherId: c.teacherId, name: nameOf(data, c.teacherId), change: c });
    }
    const all = [...by.values()];
    all.forEach((s) => s.people.sort((a, b) => a.name.localeCompare(b.name)));
    return all.sort((a, b) => a.people[0].name.localeCompare(b.people[0].name));
}

/**
 * Each chosen person's hours to start with: the next person's usual hours (the first's for the last).
 * @param {{ id: Id, start: TimeText, end: TimeText }[]} chosen the people chosen, in the form's order
 * @returns {Pick[]}
 */
export function traded(chosen) {
    return chosen.map((p, i) => {
        const next = chosen[(i + 1) % chosen.length];
        return { teacherId: p.id, start: next.start, end: next.end };
    });
}

/**
 * What Save sends for the people chosen and their hours, or why not, by row. Each person whose hours
 * differ from their usual ones gets one day change of kind "hours" carrying their usual hours and the
 * switch's key; nothing is sent when no one's hours change.
 * @param {Records | null | undefined} data
 * @param {DateText} date
 * @param {Pick[]} picks
 * @param {string} key
 * @returns {{ ok: true, changes: object[] } | { ok: false, why: string, errors: Record<number, string> }}
 */
export function switchPlan(data, date, picks, key) {
    if (picks.length < 2) return { ok: false, why: 'Choose two or three people.', errors: {} };
    if (new Set(picks.map((p) => p.teacherId)).size !== picks.length) return { ok: false, why: 'Choose each person once.', errors: {} };
    const taken = new Set(switchesOn(data, date).flatMap((s) => s.people.map((p) => p.teacherId)));
    /** @type {Record<number, string>} */
    const errors = {};
    /** @type {object[]} */
    const changes = [];
    picks.forEach((p, i) => {
        const usual = usualHours(/** @type {Records} */ (data), p.teacherId, date);
        const refused = !p.start || !p.end ? 'notATime' : checkTimes(p.start, p.end);
        if (!usual) errors[i] = `${nameOf(data, p.teacherId)} isn't scheduled on ${longDate(date)}.`;
        else if (taken.has(p.teacherId)) errors[i] = `${nameOf(data, p.teacherId)} already has new hours this day. Put that switch back first.`;
        else if (refused) errors[i] = refused === 'notOnFiveMinutes' ? 'Use times on 5-minute marks.' : refused === 'endNotAfterStart' ? 'The end must be after the start.' : 'Enter a start and an end.';
        else if (p.start !== usual.start || p.end !== usual.end) {
            changes.push({ type: 'saveRecord', kind: 'dayChange', record: { teacherId: p.teacherId, date, kind: 'hours', switchKey: key, usualStart: usual.start, usualEnd: usual.end, start: p.start, end: p.end } });
        }
    });
    const first = Object.values(errors)[0];
    if (first) return { ok: false, why: first, errors };
    if (!changes.length) return { ok: false, why: 'Nothing changed: everyone keeps their usual hours.', errors: {} };
    return { ok: true, changes };
}

export default class KvellShiftSwitch extends LightningElement {
    /** @type {Records | null | undefined} */
    @api data;
    /** @type {DateText} */
    _date = '';
    /** @type {DateText} */
    @api today = '';
    /** D253: the corner's icon button only, not the day line's switches and form. */
    @api corner = false;

    icon = SWITCH_ICON;
    open = false;
    /** The people chosen, by row ('' none). */
    /** @type {Id[]} */
    who = ['', '', ''];
    /** @type {Pick[]} the hours typed, by row */
    hours = [];
    /** @type {Record<number, string>} */
    errors = {};
    why = '';
    key = '';
    /** @type {Saves} */
    saves = NO_SAVES;
    /** @type {string | null} */
    focusNext = null;
    /** @type {Answer | undefined} */
    _saved;
    /** @type {(() => boolean) | null} */
    stopRules = null;

    /** The day shown; another day starts with the form closed and nothing chosen. */
    @api
    get date() {
        return this._date;
    }
    /** @param {DateText} value */
    set date(value) {
        if (value !== this._date) this.reset();
        this._date = value;
    }

    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value */
    set saved(value) {
        this._saved = value;
        const { saves, settled } = /** @type {{ saves: Saves, settled: Settled | null }} */ (settle(this.saves, value));
        if (!settled) return;
        this.saves = saves;
        // D200: the saved line under Coverage's bar says what was done. A refusal is said in the pop-up too,
        // which covers that line (SHOW-622), and the pop-up stays, its choices kept, to try again.
        if (/** @type {Answer} */ (value).ok) {
            const was = this.open;
            this.reset();
            if (was) this.done();
        } else if (this.open) {
            this.why = failedWords("The switch wasn't saved", /** @type {Answer} */ (value).error);
            this.focusNext = '[data-action="switch-save"]';
        }
    }

    reset() {
        this.open = false;
        this.who = ['', '', ''];
        this.hours = [];
        this.errors = {};
        this.why = '';
    }

    connectedCallback() {
        // The rules may still be loading: drawn again once they are back.
        this.stopRules = onRulesBack(() => {
            this.who = [...this.who];
        });
        // Heard on the window, so a key still reaches the pop-up when focus has dropped out of it (SHOW-623).
        window.addEventListener('keydown', this.onKey);
        window.addEventListener('focusin', this.onFocusIn);
    }

    disconnectedCallback() {
        this.stopRules?.();
        window.removeEventListener('keydown', this.onKey);
        window.removeEventListener('focusin', this.onFocusIn);
    }

    /** @param {KeyboardEvent} event */
    onKey = (event) => this.keydown(event);

    /**
     * SHOW-623: a Tab the browser took out of the open form, behind the scrim, comes straight back.
     * @param {FocusEvent} event
     */
    onFocusIn = (event) => {
        if (!this.open) return;
        const root = /** @type {ShadowRoot} */ (/** @type {unknown} */ (this.template));
        keepFocusIn(event, /** @type {HTMLElement | null} */ (root.querySelector('[role="dialog"]')));
    };

    renderedCallback() {
        if (!this.focusNext) return;
        const el = /** @type {HTMLElement | null} */ (/** @type {ParentNode} */ (/** @type {unknown} */ (this.template)).querySelector(this.focusNext));
        this.focusNext = null;
        el?.focus();
    }

    /** Shown on a day the center opens, today or later, whose plan can be worked out (ACT-2). */
    get shown() {
        if (!this.data || !this.date || !this.today || this.date < this.today) return false;
        const held = heldDay(this.data, this.date);
        return held.status === 'planned' && !!held.plan && dayStatus(held.plan) === 'open';
    }

    /** D253: the corner's icon button, on a day it applies to. */
    get showsButton() {
        return this.corner && this.shown;
    }

    /** The day line's switches and form, on a day it applies to. */
    get showsLine() {
        return !this.corner && this.shown;
    }

    /** D253: the corner's button pressed: the frame opens the day line's form. */
    askToOpen() {
        this.dispatchEvent(new CustomEvent('switchhours'));
    }

    /** D253: the form opened by the frame, from the corner's button. */
    @api
    openSwitch() {
        if (this.shown) this.openForm();
    }

    /** D253: the corner's button takes focus (the frame asks, after the form closes). */
    @api
    focusButton() {
        /** @type {HTMLElement | null} */ (/** @type {ParentNode} */ (/** @type {unknown} */ (this.template)).querySelector('[data-action="switch-hours"]'))?.focus();
    }

    /** The form closed, or a switch saved or put back: the frame puts focus back on the corner's button (D253). */
    done() {
        this.dispatchEvent(new CustomEvent('switchdone', { bubbles: true }));
    }

    get title() {
        return `Switch hours on ${longDate(this.date)}, for this day only`;
    }

    /** Each switch made that day, said in a line, with its Put back. */
    get switches() {
        return switchesOn(this.data, this.date).map((s) => ({
            key: s.key,
            // A record whose times can't be read is still listed, so it can be put back.
            line: `Hours switched for this day: ${nameList(s.people.map((p) => `${p.name} ${p.change.start && p.change.end && !checkTimes(p.change.start, p.change.end) ? spoken(p.change.start, p.change.end) : '(times that can\'t be read)'}`))}.`,
            backLabel: `Put back the hours of ${nameList(s.people.map((p) => p.name))}`
        }));
    }

    /** Whether any switch was made that day: the lines are one group, named, beside "Switch hours". */
    get hasSwitches() {
        return this.switches.length > 0;
    }

    get people() {
        return switchable(this.data, this.date);
    }

    get rows() {
        const people = this.people;
        return Array.from({ length: ROWS }, (_, i) => {
            const id = this.who[i];
            const person = people.find((p) => p.id === id);
            const typed = this.hours.find((h) => h.teacherId === id);
            const error = this.errors[i] ?? '';
            return {
                key: `row-${i}`,
                row: String(i),
                label: i < 2 ? `Person ${i + 1}` : 'Person 3 (if any)',
                options: [
                    { value: '', label: i < 2 ? 'Choose someone' : 'No one', selected: !id },
                    ...people.map((p) => ({ value: p.id, label: p.name, selected: p.id === id }))
                ],
                chosen: !!person,
                usual: person ? `Usually ${spoken(person.start, person.end)}` : '',
                start: typed?.start ?? '',
                end: typed?.end ?? '',
                error,
                errorId: error ? `switch-error-${i}` : null,
                invalid: error ? 'true' : 'false'
            };
        });
    }

    get sending() {
        return this.saves.waiting.length > 0;
    }

    openForm() {
        if (!this.open) {
            this.key = newKey();
            this.focusNext = '[data-switch-field="who"]';
        }
        this.open = true;
    }

    cancel() {
        this.reset();
        this.done();
    }

    /**
     * While the form is open, wherever focus is: Escape closes it with nothing saved; Tab and Shift+Tab
     * stay inside it, focus outside it brought back in (SHOW-623).
     * @param {KeyboardEvent} event
     */
    keydown(event) {
        if (!this.open) return;
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.cancel();
            return;
        }
        const root = /** @type {ShadowRoot} */ (/** @type {unknown} */ (this.template));
        keepTabInside(event, /** @type {HTMLElement | null} */ (root.querySelector('[role="dialog"]')), root.activeElement);
    }

    /**
     * A person chosen: everyone's hours start again as the trade (each the next person's usual hours).
     * @param {{ target: { dataset: { row: string }, value: string } }} event
     */
    choose(event) {
        const who = [...this.who];
        who[Number(event.target.dataset.row)] = event.target.value;
        this.who = who;
        const people = this.people;
        const chosen = who.map((id) => people.find((p) => p.id === id)).filter((p) => !!p);
        this.hours = chosen.length > 1 ? traded(/** @type {{ id: Id, start: TimeText, end: TimeText }[]} */ (chosen)) : [];
        this.errors = {};
        this.why = '';
    }

    /**
     * A time typed for one person.
     * @param {{ target: { dataset: { row: string, switchField: 'start' | 'end' }, value: string } }} event
     */
    edit(event) {
        const id = this.who[Number(event.target.dataset.row)];
        const field = event.target.dataset.switchField;
        const had = this.hours.find((h) => h.teacherId === id) ?? { teacherId: id, start: '', end: '' };
        this.hours = [...this.hours.filter((h) => h.teacherId !== id), { ...had, [field]: event.target.value }];
        this.errors = {};
        this.why = '';
    }

    save() {
        const picks = this.who.filter(Boolean).map((id) => this.hours.find((h) => h.teacherId === id) ?? { teacherId: id, start: '', end: '' });
        const planned = switchPlan(this.data, this.date, picks, this.key);
        if (!planned.ok) {
            // Errors are by the order of the people chosen; the rows may have a gap.
            const rowOf = this.who.map((id, i) => (id ? i : -1)).filter((i) => i >= 0);
            this.errors = Object.fromEntries(Object.entries(planned.errors).map(([k, v]) => [rowOf[Number(k)], v]));
            this.why = Object.keys(planned.errors).length ? '' : planned.why;
            const first = Object.keys(this.errors)[0];
            this.focusNext = first !== undefined ? `[data-switch-field="start"][data-row="${first}"]` : '[data-switch-field="who"]';
            return;
        }
        // Named in the history: the people whose hours change, as Put back names them.
        const names = planned.changes.map((c) => nameOf(this.data, /** @type {{ record: { teacherId: Id } }} */ (c).record.teacherId));
        const out = track(this.saves, { type: 'saveRecords', how: 'shiftSwitch', date: this.date, names, changes: planned.changes }, {}, 'shift-switch');
        this.saves = out.saves;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    /**
     * Put back: a switch's records removed, as one change.
     * @param {{ currentTarget: { dataset: { key: string } } }} event
     */
    putBack(event) {
        const found = switchesOn(this.data, this.date).find((s) => s.key === event.currentTarget.dataset.key);
        if (!found) return;
        const changes = found.people.map((p) => ({ type: 'removeRecord', kind: 'dayChange', id: p.change.id }));
        const out = track(this.saves, { type: 'saveRecords', how: 'shiftSwitchRemoved', date: this.date, names: found.people.map((p) => p.name), changes }, {}, 'shift-switch');
        this.saves = out.saves;
        this.done();
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }
}
