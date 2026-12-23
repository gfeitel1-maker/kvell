// @ts-check
/**
 * Breaks on a day that closes early (D198, D201; R43): Coverage offers "Change breaks for this day" on a
 * day a special day closes early (the whole center or chosen rooms), today or later. It lists the day's
 * usual breaks one line per usual time, everyone who has that break named on it; the admin sets new
 * times or Skip once per line, and one Save sends a one-day change (thread 2) for each person on a line
 * the admin changed, as one change that one Undo takes back; a line not touched sends nothing, so
 * someone's own one-day change on it stays. The usual week is never touched, and Kvell never
 * suggests a time.
 *
 * The form opens as a pop-up over the board, as "Switch hours" does (SHOW-293, SHOW-622): Close, Cancel,
 * Escape or a click outside it close it with nothing saved, focus going back to its button, and Tab and
 * Shift+Tab stay inside it while it is open (SHOW-623).
 *
 * Inputs: `data` (the center's records), `date`, `today`, `saved` { token, ok, error } (the answer to the
 * change sent). Sends `save` { change }.
 * Plain JavaScript and LWC.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @import { Records, Id, DateText, TimeText, UsualBlock, DayChange, SpecialDay } from 'kvell/types'
 * @import { Saves, Answer, Settled } from 'c/kvellSaveTracker'
 * @typedef {{ start: TimeText, end: TimeText, skip: boolean, error: string }} LineForm
 * @typedef {{ key: string, usualStart: TimeText, usualEnd: TimeText, people: { teacherId: Id, name: string, dayChange: DayChange | null }[] }} Line
 */
import { LightningElement, api } from 'lwc';
import { choosable, blockAppliesOn, specialDaysOn, usualRoomBlocks, onRulesBack } from 'c/kvellRules';
import { specialDayLine, nameList } from 'c/kvellCalendarRules';
import { spoken } from 'c/kvellGrid';
import { plural, Plural } from 'c/kvellWords';
import { longDate, checkTimes, toMinutes } from 'c/kvellDateTime';
import { NO_SAVES, send as track, settle, failedWords } from 'c/kvellSaveTracker';
import { keepTabInside, keepFocusIn } from 'c/kvellKeepFocus';

/**
 * The special days on `date` that close early, for the whole center or chosen rooms.
 * @param {Records | null | undefined} data
 * @param {DateText} date
 * @returns {SpecialDay[]}
 */
export function closesEarly(data, date) {
    return /** @type {SpecialDay[]} */ (specialDaysOn(data?.center?.specialDays ?? [], date) ?? []).filter((d) => !d.closed && !!d.closeTime);
}

/**
 * Who the early closure touches: everyone when the whole center closes early; when only chosen rooms
 * do, the people whose usual day puts them in one of those rooms. Null is everyone.
 * @param {Records | null | undefined} data
 * @param {DateText} date
 * @returns {Set<Id> | null}
 */
function touched(data, date) {
    const days = closesEarly(data, date);
    if (days.some((d) => !(d.roomIds ?? []).length)) return null;
    const rooms = new Set(days.flatMap((d) => d.roomIds ?? []));
    return new Set(usualRoomBlocks(/** @type {Records} */ (data), date).filter((b) => rooms.has(b.roomId)).map((b) => b.teacherId));
}

/**
 * The day's usual breaks, one line per usual time, earliest first; each line's people A to Z, with the
 * one-day change already saved for their break, if any. Planning time isn't a break (D198 says breaks).
 * For an early closure of chosen rooms only, only the people in those rooms that day.
 * @param {Records | null | undefined} data
 * @param {DateText} date
 * @returns {Line[]}
 */
export function breakLines(data, date) {
    /** @type {Map<string, Line>} */
    const lines = new Map();
    const who = touched(data, date);
    for (const t of data?.teachers ?? []) {
        if (!choosable(t, date) || (who && !who.has(t.id))) continue;
        const blocks = /** @type {UsualBlock[]} */ (data?.usualBlocks ?? []).filter((b) => b.teacherId === t.id && b.kind === 'break' && blockAppliesOn(b, date, data?.center) && !checkTimes(b.start, b.end));
        for (const b of blocks) {
            const key = `${b.start}-${b.end}`;
            if (!lines.has(key)) lines.set(key, { key, usualStart: b.start, usualEnd: b.end, people: [] });
            const line = /** @type {Line} */ (lines.get(key));
            if (line.people.some((p) => p.teacherId === t.id)) continue;
            const dayChange = /** @type {DayChange[]} */ (data?.dayChanges ?? []).find((c) => c.teacherId === t.id && c.date === date && c.kind === 'break' && c.usualStart === b.start && c.usualEnd === b.end) ?? null;
            line.people.push({ teacherId: t.id, name: t.name?.trim() || 'Someone with no name', dayChange });
        }
    }
    const all = [...lines.values()].sort((a, b) => toMinutes(a.usualStart) - toMinutes(b.usualStart) || toMinutes(a.usualEnd) - toMinutes(b.usualEnd));
    all.forEach((l) => l.people.sort((a, b) => a.name.localeCompare(b.name)));
    return all;
}

/**
 * What one line's form starts as: the day's times when everyone on it already has the same one-day
 * change, else the usual times.
 * @param {Line} line
 * @returns {LineForm}
 */
function startForm(line) {
    const changes = line.people.map((p) => p.dayChange);
    const first = changes[0];
    const same = first && changes.every((c) => c && c.start === first.start && c.end === first.end);
    if (same && first) return first.start && first.end ? { start: first.start, end: first.end, skip: false, error: '' } : { start: line.usualStart, end: line.usualEnd, skip: true, error: '' };
    return { start: line.usualStart, end: line.usualEnd, skip: false, error: '' };
}

/**
 * The one-day changes a line's form asks for: one per person whose break it changes, a change put back
 * to usual removed, nothing for one already as asked.
 * @param {Line} line
 * @param {LineForm} form
 * @param {DateText} date
 * @returns {object[]}
 */
export function lineChanges(line, form, date) {
    const usual = !form.skip && form.start === line.usualStart && form.end === line.usualEnd;
    const start = form.skip ? null : form.start;
    const end = form.skip ? null : form.end;
    /** @type {object[]} */
    const out = [];
    for (const p of line.people) {
        const c = p.dayChange;
        if (usual) {
            if (c) out.push({ type: 'removeRecord', kind: 'dayChange', id: c.id });
            continue;
        }
        if (c && (c.start ?? null) === start && (c.end ?? null) === end) continue;
        out.push({
            type: 'saveRecord', kind: 'dayChange',
            record: { ...(c ? { id: c.id } : {}), teacherId: p.teacherId, date, kind: 'break', usualStart: line.usualStart, usualEnd: line.usualEnd, start, end }
        });
    }
    return out;
}

export default class KvellEarlyBreaks extends LightningElement {
    /** @type {Records | null | undefined} */
    @api data;
    /** @type {DateText} */
    _date = '';
    /** @type {DateText} */
    @api today = '';

    open = false;
    /** @type {Record<string, LineForm>} */
    forms = {};
    status = '';
    why = '';
    /** @type {Saves} */
    saves = NO_SAVES;
    /** @type {string | null} */
    focusNext = null;
    /** @type {Answer | undefined} */
    _saved;
    /** @type {(() => boolean) | null} */
    stopRules = null;

    /** The day shown; another day starts with the form closed and nothing typed. */
    @api
    get date() {
        return this._date;
    }
    /** @param {DateText} value */
    set date(value) {
        if (value !== this._date) {
            this.open = false;
            this.forms = {};
            this.status = '';
            this.why = '';
        }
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
        // which covers that line (SHOW-293), and the pop-up stays, what was typed kept, to try again.
        this.status = '';
        if (/** @type {Answer} */ (value).ok) {
            this.open = false;
            this.forms = {};
            this.why = '';
            this.focusNext = '[data-action="early-breaks"]';
        } else if (this.open) {
            this.why = failedWords(`The ${this.breaksWord} weren't saved`, /** @type {Answer} */ (value).error);
            this.focusNext = '[data-action="early-save"]';
        }
    }

    connectedCallback() {
        // The rules may still be loading: drawn again once they are back.
        this.stopRules = onRulesBack(() => {
            this.forms = { ...this.forms };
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
    onKey = (event) => this.key(event);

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
        // The template is this component's shadow root; focusNext names its fields and buttons.
        const el = /** @type {HTMLElement | null} */ (/** @type {ParentNode} */ (/** @type {unknown} */ (this.template)).querySelector(this.focusNext));
        this.focusNext = null;
        el?.focus();
    }

    get words() {
        return this.data?.words;
    }

    get breaksWord() {
        return plural('break', this.words);
    }

    /** D198: shown only on a day that closes early, today or later. */
    get shown() {
        return !!this.date && !!this.today && this.date >= this.today && closesEarly(this.data, this.date).length > 0;
    }

    /** "Early release · Closes at 1:00 PM", each special day closing early that day. */
    get dayLine() {
        const rooms = new Map((this.data?.rooms ?? []).map((/** @type {{ id: Id, name?: string | null }} */ r) => [r.id, r.name?.trim() || 'A room with no name']));
        return closesEarly(this.data, this.date).map((d) => specialDayLine(d, this.words, (d.roomIds ?? []).map((id) => rooms.get(id) ?? 'A room no longer here'))).join('. ');
    }

    get buttonLabel() {
        return `Change ${this.breaksWord} for this day`;
    }

    get title() {
        return `${Plural('break', this.words)} on ${longDate(this.date)}, for this day only`;
    }

    get closeLabel() {
        return `Close ${this.buttonLabel}`;
    }

    get lines() {
        return breakLines(this.data, this.date).map((line) => {
            const form = this.forms[line.key] ?? startForm(line);
            // Someone whose break is already changed for the day says how, so the fields never hide it.
            const names = line.people.map((p) => {
                const c = p.dayChange;
                if (!c) return p.name;
                return c.start && c.end ? `${p.name} (${spoken(c.start, c.end)} this day)` : `${p.name} (skipped this day)`;
            });
            return {
                key: line.key,
                heading: `Usually ${spoken(line.usualStart, line.usualEnd)}:`,
                names: nameList(names),
                whoId: `early-who-${line.key}`,
                start: form.start,
                end: form.end,
                skip: form.skip,
                timesOff: form.skip,
                error: form.error,
                errorId: form.error ? `early-error-${line.key}` : null,
                invalid: form.error ? 'true' : 'false',
                skipLabel: `Skip for this day`
            };
        });
    }

    get hasLines() {
        return breakLines(this.data, this.date).length > 0;
    }

    get sending() {
        return this.saves.waiting.length > 0;
    }

    /** Opens the form (Cancel or Escape closes it), keeping anything already typed. */
    openForm() {
        this.status = '';
        this.why = '';
        if (!this.open) this.focusNext = '[data-early-field]:not([disabled])';
        this.open = true;
    }

    cancel() {
        this.open = false;
        this.forms = {};
        this.status = '';
        this.why = '';
        this.focusNext = '[data-action="early-breaks"]';
    }

    /**
     * While the form is open, wherever focus is: Escape closes it with nothing saved; Tab and Shift+Tab
     * stay inside it, focus outside it brought back in (SHOW-623).
     * @param {KeyboardEvent} event
     */
    key(event) {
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
     * A time typed, or Skip ticked, on one line.
     * @param {{ target: { dataset: { key: string, earlyField: 'start' | 'end' | 'skip' }, value: string, checked: boolean } }} event
     */
    edit(event) {
        const { key, earlyField } = event.target.dataset;
        const line = breakLines(this.data, this.date).find((l) => l.key === key);
        if (!line) return;
        const form = this.forms[key] ?? startForm(line);
        const value = earlyField === 'skip' ? event.target.checked : event.target.value;
        this.forms = { ...this.forms, [key]: { ...form, [earlyField]: value, error: '' } };
        this.why = '';
    }

    /**
     * Save: every line the admin touched checked first (R11); nothing is sent while one is refused. A line
     * not touched sends nothing, so a one-day change someone already has on it stays.
     */
    save() {
        const lines = breakLines(this.data, this.date).filter((l) => this.forms[l.key]);
        /** @type {Record<string, LineForm>} */
        const forms = { ...this.forms };
        let refusedKey = '';
        for (const line of lines) {
            const form = this.forms[line.key];
            const refused = form.skip ? '' : !form.start || !form.end ? 'notATime' : checkTimes(form.start, form.end);
            const error = !refused ? '' : refused === 'notOnFiveMinutes' ? 'Use times on 5-minute marks.' : refused === 'endNotAfterStart' ? 'The end must be after the start.' : 'Enter a start and an end.';
            forms[line.key] = { ...form, error };
            if (error && !refusedKey) refusedKey = line.key;
        }
        this.forms = forms;
        if (refusedKey) {
            this.focusNext = `[data-early-field="start"][data-key="${refusedKey}"]`;
            return;
        }
        const changes = lines.flatMap((line) => lineChanges(line, forms[line.key], this.date));
        if (!changes.length) {
            this.status = `Nothing changed: the ${this.breaksWord} on ${longDate(this.date)} are already set this way.`;
            return;
        }
        this.status = '';
        this.why = '';
        const out = track(this.saves, { type: 'saveRecords', how: 'earlyBreaks', date: this.date, changes }, {}, 'early-breaks');
        this.saves = out.saves;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }
}
