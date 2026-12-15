// @ts-check
/** @import { Records, DateText } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { Word } from 'c/kvellWords';
import { dailyPlan, summarySheet } from 'c/kvellPrintDay';

/**
 * Today's plan on paper (D43): the date, then each room in display order on its own page, with what
 * it needs ("Needs 2, 1 at nap", as the grid heads it), its coverage as stretches of the same
 * staffing with their counts, said as on the home ("2 of 2", "1 of 2 (1 under)")
 * and who is in it, a cover marked "(cover)" beside its name (U19: no separate list repeating them).
 * Time runs down the left of each room's table, the room is named at the top as a heading and each
 * table is captioned with its room and date (D69). Titled "Daily plan · Monday, December 7". Never an absence reason or a request's text (D25, ACCESS-7):
 * what it holds is worked out in kvellPrintDay, from the rules' plan and names, which hold neither.
 *
 * What prints (SETUP-9, SETUP-76, D111): `which` is 'all' (every room, the default) or 'summary' (the
 * whole day on one page, `sheet`).
 *
 * Coverage prints the Daily summary for the day it shows (SETUP-96): `date` is that day, and the
 * summary then says its date where today's says "today".
 *
 * Inputs: `data` (the rules input with its optional `range`), `today`, `which`, and `date` (the
 * Daily summary's day; today when not given).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellPrintPlan extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {DateText | undefined} */
    @api today;
    /** @type {'all' | 'summary'} */
    @api which = 'all';
    /** @type {DateText | undefined} */
    @api date;

    get isSummary() {
        return this.which === 'summary';
    }

    /** SETUP-76: the day on one page: who is out, the covers, the rooms under, then every room in a line. */
    get sheet() {
        if (!this.isSummary) return null;
        const s = summarySheet(this.data, this.date || this.today, this.today);
        if (!s || s.note) return s;
        // A day with its sheet: one still loading or closed always says why in its note (never empty).
        const full = /** @type {Extract<typeof s, { covers: unknown }>} */ (s);
        return {
            ...full,
            hasCovers: full.covers.length > 0,
            hasUnder: full.under.length > 0,
            rooms: full.rooms.map((/** @type {{ problem?: boolean }} */ r) => ({ ...r, className: r.problem ? 'problem' : '' })),
            hasRooms: full.rooms.length > 0
        };
    }

    get view() {
        if (this.isSummary) return null;
        const p = dailyPlan(this.data, this.today);
        if (!p) return null;
        return {
            ...p,
            // kvellPrintDay's rooms, each with its rows (typed when kvellPrintDay is).
            rooms: p.rooms.map((/** @type {{ id: string, name: string, rows: { problem?: boolean }[] }} */ r) => ({
                ...r,
                headingId: `room-${r.id}`,
                caption: `${r.name}, ${p.date}`,
                rows: r.rows.map((row) => ({ ...row, className: row.problem ? 'problem' : '' })),
                hasRows: r.rows.length > 0
            }))
        };
    }

    get whoHead() {
        return Word('teachers', this.data?.words);
    }
}
