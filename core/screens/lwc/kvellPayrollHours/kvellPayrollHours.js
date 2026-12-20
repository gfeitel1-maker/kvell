// @ts-check
/** @import { Records, DateText, Id } from 'kvell/types' */
/** @import { Hours, HoursDay } from 'c/kvellHours' */
/**
 * Hours for payroll on Time off (D199; LEAVE-500, LEAVE-501), shown when the center turns them on (SETUP-500):
 * choose a pay period (the last complete one first), see each person's totals, open a person to see their
 * days, and download them as a spreadsheet (.xlsx, a Days sheet and a Totals sheet) or a .csv of the days.
 * On Time off only, the one screen where absence reasons show (D25), so time out is by its reason there.
 *
 * Nothing is typed in or kept (ACCESS-6): the hours are worked out by the rules (R60) from the records held,
 * as they stand now. The dates a period needs that aren't held yet are asked for (`needdata` { date, to }).
 *
 * Inputs: `data` (the rules input), `today`. Events: `needdata`.
 */
import { LightningElement, api } from 'lwc';
import { holdsAll } from 'c/coverageHeld';
import { payPeriods, hoursFor, hoursSheets, hoursCsv, hoursWords, sameNameWarnings } from 'c/kvellHours';
import { writeWorkbook, toBase64 } from 'c/kvellSheets';
import { shortDate, weekLabel } from 'c/kvellDateTime';
import { word, Word } from 'c/kvellWords';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Saves a file the browser made, as a download (nothing is kept anywhere).
 * @param {string} name
 * @param {string} href
 */
function download(name, href) {
    const link = document.createElement('a');
    link.href = href;
    link.download = name;
    link.click();
}

export default class KvellPayrollHours extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {DateText | undefined} */
    @api today;

    /** The first day of the period chosen; none: the first offered (the last complete one). */
    /** @type {DateText | null} */
    chosen = null;
    /** @type {Id | null} */
    openId = null;
    /** The period last asked for, so it is asked for once. */
    /** @type {string} */
    asked = '';
    /** @type {{ data: Records, key: string, hours: Hours | null } | null} */
    kept = null;
    status = '';

    get periods() {
        if (!this.today) return [];
        const list = payPeriods(this.data?.center, this.today);
        const at = this.chosen ?? list[0]?.from;
        return list.map((p) => ({ ...p, selected: p.from === at }));
    }

    /** The period chosen; one under way runs only to today, so days not yet worked aren't counted. */
    get period() {
        const p = this.periods.find((x) => x.selected);
        if (!p) return null;
        // A period is offered only with today known.
        const today = /** @type {DateText} */ (this.today);
        return p.current && today < p.to ? { ...p, to: today } : p;
    }

    get held() {
        const p = this.period;
        return Boolean(p && holdsAll(this.data?.range, p.from, p.to));
    }

    /** @returns {Hours | null} */
    get hours() {
        const p = this.period;
        if (!p || !this.data || !this.held) return null;
        // Worked out once per records and period, however many rows read it.
        const key = `${p.from}:${p.to}`;
        if (this.kept?.data === this.data && this.kept.key === key) return this.kept.hours;
        /** @type {Hours | null} */
        let hours;
        try {
            hours = hoursFor(this.data, { from: p.from, to: p.to });
        } catch {
            hours = null;
        }
        this.kept = { data: this.data, key, hours };
        return hours;
    }

    renderedCallback() {
        const p = this.period;
        // Held now: asked again should a later read drop these dates.
        if (p && this.held) this.asked = '';
        if (!p || this.held) return;
        const key = `${p.from}:${p.to}`;
        if (this.asked === key) return;
        this.asked = key;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: p.from, to: p.to } }));
    }

    get personWord() {
        return Word('teacher', this.data?.words);
    }

    get whatText() {
        const p = this.period;
        if (p && this.periods.find((x) => x.selected)?.current) return `This pay period is under way: its hours run to today, ${shortDate(p.to, this.today)}, as planned. Worked out from the schedule, covers, meetings and time off as they stand now. Kvell never works out pay.`;
        return "Worked out from the schedule, covers, meetings and time off as they stand now, in hours and minutes. A change to a past day changes its hours. Kvell never works out pay.";
    }

    get statusText() {
        if (this.status) return this.status;
        if (!this.period) return '';
        if (!this.held) return 'Reading the records for these dates…';
        const hours = this.hours;
        if (!hours) return `The hours for these dates can't be worked out. Check the ${word('center', this.data?.words)}'s hours in Setup.`;
        if (!hours.totals.length) return 'Nobody has hours in this pay period.';
        return '';
    }

    /** D230: people with hours who share a name and can't be told apart, one line each. */
    get sameNames() {
        return sameNameWarnings(this.hours?.sameNames ?? [], this.personWord).map((text, i) => ({ key: String(i), text }));
    }

    /** D230: an employee number column, while anyone in the period has one. */
    get hasNumbers() {
        return Boolean(this.hours?.totals.some((t) => t.employeeNumber));
    }

    get hasRows() {
        return Boolean(this.hours?.totals.length);
    }

    get caption() {
        const p = this.period;
        return p ? `Hours for ${weekLabel(p.from, p.to)}` : '';
    }

    get workedHead() {
        return this.hours?.breaksInTotals ? 'Worked, breaks added' : 'Worked';
    }

    get reasonHeads() {
        return (this.hours?.reasons ?? []).map((r) => ({ key: r, label: `Time out: ${r}` }));
    }

    /**
     * Time out by each of the period's reasons, in order.
     * @param {Record<string, number>} timeOut
     */
    outCells(timeOut) {
        return (this.hours?.reasons ?? []).map((r) => ({ key: r, value: hoursWords(timeOut[r] ?? 0) }));
    }

    get totalRows() {
        return (this.hours?.totals ?? []).map((t) => ({
            teacherId: t.teacherId,
            name: t.name,
            employeeNumber: t.employeeNumber,
            open: String(t.teacherId === this.openId),
            worked: hoursWords(t.worked),
            rest: hoursWords(t.break),
            out: this.outCells(t.timeOut),
            beyond: hoursWords(t.beyond),
            asNeeded: hoursWords(t.asNeeded),
            days: String(t.days)
        }));
    }

    get openDays() {
        const hours = this.hours;
        const person = hours?.totals.find((t) => t.teacherId === this.openId);
        if (!hours || !person) return null;
        return {
            title: `${person.name}'s days`,
            rows: hours.days.filter((d) => d.teacherId === this.openId).map((/** @type {HoursDay} */ d) => ({
                date: d.date,
                day: shortDate(d.date, this.today),
                worked: hoursWords(d.worked),
                rest: hoursWords(d.break),
                out: this.outCells(d.timeOut),
                usual: hoursWords(d.usual),
                beyond: hoursWords(d.beyond),
                asNeeded: hoursWords(d.asNeeded),
                note: d.breakLost ? `Break lost (${hoursWords(d.breakLostMinutes)}) to ${d.breakLostTo.map((w) => (w === 'meeting' ? 'a meeting' : 'a cover')).join(' and ')}` : ''
            }))
        };
    }

    /** @param {{ target: { value: DateText } }} event the period list */
    choosePeriod(event) {
        this.chosen = event.target.value;
        this.openId = null;
        this.status = '';
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a person's name: their days open, or close */
    openPerson(event) {
        const id = event.currentTarget.dataset.id;
        this.openId = this.openId === id ? null : id;
    }

    /** When the file was pulled, at the center: "Dec 14, 2026, 9:00 AM". */
    pulledAt() {
        const timeZone = this.data?.center?.timeZone || undefined;
        try {
            return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(Date.now());
        } catch {
            return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(Date.now());
        }
    }

    /**
     * The period's hours, for a download (offered only while there are some), and the file's name.
     * @returns {{ hours: Hours, name: string }}
     */
    forFile() {
        const hours = /** @type {Hours} */ (this.hours);
        return { hours, name: `Hours ${hours.period.from} to ${hours.period.to}` };
    }

    /** LEAVE-501: an .xlsx with a Days sheet and a Totals sheet, made here and saved as a download. */
    downloadWorkbook() {
        const { hours, name } = this.forFile();
        const bytes = writeWorkbook(hoursSheets(hours, this.pulledAt(), this.personWord));
        download(`${name}.xlsx`, `data:${XLSX};base64,${toBase64(bytes)}`);
        this.status = 'The spreadsheet is downloading.';
    }

    /** LEAVE-501: a .csv of the days. */
    downloadCsv() {
        const { hours, name } = this.forFile();
        download(`${name}.csv`, `data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${hoursCsv(hours, this.pulledAt(), this.personWord)}`)}`);
        this.status = 'The .csv is downloading.';
    }
}
