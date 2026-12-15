// @ts-check
/** @import { Records, DateText, DateRange, DayPlan, Frozen } from 'kvell/types' */
/**
 * Which dates the records held cover, and a day's plan only when they do.
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules, so the Windows version and the
 * connector reuse it unchanged. A data set may carry `range` ({ from, to }, both included): the dates
 * its dated records were read for. A day outside them would be planned with no covers or absences and
 * look fine, so it is never planned (ACT-2): every screen asks `heldDay`, never planDay directly for a
 * date that may not be held. With no range, every date is held (a data set built whole, as in tests).
 *
 * It is also the one definition of which dates are read around a date (`windowAround`, the save
 * sequence and the connector) and which dates today's screens need held (`neededForToday`, ACT-1,
 * ACT-17, SHOW-22): today's week and month and the 31 days after today.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ status: 'planned' | 'notLoaded' | 'unworkable', plan: Frozen<DayPlan> | null, stopped?: boolean }} HeldDay
 */

import { planDay } from 'c/kvellRules';
import { addDays, weekdayOf } from 'c/kvellDateTime';

export const BEFORE = 7; // days read before a date, or from the first of its month if earlier
export const AFTER = 31; // and after it; at most 61 days in all, inside the loader's 62 (ACT-3)

/**
 * Is this date inside the records held (all of them when the data doesn't say which): ACT-2, LEAVE-22.
 * @param {Partial<DateRange> | null | undefined} range
 * @param {DateText} date
 * @returns {boolean}
 */
export function isHeld(range, date) {
    return !range?.from || !range?.to || (date >= range.from && date <= range.to);
}

/**
 * Every date from `from` to `to` is inside the records held (all of them when no range is given).
 * @param {Partial<DateRange> | null | undefined} range
 * @param {DateText} from
 * @param {DateText} to
 * @returns {boolean}
 */
export function holdsAll(range, from, to) {
    return isHeld(range, from) && isHeld(range, to);
}

/** @type {HeldDay} */
const NOT_LOADED = Object.freeze({ status: 'notLoaded', plan: null });
/** @type {HeldDay} */
const UNWORKABLE = Object.freeze({ status: 'unworkable', plan: null });
/** @type {HeldDay} */
const RULES_STOPPED = Object.freeze({ status: 'unworkable', plan: null, stopped: true });
// Per data set, the dates the rules couldn't plan, so a center whose hours can't be read isn't
// planned again (and fails again) every time a screen draws. A plan worked out is kept by planDay.
/** @type {WeakMap<object, Set<DateText>>} */
const unworkableByData = new WeakMap();

/**
 * ACT-2: a date's plan, only when its records are held. { status, plan }:
 *   planned     plan is planDay's (the one plan every screen shares, ACT-15)
 *   notLoaded   no data yet, or the date is outside the records held; plan null
 *   unworkable  the rules can't plan it (the center's opening hours can't be read as times); plan null.
 *               Kept per data set and date, so it isn't tried again until new records arrive.
 *               With `stopped`: the rules themselves not ready, or stopped by a failure of their own.
 *               That says nothing about the records, so it is for this draw only, never kept; the
 *               screens say to reload (kvellGrid's unworkableText) and are drawn again once the rules
 *               are back (kvellRules' onRulesBack).
 * @param {Records | null | undefined} data
 * @param {DateText | null | undefined} date
 * @returns {HeldDay}
 */
export function heldDay(data, date) {
    if (!data || !date || !isHeld(data.range, date)) return NOT_LOADED;
    if (unworkableByData.get(data)?.has(date)) return UNWORKABLE;
    try {
        return { status: 'planned', plan: planDay(data, date) };
    } catch (e) {
        // Only the rules' own refusal of these records is remembered. The rules not started yet, or
        // stopped by a failure inside them (they start again for the next question), say nothing about
        // the records: said for this draw, and the day is tried again next time.
        // A throw can be anything; the cast only lets the two flags be read, and ?. reads them safely
        // off null, undefined or a plain string, which have neither.
        const down = /** @type {{ notReady?: boolean, stopped?: boolean } | null} */ (e);
        if (down?.notReady || down?.stopped) return RULES_STOPPED;
        if (!unworkableByData.has(data)) unworkableByData.set(data, new Set());
        // The line above makes the set when there is none, so get finds one.
        /** @type {Set<DateText>} */ (unworkableByData.get(data)).add(date);
        return UNWORKABLE;
    }
}

/**
 * The dates read around `date`: a week before, or from the first of its month (so the home's month, D58, is whole) if earlier.
 * @param {DateText} date
 * @returns {DateRange}
 */
export function windowAround(date) {
    const weekBack = addDays(date, -BEFORE);
    const monthStart = `${date.slice(0, 7)}-01`;
    return { from: monthStart < weekBack ? monthStart : weekBack, to: addDays(date, AFTER) };
}

/**
 * The date a window of records is read around, so a reload keeps the same window.
 * @param {DateRange} range
 * @returns {DateText}
 */
export function centeredOn(range) {
    return addDays(range.to, -AFTER);
}

/**
 * ACT-1, ACT-17, SHOW-22: the dates today's screens need held: from today's Monday, or the first of
 * today's month if earlier, to the 31st day after today. windowAround(today) always holds them.
 * @param {DateText} today
 * @returns {DateRange}
 */
export function neededForToday(today) {
    const monday = addDays(today, 1 - weekdayOf(today));
    const monthStart = `${today.slice(0, 7)}-01`;
    return { from: monthStart < monday ? monthStart : monday, to: addDays(today, AFTER) };
}
