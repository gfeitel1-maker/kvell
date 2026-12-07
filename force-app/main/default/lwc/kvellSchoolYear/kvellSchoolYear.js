import { LightningElement, api } from 'lwc';
import { weekdayOf, specialDayDates, programDayDates, programDayOccurs, openWeekdays, isOpenOn } from 'c/coverageRules';
import { word, Word, aWord } from 'c/kvellWords';
import { plural as pluralOf } from 'c/kvellRoomFacts';
import { clock, spoken, programLine, closedDayText } from 'c/kvellGrid';
import { NO_NAME, nameOf, compareNames, sortPlaces } from 'c/coveragePlaces';
import { readCalendarFile, plusDays, fileKind } from 'c/kvellCalendarFile';
import { importPlan, KINDS } from 'c/kvellCalendarPlan';
import { fileBytes, readSpreadsheet, decodeText, SheetError } from 'c/kvellSheets';
import {
    WEEKDAYS, isDate, minutesOf, longDate, nameList, specialDayWords, specialDayLine, repeats, repeatWords, repeatChoice, repeatFields,
    specialDayDraft, openedDraft, sentSpecialDays, placedHours, programProblems, programRecord, placementProblems
} from 'c/kvellCalendarRules';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const FILE_MAX = 2 * 1024 * 1024; // a school's calendar is a few kilobytes; anything this big is something else
let tokens = 0; // each save's own token, so only the answer to it settles it

/** "2 rows have no date Kvell could read (rows 4 and 9), and are not listed.": row numbers as in the file. */
function unreadRowsNote(numbers) {
    const n = numbers.length;
    const shown = n > 8 ? [...numbers.slice(0, 7), `${n - 7} more`] : numbers;
    return `${plural(n, 'row has', 'rows have')} no date Kvell could read (${n === 1 ? 'row' : 'rows'} ${nameList(shown.map(String))}), and ${n === 1 ? 'is' : 'are'} not listed.`;
}

/** A room's name as screens show it. */
function roomNameIn(data, id) {
    return nameOf((data.rooms ?? []).find((r) => r.id === id));
}

// ---------- the calendar's own helpers ----------

const fullDate = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const shortDate = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const dayOfMonth = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const monthName =(y, m) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, 1)));
const pad = (n) => String(n).padStart(2, '0');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const sameList = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** The school year a date falls in: the year its September is in. */
function schoolYearOf(date) {
    const [y, m] = date.split('-').map(Number);
    return m >= 9 ? y : y - 1;
}

/** What a special day does to a day's mark, strongest first: closed, closed for some rooms, closes early, opens late. */
function markOf(days) {
    if (days.some((d) => d.closed && !(d.roomIds ?? []).length)) return 'closed';
    if (days.some((d) => d.closed)) return 'rooms';
    if (days.some((d) => minutesOf(d.closeTime) !== null)) return 'early';
    if (days.length) return 'late';
    return '';
}

// ---------- special programs (D106): set up once on the Calendar, then placed on days ----------

/**
 * SETUP-82: what a special program is, after its name: "Gym · 9:00 AM to 12:00 PM · needs 2", the
 * day's own hours when given ({ start, end }). The same line Coverage's helpers write (programLine).
 */
export function programFacts(data, programId, hours) {
    const p = (data?.programs ?? []).find((x) => x.id === programId);
    const line = programLine(data, programId, hours);
    const name = nameOf(p);
    return line.startsWith(`${name} · `) ? line.slice(name.length + 3) : '';
}

/**
 * Calendar: where the school year is set up (D91). The year (September to August, with a year
 * switch) as twelve compact months; each day the center opens is a button marked when a special day
 * closes it (for the whole center or chosen rooms), opens it late or ends it early, and each month
 * says its special days in words under it, so no legend is needed (D55). Choosing a day opens its
 * details in the right-hand panel (the side-panel rule), where its special days are added, changed
 * or removed with the same checks as Setup (SETUP-6).
 *
 * The school's own calendar can be dropped in as a file (.ics, .xlsx or .csv): Kvell reads it in the
 * browser, sends it nowhere, and lists each event with its guess, marked as not checked yet (D66).
 * Nothing is saved until the admin presses "Add N days to the calendar" and answers yes.
 *
 * Inputs: `data` (the rules input, with `range` when the records held are limited), `today`,
 * `words` (the center's words; `data.words` when not given), `saved` { token, ok, error }, the answer
 * to a change sent with a token.
 * Events: `save` { change }: { type: 'saveRecord', kind: 'specialDay', record, token },
 * { type: 'removeRecord', kind: 'specialDay', id, token } or { type: 'saveRecords', changes, token }
 * (the days from a file), each answered through `saved`; `navigate` { screen: 'setup' };
 * `needdata` { date, to }: the school year's first and last day, when the records held don't cover it.
 */
export default class KvellSchoolYear extends LightningElement {
    @api today;
    _words;
    source;
    _saved;
    yearStart = null; // the school year shown, by the year its September is in; null for today's
    chosen = null; // the date whose details are in the panel
    editor = null; // the special day being added or changed in the panel
    editorFocus = null; // 'first' or 'save': where focus goes in the special-day editor once drawn
    removing = null; // the special day asking "Remove it?"
    status = '';
    pending = {}; // saves sent and not yet answered, by key: { token, matches(data), done(data), failed(error) }
    file = null; // the file dropped in: { name, text } for .ics, { name, sheets } for a spreadsheet
    reading = 0; // counts files taken, so only the latest one's read is shown
    fileProblem = '';
    edits = {}; // the admin's changes to Kvell's guesses, by row key: { kind, time }
    askingAdd = false;
    dragging = false;
    focusDate = null; // the year's one Tab stop, once the admin has moved it
    focusAfter = null;
    asked = '';
    programId = null; // the special program whose editor is in the panel ('new' for one being added)
    program = null; // its draft
    programStart = null; // what the draft held when it opened
    programErrors = {};
    removingProgram = false; // the program asking "Remove it?"
    placing = null; // a program being placed on a day, or a placed day being changed
    placingStart = null;
    placeErrors = {};
    removingPlaced = null; // the placed day asking "Remove it?"

    @api
    get data() {
        return this.source;
    }
    set data(value) {
        this.source = value;
    }

    @api
    get words() {
        return this._words ?? this.source?.words;
    }
    set words(value) {
        this._words = value;
    }

    /**
     * The answer to a change sent with a token: saved when the answer is yes and the reloaded records
     * hold it; otherwise not, and what was being saved stays to try again.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        const key = Object.keys(this.pending).find((k) => this.pending[k].token === value?.token);
        if (!key) return;
        const p = this.pending[key];
        const left = { ...this.pending };
        delete left[key];
        this.pending = left;
        if (value.ok && p.matches(this.source ?? {})) p.done();
        else p.failed((typeof value.error === 'string' && value.error.trim().replace(/[.!]+$/, '')) || 'Salesforce didn\'t confirm it');
    }

    /** An open editor or a file's list not added yet: the frame asks before leaving (SHOW-35). */
    @api
    hasUnsavedChanges() {
        return Boolean(this.editor) || Boolean(this.file && this.importView.events.length) || this.programChanged || this.placingChanged;
    }

    get hasData() {
        return Boolean(this.source && this.today);
    }

    get center() {
        return this.source?.center ?? {};
    }

    get specialDays() {
        return this.center.specialDays ?? [];
    }

    get openDays() {
        return openWeekdays(this.center);
    }

    get year() {
        return this.yearStart ?? schoolYearOf(this.today);
    }

    get from() {
        return `${this.year}-09-01`;
    }

    get to() {
        return `${this.year + 1}-08-31`;
    }

    // ---------- the year ----------

    get yearTitle() {
        return `School year ${this.year} to ${this.year + 1}`;
    }

    get thisYearShown() {
        return String(this.year === schoolYearOf(this.today));
    }

    get thisYearClass() {
        return `kv-button kv-button_secondary kv-button_small kv-focus${this.year === schoolYearOf(this.today) ? ' kv-selected' : ''}`;
    }

    previousYear() {
        this.moveYear(this.year - 1);
    }

    nextYear() {
        this.moveYear(this.year + 1);
    }

    thisYear() {
        this.moveYear(schoolYearOf(this.today));
    }

    moveYear(year) {
        this.yearStart = year;
        this.focusDate = null;
        this.askingAdd = false;
    }

    /** Special days by date in the school year shown, each repeat on every day it applies (SETUP-71, R23). */
    get byDate() {
        const map = new Map();
        for (const d of this.specialDays) {
            for (const date of specialDayDates(d, this.from, this.to)) {
                if (!map.has(date)) map.set(date, []);
                map.get(date).push(d);
            }
        }
        return map;
    }

    get programs() {
        return this.source?.programs ?? [];
    }

    get programDays() {
        return this.source?.programDays ?? [];
    }

    /**
     * SETUP-88: the special programs placed in the school year shown, by date: each active program's
     * days, repeats included and days taken off left out (R27), with the hours that day runs.
     */
    get programsByDate() {
        const programs = new Map(this.programs.filter((p) => p.active !== false).map((p) => [p.id, p]));
        const map = new Map();
        for (const day of this.programDays) {
            const program = programs.get(day.programId);
            if (!program) continue;
            for (const date of programDayDates(day, this.from, this.to)) {
                if (!map.has(date)) map.set(date, []);
                map.get(date).push({ day, program, hours: placedHours(day, program) });
            }
        }
        for (const list of map.values()) list.sort((a, b) => (minutesOf(a.hours.start) ?? 0) - (minutesOf(b.hours.start) ?? 0) || compareNames(nameOf(a.program), nameOf(b.program)));
        return map;
    }

    /** A day that can be chosen: one the center opens, or one a special program runs on (D106: it can run on a closed day). */
    choosable(d, programDates = this.programsByDate) {
        return Boolean(d) && d >= this.from && d <= this.to && (this.openDays.includes(weekdayOf(d)) || programDates.has(d));
    }

    /** "Saturday Family Gym, 9:00 AM to 12:00 PM": a program placed on a day, in a few words. */
    placedWords(p) {
        const { start, end } = p.hours;
        return minutesOf(start) !== null && minutesOf(end) !== null ? `${nameOf(p.program)}, ${spoken(start, end)}` : nameOf(p.program);
    }

    /** The one day of the year that is a Tab stop: the one moved to, else the chosen day, else today, else the first open day (U18). */
    get tabStop() {
        const programDates = this.programsByDate;
        const open = (d) => this.choosable(d, programDates);
        if (open(this.focusDate)) return this.focusDate;
        if (open(this.chosen)) return this.chosen;
        if (open(this.today)) return this.today;
        for (let d = this.from; d <= this.to; d = plusDays(d, 1)) if (open(d)) return d;
        return null;
    }

    /** What a day says in words: its special days, each in its one line (D104), or that it opens as usual. */
    dayWords(days) {
        if (!days.length) return 'open as usual';
        return days.map((d) => `${this.line(d)}${repeats(d) ? `, ${repeatWords(d)}` : ''}`).join('; ');
    }

    /** The chosen rooms' names, in the order chosen. */
    roomNames(d) {
        return (d.roomIds ?? []).map((id) => roomNameIn(this.source, id));
    }

    /** A special day in one line (D104), its rooms named once. */
    line(d) {
        return specialDayLine(d, this.words, this.roomNames(d));
    }

    /** Twelve months, September to August: each day a button (or, on a day the center never opens, a quiet number), and its special days in words. */
    get months() {
        const byDate = this.byDate;
        const programDates = this.programsByDate;
        const stop = this.tabStop;
        const out = [];
        for (let i = 0; i < 12; i++) {
            const m = ((8 + i) % 12) + 1;
            const y = m >= 9 ? this.year : this.year + 1;
            const first = `${y}-${pad(m)}-01`;
            const cells = [];
            for (let b = 1; b < weekdayOf(first); b++) cells.push({ key: `${first}-blank-${b}`, blank: true });
            const notes = [];
            const programNotes = [];
            for (let d = first; d.slice(5, 7) === pad(m); d = plusDays(d, 1)) {
                const days = byDate.get(d) ?? [];
                const placed = programDates.get(d) ?? [];
                const centerOpen = this.openDays.includes(weekdayOf(d));
                // SETUP-88: a day a special program runs on can be chosen, even one the center never opens.
                const open = centerOpen || placed.length > 0;
                const mark = centerOpen ? markOf(days) : '';
                const isToday = d === this.today;
                const programWords = placed.map((p) => `${word('program', this.words)}: ${this.placedWords(p)}`).join('; ');
                const label = `${fullDate(d)}${isToday ? ', today' : ''}: ${centerOpen ? this.dayWords(days) : 'the center is closed on these days'}${programWords ? `; ${programWords}` : ''}`;
                cells.push({
                    key: d,
                    date: d,
                    number: Number(d.slice(8)),
                    open,
                    label,
                    tabIndex: d === stop ? '0' : '-1',
                    className: open
                        ? `day kv-focus${centerOpen ? '' : ' day_off'}${mark ? ` day_${mark}` : ''}${placed.length ? ' day_program' : ''}${isToday ? ' day_today' : ''}${d === this.chosen ? ' kv-selected' : ''}`
                        : `day day_off${isToday ? ' day_today' : ''}`,
                    current: d === this.chosen ? 'date' : null
                });
                // SETUP-89: a program's days in the month, one line for each day placed (a repeat's days on one line).
                for (const p of placed) {
                    const text = this.placedWords(p);
                    const run = repeats(p.day) ? programNotes.find((n) => n.repeatOf === p.day.id) : null;
                    if (run) {
                        run.last = d;
                        run.count++;
                    } else programNotes.push({ key: `${d}-${p.day.id}`, first: d, last: d, text, count: 1, repeatOf: repeats(p.day) ? p.day.id : null });
                }
                for (const s of days) {
                    const text = this.line(s);
                    // A run of open days with the same special day (a week's break) is one line, and
                    // so is a repeat's days in the month (SETUP-71).
                    const run = repeats(s)
                        ? notes.find((n) => n.repeatOf === s.id)
                        : notes.find((n) => n.text === text && !n.repeatOf && n.last === this.previousOpenDay(d));
                    if (run) {
                        run.last = d;
                        run.count++;
                    } else notes.push({ key: `${d}-${s.id}`, first: d, last: d, text, count: 1, repeatOf: repeats(s) ? s.id : null });
                }
            }
            const said = notes.map((n) => ({ ...n, date: `${this.noteDate(n)} ` }));
            const programSaid = programNotes.map((n) => ({ ...n, date: `${n.first === n.last ? shortDate(n.first) : this.noteDate(n)} ` }));
            out.push({ key: first, title: monthName(y, m), cells, notes: said, programNotes: programSaid });
        }
        return out;
    }

    /** SETUP-89: the special programs placed in the school year, in date order, under the special days. */
    get yearProgramNotes() {
        return this.months.flatMap((m) => m.programNotes);
    }

    get hasYearProgramNotes() {
        return this.yearProgramNotes.length > 0;
    }

    get yearNotesHint() {
        return `Choose a day to see its special days, to add one, or to place ${aWord('program', this.words)}.`;
    }

    get yearProgramsTitle() {
        return `${Word('programs', this.words)}, ${this.yearTitle.replace(/^School year /, '')}`;
    }

    /**
     * The year's special days in words, in date order (U13): what each month listed under it before,
     * now one list in the side panel (or under the year when the panel is a drawer), so every month
     * keeps the same height and no legend is needed (D55).
     */
    get yearNotes() {
        return this.months.flatMap((m) => m.notes);
    }

    get hasYearNotes() {
        return this.yearNotes.length > 0;
    }

    get yearNotesTitle() {
        return `Special days, ${this.yearTitle.replace(/^School year /, '')}`;
    }

    /** "Dec 7", "Dec 21 to 23", or for a repeat's days in the month, "Fridays, Dec 4 to 25". */
    noteDate(n) {
        if (n.first === n.last) return dayOfMonth(n.first);
        const span = `${dayOfMonth(n.first)} to ${Number(n.last.slice(8))}`;
        return n.repeatOf ? `${WEEKDAYS[weekdayOf(n.first) - 1]}s, ${span}` : span;
    }

    /** The open day before `date` (over the days the center never opens), within a week. */
    previousOpenDay(date) {
        for (let d = plusDays(date, -1), n = 0; n < 7; d = plusDays(d, -1), n++) if (this.openDays.includes(weekdayOf(d))) return d;
        return null;
    }

    get letters() {
        return LETTERS.map((l, i) => ({ key: `w${i}`, letter: l, name: WEEKDAYS[i] }));
    }

    /** Arrow keys move a day (left and right) or a week (up and down) through the open days of the year; Home and End go to the month's first and last open day. */
    moveInYear(event) {
        const at = event.target.dataset?.date;
        if (!at) return;
        const programDates = this.programsByDate;
        const open = (d) => this.choosable(d, programDates);
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
        let next = null;
        if (step) {
            for (let d = plusDays(at, step), n = 0; d >= this.from && d <= this.to && n < 60; d = plusDays(d, step), n++) {
                if (open(d)) {
                    next = d;
                    break;
                }
            }
        } else if (event.key === 'Home' || event.key === 'End') {
            const month = at.slice(0, 7);
            const days = [];
            for (let d = `${month}-01`; d.startsWith(month); d = plusDays(d, 1)) if (open(d)) days.push(d);
            next = event.key === 'Home' ? days[0] : days[days.length - 1];
        } else return;
        event.preventDefault();
        if (!next) return;
        this.focusDate = next;
        this.focusAfter = `.day[data-date="${next}"]`;
    }

    // ---------- the day's panel ----------

    chooseDay(event) {
        const date = event.currentTarget.dataset.date;
        if (this.editor && date !== this.chosen) {
            this.status = 'Save or cancel the special day open in the panel first.';
            this.editorFocus = 'save';
            return;
        }
        if (this.busyElsewhere(date)) return;
        this.closeProgram();
        this.placing = null;
        this.chosen = date;
        this.focusDate = date;
        this.removing = null;
        this.removingPlaced = null;
        this.status = '';
        this.focusAfter = '.kv-panel-title';
    }

    /** A program's editor or a placing with changes stays until saved or cancelled; says so and keeps it. */
    busyElsewhere(date) {
        if (this.placingChanged && !(date && date === this.chosen)) {
            this.status = `Save or cancel the ${word('program', this.words)} being placed first.`;
            this.focusAfter = '.kv-panel [data-save="placing"]';
            return true;
        }
        if (this.programChanged) {
            this.status = `Save or cancel the ${word('program', this.words)} open in the panel first.`;
            this.focusAfter = '.kv-panel [data-save="program"]';
            return true;
        }
        return false;
    }

    get panelOpen() {
        return Boolean(this.chosen || this.programId);
    }

    get panelClass() {
        return `side kv-panel${this.panelOpen ? ' kv-panel-open' : ''}`;
    }

    get panelLabel() {
        if (this.programId) return `${this.programTitle}: details`;
        return this.chosen ? `${fullDate(this.chosen)}: details` : 'A day\'s details';
    }

    get chosenTitle() {
        return this.chosen ? fullDate(this.chosen) : this.programTitle;
    }

    get closeLabel() {
        return this.chosen ? 'Close the day\'s details' : `Close the ${word('program', this.words)}`;
    }

    get chosenDays() {
        return (this.byDate.get(this.chosen) ?? []).map((d) => {
            const label = d.label?.trim() || 'Special day';
            const again = repeats(d);
            // D104: what it changes names its rooms once, so there is no separate line of rooms.
            const change = specialDayWords(d, this.words, this.roomNames(d));
            return {
                id: d.id,
                label,
                change: again ? `${change} · ${repeatWords(d)}` : change,
                repeats: again,
                onlyLabel: `Only ${shortDate(this.chosen)}`,
                everyLabel: `Every ${WEEKDAYS[weekdayOf(d.date) - 1]}`,
                onlyAria: `Remove ${label} on ${fullDate(this.chosen)} only; the rest of the repeat stays`,
                everyAria: `Remove ${label} on every ${WEEKDAYS[weekdayOf(d.date) - 1]} it repeats`,
                asking: this.removing === d.id,
                editing: this.editor?.id === d.id,
                className: `kv-row kv-row_still${this.editor?.id === d.id ? ' kv-selected' : ''}`,
                changeLabel: `Change ${label}`,
                removeLabel: `Remove ${label}`,
                confirmLabel: `Yes, remove ${label}`
            };
        });
    }

    get hasChosenDays() {
        return this.chosenDays.length > 0;
    }

    /** The day's kind line: how many special days and special programs, or the usual hours. */
    get chosenKind() {
        if (this.programId) return this.programKind;
        const n = this.chosenDays.length;
        const programs = this.chosenPrograms.length;
        const many = programs ? plural(programs, word('program', this.words), word('programs', this.words)) : '';
        if (programs && !this.chosenCenterOpen) return [Word('closedDay', this.words), n ? plural(n, 'special day', 'special days') : '', many].filter(Boolean).join(' · ');
        if (n) return [plural(n, 'special day', 'special days'), many].filter(Boolean).join(' · ');
        const c = this.center;
        const usual = minutesOf(c.openTime) !== null && minutesOf(c.closeTime) !== null ? `Open as usual, ${clock(c.openTime)} to ${clock(c.closeTime)}` : 'Open as usual';
        return many ? `${usual} · ${many}` : usual;
    }

    get chosenPast() {
        return Boolean(this.chosen && this.chosen < this.today);
    }

    /** Whether the center opens on the chosen day: a weekday it opens, not closed all day by a special day for the whole center. */
    get chosenCenterOpen() {
        return Boolean(this.chosen) && isOpenOn(this.center, this.chosen);
    }

    /** SETUP-90: on a closed day with a special program running, the closed-day sentence (D104), then that the programs still run. */
    get chosenClosedText() {
        if (!this.chosen || this.chosenCenterOpen || !this.chosenPrograms.length) return '';
        const many = this.chosenPrograms.length > 1;
        return `${closedDayText(this.source, this.chosen, this.today)} ${many ? `Its ${word('programs', this.words)} still run.` : `The ${word('program', this.words)} still runs.`}`;
    }

    /** SETUP-90: a special day can be added only on a weekday the center opens (SETUP-6). */
    get canAddSpecial() {
        return Boolean(this.chosen && this.openDays.includes(weekdayOf(this.chosen)));
    }

    closePanel() {
        if (this.editor) {
            this.status = 'Save or cancel the special day first.';
            return;
        }
        if (this.placingChanged || this.programChanged) {
            this.status = `Save or cancel the ${word('program', this.words)} first.`;
            return;
        }
        this.placing = null;
        this.removingPlaced = null;
        if (this.programId) {
            const id = this.programId;
            this.closeProgram();
            this.focusAfter = id === 'new' ? '[data-action="add-program"]' : `[data-program="${id}"]`;
            return;
        }
        const date = this.chosen;
        this.chosen = null;
        this.removing = null;
        this.focusAfter = `.day[data-date="${date}"]`;
    }

    /** Escape closes the panel and returns focus to the day; with something typed in an editor it does nothing (Cancel throws it away). */
    panelKey(event) {
        if (event.key !== 'Escape' || !this.panelOpen || this.removing || this.removingPlaced || this.removingProgram) return;
        if (this.editor && this.template.querySelector('c-kvell-special-day-editor')?.changed) return;
        if (this.placingChanged || this.programChanged) return;
        if (this.placing) {
            this.cancelPlacing();
            return;
        }
        this.editor = null;
        this.closePanel();
    }

    addSpecial() {
        this.openEditor(specialDayDraft(null, this.chosen));
    }

    changeSpecial(event) {
        this.openEditor(specialDayDraft(this.specialDays.find((x) => x.id === event.currentTarget.dataset.id)));
    }

    /** The shared special-day editor (D109) opens on a draft with a token of its own, its name taking focus (the date is the chosen day). */
    openEditor(draft) {
        this.editor = openedDraft(draft, ++tokens);
        this.removing = null;
        this.status = '';
        this.editorFocus = 'first';
    }

    get editing() {
        return Boolean(this.editor || this.placing);
    }

    /**
     * SETUP-7, D109: new special days sent and not yet in the records (a file's days being added, and a
     * day sent from an editor since closed, included), which the editor checks against; not its own.
     */
    get sentDays() {
        const mine = (key, p) => key === 'special' && p.editorToken === this.editor?.token;
        return sentSpecialDays(Object.fromEntries(Object.entries(this.pending).filter(([key, p]) => !mine(key, p))), this.source);
    }

    editDraft(event) {
        this.editor = event.detail.draft;
    }

    specialRefused() {
        this.status = '';
    }

    cancelSpecial() {
        this.editor = null;
        this.focusAfter = '[data-action="add-special"]';
    }

    get savingSpecial() {
        return this.pending.special ? 'true' : null;
    }

    /** The editor checked it (SETUP-6, SETUP-13); saved with a token of its own, the editor staying open until the records hold it. */
    saveSpecial(event) {
        if (this.pending.special) {
            this.status = 'Still saving…';
            return;
        }
        const { draft: d, record } = event.detail;
        const label = record.label;
        const before = new Set(this.specialDays.map((x) => x.id));
        const holds = (data) => (data.center?.specialDays ?? []).some((x) => (d.id ? x.id === d.id : !before.has(x.id))
            && x.date === record.date && (x.label ?? '').trim() === label && Boolean(x.closed) === record.closed
            && (x.openTime ?? null) === record.openTime && (x.closeTime ?? null) === record.closeTime && sameList(x.roomIds ?? [], record.roomIds)
            && (x.repeatUntil ?? null) === (record.repeatUntil ?? null));
        this.send('special', { type: 'saveRecord', kind: 'specialDay', record }, holds, () => {
            if (this.editor?.token === d.token) {
                this.editor = null;
                this.focusAfter = '[data-action="add-special"]';
            }
            this.status = `Saved ${label}.`;
        }, (why) => {
            this.status = `${label} wasn't saved: ${why}. Your changes are still here to try again.`;
        });
        this.pending = { ...this.pending, special: { ...this.pending.special, editorToken: d.token } };
    }

    askRemove(event) {
        this.removing = event.currentTarget.dataset.id;
        this.focusAfter = `[data-confirm="${this.removing}"]`;
    }

    keepSpecial() {
        const id = this.removing;
        this.removing = null;
        this.focusAfter = `[data-remove="${id}"]`;
    }

    removeKey(event) {
        if (event.key === 'Escape' && this.removing) {
            event.stopPropagation();
            this.keepSpecial();
        }
    }

    removeSpecial(event) {
        const { id } = event.currentTarget.dataset;
        const label = this.specialDays.find((x) => x.id === id)?.label?.trim() || 'Special day';
        this.removing = null;
        this.focusAfter = '.kv-panel-title';
        this.send(`remove-${id}`, { type: 'removeRecord', kind: 'specialDay', id }, (data) => !(data.center?.specialDays ?? []).some((x) => x.id === id),
            () => {
                this.status = `Removed ${label}.`;
            },
            (why) => {
                this.status = `${label} wasn't removed: ${why}.`;
            });
    }

    /**
     * SETUP-72: one day taken off a repeat: kept on the special day as a day taken off, so the rest
     * of the repeat stays (R23).
     */
    removeOneDay(event) {
        const { id } = event.currentTarget.dataset;
        const d = this.specialDays.find((x) => x.id === id);
        const date = this.chosen;
        const label = d.label?.trim() || 'Special day';
        const skippedDates = [...new Set([...(d.skippedDates ?? []), date])].sort();
        this.removing = null;
        this.focusAfter = '.kv-panel-title';
        this.send(`remove-${id}`, { type: 'saveRecord', kind: 'specialDay', record: { id, skippedDates } },
            (data) => (data.center?.specialDays ?? []).some((x) => x.id === id && (x.skippedDates ?? []).includes(date)),
            () => {
                this.status = `Removed ${label} on ${shortDate(date)} only; the rest of the repeat stays.`;
            },
            (why) => {
                this.status = `${label} wasn't removed from ${shortDate(date)}: ${why}.`;
            });
    }

    goToSetup() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'setup' } }));
    }

    // ---------- special programs: the list and the editor (SETUP-82 to SETUP-85, D106) ----------

    get programsTitle() {
        return Word('programs', this.words);
    }

    get addProgramLabel() {
        return `Add ${word('program', this.words)}`;
    }

    get programsEmpty() {
        return `No ${word('programs', this.words)} yet. Add one, such as a weekend family gym, then place it on days.`;
    }

    /** How many dates a placed day stands for (a repeat's every week, less the days taken off). */
    placedCount(day, from = day.date, to = day.repeatUntil && day.repeatUntil > day.date ? day.repeatUntil : day.date) {
        return isDate(day.date) ? programDayDates(day, from, to).length : 0;
    }

    /** SETUP-82: the center's special programs, active first, then by name: what each is, and its days this school year. */
    get programRows() {
        return [...this.programs]
            .sort((a, b) => Number(a.active === false) - Number(b.active === false) || compareNames(nameOf(a), nameOf(b)))
            .map((p) => {
                const days = this.programDays.filter((d) => d.programId === p.id);
                const dates = days.flatMap((d) => programDayDates(d, this.from, this.to)).sort();
                const next = dates.find((d) => d >= this.today);
                const placed = dates.length
                    ? `${plural(dates.length, 'day', 'days')} this school year${next ? (next === this.today ? ', the next is today' : `, next ${shortDate(next)}`) : ''}`
                    : 'Not placed on any day this school year';
                const chosen = this.programId === p.id;
                return {
                    id: p.id,
                    name: nameOf(p),
                    facts: programFacts(this.source, p.id),
                    placed,
                    inactive: p.active === false,
                    pressed: String(chosen),
                    className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`
                };
            });
    }

    get hasPrograms() {
        return this.programs.length > 0;
    }

    /** A program's draft from its record; a new one has nothing chosen (D102) and is active. */
    programDraft(p) {
        if (!p) return { name: '', where: '', roomId: '', place: '', start: '', end: '', who: '', ageGroupId: '', childCount: '', staffNeeded: '', active: true };
        const has = (v) => v !== null && v !== undefined && v !== '';
        return {
            id: p.id,
            name: p.name ?? '',
            where: p.roomId ? 'room' : has(p.place) ? 'place' : '',
            roomId: p.roomId ?? '',
            place: p.place ?? '',
            start: p.start ?? '',
            end: p.end ?? '',
            who: has(p.staffNeeded) ? 'staff' : p.ageGroupId ? 'group' : '',
            ageGroupId: p.ageGroupId ?? '',
            childCount: has(p.childCount) ? String(p.childCount) : '',
            staffNeeded: has(p.staffNeeded) ? String(p.staffNeeded) : '',
            active: p.active !== false
        };
    }

    /** Whether something else open in the panel must be saved or cancelled before a program opens. */
    blockedForProgram() {
        if (this.editor) {
            this.status = 'Save or cancel the special day open in the panel first.';
            this.editorFocus = 'save';
            return true;
        }
        return this.busyElsewhere(null);
    }

    addProgram() {
        if (this.blockedForProgram()) return;
        this.openProgram('new', this.programDraft(null));
    }

    chooseProgram(event) {
        const id = event.currentTarget.dataset.program;
        if (id === this.programId) return;
        if (this.blockedForProgram()) return;
        this.openProgram(id, this.programDraft(this.programs.find((p) => p.id === id)));
    }

    openProgram(id, draft) {
        this.chosen = null;
        this.removing = null;
        this.placing = null;
        this.removingPlaced = null;
        this.programId = id;
        this.program = draft;
        this.programStart = JSON.stringify(draft);
        this.programErrors = {};
        this.removingProgram = false;
        this.status = '';
        this.focusAfter = '.kv-panel-title';
    }

    closeProgram() {
        this.programId = null;
        this.program = null;
        this.programStart = null;
        this.programErrors = {};
        this.removingProgram = false;
    }

    get programChanged() {
        return Boolean(this.program) && JSON.stringify(this.program) !== this.programStart;
    }

    get heldProgram() {
        return this.programs.find((p) => p.id === this.programId) ?? null;
    }

    get isNewProgram() {
        return this.programId === 'new';
    }

    get programTitle() {
        if (this.isNewProgram) return this.addProgramLabel;
        return nameOf(this.heldProgram);
    }

    get programKind() {
        if (this.isNewProgram) return 'Not saved yet';
        return `${Word('program', this.words)}${this.heldProgram?.active === false ? ', inactive' : ''}`;
    }

    get whereRoom() {
        return this.program.where === 'room';
    }

    get wherePlace() {
        return this.program.where === 'place';
    }

    get whoGroup() {
        return this.program.who === 'group';
    }

    get whoStaff() {
        return this.program.who === 'staff';
    }

    get whereRoomLabel() {
        return `In ${aWord('room', this.words)}`;
    }

    get roomLabel() {
        return `${Word('room', this.words)} (required)`;
    }

    get chooseRoomLabel() {
        return `Choose ${aWord('room', this.words)}`;
    }

    /** The rooms in use, in display order, and the one held if it is no longer in use. */
    get programRoomOptions() {
        const rooms = sortPlaces((this.source.rooms ?? []).filter((r) => r.active !== false || r.id === this.program.roomId));
        return rooms.map((r) => ({ id: r.id, name: r.active === false ? `${roomNameIn(this.source, r.id)} (not in use)` : roomNameIn(this.source, r.id), selected: r.id === this.program.roomId }));
    }

    get programGroupOptions() {
        return [...(this.source.ageGroups ?? [])]
            .sort((a, b) => compareNames(a.name ?? '', b.name ?? ''))
            .map((g) => ({ id: g.id, name: g.name?.trim() || NO_NAME, selected: g.id === this.program.ageGroupId }));
    }

    get noRoomChosen() {
        return !this.program.roomId;
    }

    get noGroupChosen() {
        return !this.program.ageGroupId;
    }

    get programInvalid() {
        return Object.fromEntries(Object.keys(this.programErrors).map((k) => [k, 'true']));
    }

    get programDescribed() {
        const ids = (k, hint) => [hint ? `program-${k}-hint` : null, this.programErrors[k] ? `program-${k}-error` : null].filter(Boolean).join(' ') || null;
        return { name: ids('name'), place: ids('place'), roomId: ids('roomId'), where: ids('where'), who: ids('who'), ageGroupId: ids('ageGroupId'), childCount: ids('childCount'), staffNeeded: ids('staffNeeded', true), active: 'program-active-hint' };
    }

    get hasProgramErrors() {
        return Object.keys(this.programErrors).length > 0;
    }

    get programErrorSummary() {
        const n = Object.keys(this.programErrors).length;
        return n === 1 ? 'One thing to fix before saving.' : `${n} things to fix before saving.`;
    }

    get programSaveLabel() {
        return `Save the ${word('program', this.words)}`;
    }

    get savingProgram() {
        return this.pending.program ? 'true' : null;
    }

    editProgram(event) {
        const field = event.target.dataset.program;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.program = { ...this.program, [field]: value };
        const related = {
            where: ['where', 'roomId', 'place'],
            roomId: ['roomId', 'where'],
            place: ['place', 'where'],
            start: ['start', 'end'],
            end: ['start', 'end'],
            who: ['who', 'ageGroupId', 'childCount', 'staffNeeded'],
            ageGroupId: ['ageGroupId', 'who'],
            childCount: ['childCount', 'who'],
            staffNeeded: ['staffNeeded', 'who']
        }[field] ?? [field];
        if (related.some((k) => k in this.programErrors)) this.programErrors = Object.fromEntries(Object.entries(this.programErrors).filter(([k]) => !related.includes(k)));
    }

    cancelProgram() {
        const id = this.programId;
        this.placing = null;
        this.closeProgram();
        this.focusAfter = id === 'new' ? '[data-action="add-program"]' : `[data-program="${id}"]`;
    }

    /** SETUP-84: saved with a token of its own, settled only by the answer to it and the records holding it. */
    saveProgram() {
        if (this.pending.program) {
            this.status = 'Still saving…';
            return;
        }
        const d = this.program;
        const errors = programProblems(d, { data: this.source, words: this.words });
        this.programErrors = errors;
        if (Object.keys(errors).length) {
            this.status = '';
            this.focusAfter = '.program-form [aria-invalid="true"], .program-form [data-invalid="true"]';
            return;
        }
        const record = programRecord(d);
        const before = new Set(this.programs.map((p) => p.id));
        const norm = (v) => (v === '' || v === undefined ? null : v);
        const num = (v) => (norm(v) === null ? null : Number(v));
        const same = (x) => (x.name ?? '').trim() === record.name && (x.active !== false) === record.active && norm(x.roomId) === record.roomId
            && norm(typeof x.place === 'string' ? x.place.trim() : x.place) === record.place && x.start === record.start && x.end === record.end
            && norm(x.ageGroupId) === record.ageGroupId && num(x.childCount) === record.childCount && num(x.staffNeeded) === record.staffNeeded;
        const find = (data) => (data.programs ?? []).find((x) => (d.id ? x.id === d.id : !before.has(x.id)) && same(x));
        const id = this.programId;
        this.send('program', { type: 'saveRecord', kind: 'program', record }, (data) => Boolean(find(data)), () => {
            const saved = find(this.source ?? {});
            if (this.programId === id && saved) {
                // A new program stays open as itself, ready to be placed on days.
                this.programId = saved.id;
                this.program = this.programDraft(saved);
                this.programStart = JSON.stringify(this.program);
                if (id === 'new') this.focusAfter = '[data-action="place-day"]';
            }
            this.status = id === 'new' ? `Saved ${record.name}. Place it on the days it runs.` : `Saved ${record.name}.`;
        }, (why) => {
            this.status = `${record.name} wasn't saved: ${why}. Your changes are still here to try again.`;
        });
    }

    /** SETUP-85: the covers placed for the program open in the panel (in the records held). */
    get programCovers() {
        return (this.source?.covers ?? []).filter((c) => c.programId && c.programId === this.programId);
    }

    get canRemoveProgram() {
        return !this.isNewProgram && !this.programCovers.length;
    }

    get showRemoveProgram() {
        return this.canRemoveProgram && !this.removingProgram && !this.placing;
    }

    get programCoversNote() {
        if (this.isNewProgram || !this.programCovers.length) return '';
        return `It has ${plural(this.programCovers.length, 'cover', 'covers')} placed, so it can't be removed. Untick Active to stop it running.`;
    }

    get removeProgramAsk() {
        const n = this.programDays.filter((d) => d.programId === this.programId).reduce((sum, d) => sum + this.placedCount(d), 0);
        return `Remove ${this.programTitle}${n ? ` and the ${plural(n, 'day', 'days')} it is placed on` : ''}? Undo brings ${n ? 'them' : 'it'} back.`;
    }

    get removeProgramLabel() {
        return `Remove the ${word('program', this.words)}`;
    }

    askRemoveProgram() {
        this.removingProgram = true;
        this.focusAfter = '[data-confirm-program]';
    }

    keepProgram() {
        this.removingProgram = false;
        this.focusAfter = '[data-action="remove-program"]';
    }

    removeProgramKey(event) {
        if (event.key === 'Escape' && this.removingProgram) {
            event.stopPropagation();
            this.keepProgram();
        }
    }

    removeProgram() {
        const id = this.programId;
        const name = this.programTitle;
        this.removingProgram = false;
        this.send(`remove-program-${id}`, { type: 'removeRecord', kind: 'program', id }, (data) => !(data.programs ?? []).some((p) => p.id === id), () => {
            if (this.programId === id) {
                this.placing = null;
                this.closeProgram();
            }
            this.status = `Removed ${name}.`;
            this.focusAfter = '[data-action="add-program"]';
        }, (why) => {
            this.status = `${name} wasn't removed: ${why}.`;
        });
    }

    /** SETUP-85: the program's placed days, first date first: "Sat, Dec 12, every Saturday until Sat, Dec 19, 2026". */
    get programPlacedRows() {
        if (this.isNewProgram) return [];
        const program = this.heldProgram;
        return this.programDays
            .filter((d) => d.programId === this.programId && isDate(d.date))
            .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
            .map((d) => {
                const own = d.start || d.end ? `, ${spoken(placedHours(d, program).start, placedHours(d, program).end)}` : '';
                return { id: d.id, text: `${shortDate(d.date)}${repeats(d) ? `, ${repeatWords(d)}` : ''}${own}` };
            });
    }

    get hasProgramPlaced() {
        return this.programPlacedRows.length > 0;
    }

    get canPlaceFromProgram() {
        return !this.isNewProgram && this.heldProgram?.active !== false && !this.placing;
    }

    get placeDayLabel() {
        return 'Place it on a day';
    }

    // ---------- placing a special program on days (SETUP-86, SETUP-87, SETUP-90, SETUP-91) ----------

    /** SETUP-90: the special programs running on the chosen day, each with where, its hours, what it needs and how it repeats. */
    get chosenPrograms() {
        if (!this.chosen) return [];
        const short = shortDate(this.chosen);
        return (this.programsByDate.get(this.chosen) ?? []).map((p) => {
            const name = nameOf(p.program);
            const again = repeats(p.day);
            const facts = programFacts(this.source, p.program.id, p.hours);
            const weekday = WEEKDAYS[weekdayOf(p.day.date) - 1];
            // ACT-75: the covers that go with each way of removing it, named in the question.
            const only = this.coversTakenOff(p.day, [this.chosen]);
            const every = this.coversTakenOff(p.day, this.placedDates(p.day));
            const takes = (label, covers) => (covers.length ? `${label} takes its ${this.coversCount(covers)} with it: ${this.coversList(covers)}.` : '');
            const coversNote = again
                ? [takes(`Only ${short}`, only), takes(`Every ${weekday}`, every)].filter(Boolean).join(' ')
                : every.length ? `Its ${this.coversCount(every)} ${every.length === 1 ? 'goes' : 'go'} with it: ${this.coversList(every)}.` : '';
            return {
                id: p.day.id,
                name,
                facts: again ? `${facts} · ${repeatWords(p.day)}` : facts,
                repeats: again,
                asking: this.removingPlaced === p.day.id,
                showActions: !this.placing && this.removingPlaced !== p.day.id,
                className: `kv-row kv-row_still${this.placing?.id === p.day.id ? ' kv-selected' : ''}`,
                onlyLabel: `Only ${short}`,
                everyLabel: `Every ${weekday}`,
                onlyAria: `Take ${name} off ${fullDate(this.chosen)} only; the rest of the repeat stays`,
                everyAria: `Remove ${name} on every ${weekday} it repeats`,
                confirmLabel: `Yes, remove ${name} from ${fullDate(this.chosen)}`,
                changeLabel: `Change ${name} on ${fullDate(this.chosen)}`,
                removeLabel: `Remove ${name} from ${fullDate(this.chosen)}`,
                coversNote
            };
        });
    }

    /** Every date a placed day runs on: its date, and each week it repeats, days taken off left out (R27). */
    placedDates(day) {
        return programDayDates(day, day.date, repeats(day) ? day.repeatUntil : day.date);
    }

    /**
     * ACT-75: the covers placed for a program (in the records held) on the dates a removal takes off it,
     * a date another of its placed days still runs on left out; by date, then teacher.
     */
    coversTakenOff(day, dates) {
        const others = this.programDays.filter((x) => x.id !== day.id && x.programId === day.programId);
        const off = new Set(dates.filter((date) => !others.some((o) => programDayOccurs(o, date))));
        const teacher = (id) => (this.source?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || NO_NAME;
        return (this.source?.covers ?? [])
            .filter((c) => c.programId === day.programId && off.has(c.date))
            .map((c) => ({ ...c, who: teacher(c.teacherId) }))
            .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.who.localeCompare(b.who) || String(a.start).localeCompare(String(b.start)));
    }

    /** "1 cover", "3 covers", in the center's words. */
    coversCount(covers) {
        const w = word('cover', this.words);
        return `${covers.length} ${covers.length === 1 ? w : pluralOf(w)}`;
    }

    /** Who and which day: "Ana Ruiz, Sat, Dec 19; Ben Sample, Sat, Dec 26", the first three and how many more. */
    coversList(covers) {
        const shown = covers.slice(0, 3).map((c) => `${c.who}, ${shortDate(c.date)}`).join('; ');
        return covers.length > 3 ? `${shown}; and ${covers.length - 3} more` : shown;
    }

    /** With special programs listed too, the day's special days get their own heading. */
    get showSpecialDaysTitle() {
        return this.hasChosenDays && this.hasChosenPrograms;
    }

    get hasChosenPrograms() {
        return this.chosenPrograms.length > 0;
    }

    get placeProgramLabel() {
        return `Place ${aWord('program', this.words)}`;
    }

    /** SETUP-86: from a chosen day: the date is that day, and no program is chosen until the admin chooses one (D102). */
    placeProgram() {
        if (this.editor || this.placing) return;
        this.openPlacing({ programId: '', date: this.chosen, fixedProgram: false, fixedDate: true, start: '', end: '', repeats: false, repeatUntil: '', skippedDates: [], from: 'day' });
    }

    /** SETUP-86: from a program's panel: the program is that one, and the date is the admin's to choose. */
    placeFromProgram() {
        if (this.programChanged) {
            this.status = `Save or cancel the changes to the ${word('program', this.words)} first.`;
            this.focusAfter = '.kv-panel [data-save="program"]';
            return;
        }
        this.openPlacing({ programId: this.programId, date: '', fixedProgram: true, fixedDate: false, start: '', end: '', repeats: false, repeatUntil: '', skippedDates: [], from: 'program' });
    }

    changePlaced(event) {
        if (this.editor || this.placing) return;
        const day = this.programDays.find((d) => d.id === event.currentTarget.dataset.id);
        this.openPlacing({ id: day.id, programId: day.programId, date: day.date, fixedProgram: true, fixedDate: true, start: day.start || '', end: day.end || '',
            repeats: repeats(day), repeatUntil: day.repeatUntil || '', skippedDates: day.skippedDates ?? [], from: 'day' });
    }

    openPlacing(draft) {
        this.placing = { ...draft, token: ++tokens };
        this.placingStart = JSON.stringify(this.placing);
        this.placeErrors = {};
        this.removingPlaced = null;
        this.removing = null;
        this.status = '';
        this.focusAfter = '.placing-title';
    }

    get placingChanged() {
        return Boolean(this.placing) && JSON.stringify(this.placing) !== this.placingStart;
    }

    get placingProgram() {
        return this.programs.find((p) => p.id === this.placing?.programId) ?? null;
    }

    get placingTitle() {
        const p = this.placing;
        const name = nameOf(this.placingProgram);
        if (p.id) return `Change ${name} on ${shortDate(p.date)}`;
        return p.fixedProgram ? `Place ${name} on a day` : this.placeProgramLabel;
    }

    get placingProgramLabel() {
        return `${Word('program', this.words)} (required)`;
    }

    get choosePlacingLabel() {
        return `Choose ${aWord('program', this.words)}`;
    }

    /** The active programs, by name; nothing chosen at first (D102). */
    get placingOptions() {
        return this.programs
            .filter((p) => p.active !== false)
            .sort((a, b) => compareNames(nameOf(a), nameOf(b)))
            .map((p) => ({ id: p.id, name: nameOf(p), selected: p.id === this.placing.programId }));
    }

    get noPlacingProgram() {
        return !this.placing.programId;
    }

    /** While a program is being placed from its own panel, its editor steps aside for one line of what it is. */
    get showProgramForm() {
        return !this.placing;
    }

    get programSummary() {
        return programFacts(this.source, this.programId);
    }

    get showPlacingSelect() {
        return !this.placing.fixedProgram && this.hasPlacingOptions;
    }

    get showNoPrograms() {
        return !this.placing.fixedProgram && !this.hasPlacingOptions;
    }

    get placingDateField() {
        return !this.placing.fixedDate;
    }

    /** The day's actions show while nothing is being placed. */
    get dayActions() {
        return !this.placing;
    }

    get hasPlacingOptions() {
        return this.placingOptions.length > 0;
    }

    get noProgramsToPlace() {
        return this.hasPrograms
            ? `Every ${word('program', this.words)} is inactive. Tick Active on one under ${Word('programs', this.words)} to place it.`
            : `No ${word('programs', this.words)} yet. Add one under ${Word('programs', this.words)} first, then place it here.`;
    }

    get placingStartHint() {
        const p = this.placingProgram;
        return p && minutesOf(p.start) !== null ? `Blank: ${clock(p.start)}, its usual time` : 'Blank: its usual time';
    }

    get placingEndHint() {
        const p = this.placingProgram;
        return p && minutesOf(p.end) !== null ? `Blank: ${clock(p.end)}, its usual time` : 'Blank: its usual time';
    }

    get placingRepeatLabel() {
        return repeatChoice(this.placing.date);
    }

    get placingRepeatNote() {
        const held = this.programDays.find((d) => d.id === this.placing.id);
        return held && repeats(held) ? `Changes it on every day it repeats, from ${shortDate(held.date)}.` : '';
    }

    get placingSaveLabel() {
        return this.placing.id ? 'Save the change' : `Place the ${word('program', this.words)}`;
    }

    get savingPlacing() {
        return this.pending.placing ? 'true' : null;
    }

    get hasPlaceErrors() {
        return Object.keys(this.placeErrors).length > 0;
    }

    get placeErrorSummary() {
        const n = Object.keys(this.placeErrors).length;
        return n === 1 ? 'One thing to fix before saving.' : `${n} things to fix before saving.`;
    }

    get placeInvalid() {
        return Object.fromEntries(Object.keys(this.placeErrors).map((k) => [k, 'true']));
    }

    get placeDescribed() {
        return { programId: this.placeErrors.programId ? 'place-program-error' : null };
    }

    editPlacing(event) {
        const field = event.target.dataset.place;
        this.placing = { ...this.placing, [field]: event.target.value };
        const related = { programId: ['programId', 'date', 'start', 'end'], date: ['date', 'repeatUntil'], start: ['start', 'end'], end: ['start', 'end'], repeatUntil: ['repeatUntil', 'date'] }[field] ?? [field];
        if (related.some((k) => k in this.placeErrors)) this.placeErrors = Object.fromEntries(Object.entries(this.placeErrors).filter(([k]) => !related.includes(k)));
    }

    togglePlacingRepeat(event) {
        this.placing = { ...this.placing, repeats: event.target.checked };
        if ('repeatUntil' in this.placeErrors || 'date' in this.placeErrors) this.placeErrors = Object.fromEntries(Object.entries(this.placeErrors).filter(([k]) => !['repeatUntil', 'date'].includes(k)));
    }

    cancelPlacing() {
        const from = this.placing?.from;
        this.placing = null;
        this.placeErrors = {};
        this.focusAfter = from === 'program' ? '[data-action="place-day"]' : '[data-action="place-program"]';
    }

    /** SETUP-86: a placing saved with a token of its own, as kind 'programDay', settled by the answer and the records holding it. */
    savePlacing() {
        if (this.pending.placing) {
            this.status = 'Still saving…';
            return;
        }
        const d = this.placing;
        const errors = placementProblems(d, { data: this.source, words: this.words });
        this.placeErrors = errors;
        if (Object.keys(errors).length) {
            this.status = '';
            this.focusAfter = '.placing [aria-invalid="true"], .placing [data-invalid="true"]';
            return;
        }
        const held = this.programDays.find((x) => x.id === d.id);
        const record = d.id ? { id: d.id } : { programId: d.programId, date: d.date };
        Object.assign(record, { start: d.start || null, end: d.end || null }, repeatFields(d, held));
        const until = d.repeats ? d.repeatUntil : null;
        const before = new Set(this.programDays.map((x) => x.id));
        const holds = (data) => (data.programDays ?? []).some((x) => (d.id ? x.id === d.id : !before.has(x.id)) && x.programId === d.programId && x.date === d.date
            && (x.start || null) === record.start && (x.end || null) === record.end && (x.repeatUntil || null) === until);
        const name = nameOf(this.placingProgram);
        const when = `${shortDate(d.date)}${until ? `, every ${WEEKDAYS[weekdayOf(d.date) - 1]} until ${longDate(until)}` : ''}`;
        // ACT-75: a changed day that no longer runs on some dates takes their covers with it (the door removes them); said once saved.
        const now = held ? { ...held, date: d.date, repeatUntil: until, skippedDates: record.skippedDates ?? held.skippedDates } : null;
        const taken = held ? this.coversTakenOff(held, this.placedDates(held).filter((date) => !programDayOccurs(now, date))) : [];
        const withCovers = taken.length ? `; its ${this.coversCount(taken)} on the dates it no longer runs went with it` : '';
        this.send('placing', { type: 'saveRecord', kind: 'programDay', record }, holds, () => {
            if (this.placing?.token === d.token) {
                this.placing = null;
                this.focusAfter = d.from === 'program' ? '[data-action="place-day"]' : '[data-action="place-program"]';
            }
            this.status = d.id ? `Saved ${name} on ${when}${withCovers}.` : `Placed ${name} on ${when}.`;
        }, (why) => {
            this.status = `${name} wasn't ${d.id ? 'saved' : 'placed'}: ${why}. Your changes are still here to try again.`;
        });
    }

    askRemovePlaced(event) {
        if (this.placing) return;
        this.removingPlaced = event.currentTarget.dataset.id;
        this.focusAfter = `[data-confirm-placed="${this.removingPlaced}"]`;
    }

    keepPlaced() {
        const id = this.removingPlaced;
        this.removingPlaced = null;
        this.focusAfter = `[data-remove-placed="${id}"]`;
    }

    removePlacedKey(event) {
        if (event.key === 'Escape' && this.removingPlaced) {
            event.stopPropagation();
            this.keepPlaced();
        }
    }

    /** SETUP-91: removing a placed day: every day it repeats, or the only one. */
    removePlaced(event) {
        const { id } = event.currentTarget.dataset;
        const day = this.programDays.find((x) => x.id === id);
        const name = nameOf(this.programs.find((p) => p.id === day?.programId));
        const date = this.chosen;
        // ACT-75: the covers on the dates taken off go in the same all-or-nothing save, so Undo brings them all back.
        const covers = this.coversTakenOff(day, this.placedDates(day));
        const removed = { type: 'removeRecord', kind: 'programDay', id };
        const change = covers.length ? { type: 'saveRecords', changes: [removed, ...covers.map((c) => ({ type: 'removeRecord', kind: 'cover', id: c.id }))] } : removed;
        const gone = (data) => covers.every((c) => !(data.covers ?? []).some((x) => x.id === c.id));
        const withCovers = covers.length ? `, with its ${this.coversCount(covers)}` : '';
        this.removingPlaced = null;
        this.focusAfter = '.kv-panel-title';
        this.send(`remove-placed-${id}`, change, (data) => !(data.programDays ?? []).some((x) => x.id === id) && gone(data), () => {
            this.status = repeats(day) ? `Removed ${name} on every ${WEEKDAYS[weekdayOf(day.date) - 1]}${withCovers}.` : `Removed ${name} from ${shortDate(date)}${withCovers}.`;
        }, (why) => {
            this.status = `${name} wasn't removed: ${why}.`;
        });
    }

    /** SETUP-91: one day taken off a repeat, kept on the placed day as a day taken off, so the rest of the repeat stays (R27, as R23). */
    removePlacedOne(event) {
        const { id } = event.currentTarget.dataset;
        const day = this.programDays.find((x) => x.id === id);
        const name = nameOf(this.programs.find((p) => p.id === day?.programId));
        const date = this.chosen;
        const skippedDates = [...new Set([...(day.skippedDates ?? []), date])].sort();
        // ACT-75: that day's covers go with it, in the same all-or-nothing save.
        const covers = this.coversTakenOff(day, [date]);
        const saved = { type: 'saveRecord', kind: 'programDay', record: { id, skippedDates } };
        const change = covers.length ? { type: 'saveRecords', changes: [saved, ...covers.map((c) => ({ type: 'removeRecord', kind: 'cover', id: c.id }))] } : saved;
        const gone = (data) => covers.every((c) => !(data.covers ?? []).some((x) => x.id === c.id));
        const withCovers = covers.length ? ` with its ${this.coversCount(covers)}` : '';
        this.removingPlaced = null;
        this.focusAfter = '.kv-panel-title';
        this.send(`remove-placed-${id}`, change,
            (data) => (data.programDays ?? []).some((x) => x.id === id && (x.skippedDates ?? []).includes(date)) && gone(data),
            () => {
                this.status = `Took ${name} off ${shortDate(date)}${withCovers}; the rest of the repeat stays.`;
            },
            (why) => {
                this.status = `${name} wasn't taken off ${shortDate(date)}: ${why}.`;
            });
    }

    // ---------- the school's calendar, dropped in ----------

    chooseFile() {
        this.template.querySelector('input[type="file"]').click();
    }

    fileChosen(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) this.takeFile(file);
    }

    dragOver(event) {
        event.preventDefault();
        this.dragging = true;
    }

    dragLeave() {
        this.dragging = false;
    }

    drop(event) {
        event.preventDefault();
        this.dragging = false;
        const file = event.dataTransfer?.files?.[0];
        if (file) this.takeFile(file);
    }

    get dropClass() {
        return `drop${this.dragging ? ' drop_over' : ''}`;
    }

    /** Read the file here in the browser: it is never uploaded or sent anywhere (SETUP-43). */
    async takeFile(file) {
        if (this.pending.import) {
            this.fileProblem = 'Wait until the days being added are saved.';
            return;
        }
        this.askingAdd = false;
        this.edits = {};
        // A read that finishes after another file was taken, or the list was cleared, is ignored.
        const mine = ++this.reading;
        if (file.size > FILE_MAX) {
            this.file = null;
            this.fileProblem = `${file.name} is too big to be a school calendar. Export just the school year's events.`;
            return;
        }
        let bytes;
        try {
            bytes = await fileBytes(file);
        } catch {
            if (mine !== this.reading) return;
            this.file = null;
            this.fileProblem = `Kvell couldn't open ${file.name}. Try saving it again.`;
            return;
        }
        // A spreadsheet (.xlsx or .csv) becomes rows in kvellSheets, as the import's files do.
        if (mine !== this.reading) return;
        const kind = fileKind(file.name, decodeText(bytes.subarray(0, 64)));
        if (kind === 'csv' || kind === 'excel') {
            try {
                const { sheets } = await readSpreadsheet(file.name, bytes);
                if (mine !== this.reading) return;
                this.file = { name: file.name, sheets };
            } catch (e) {
                if (mine !== this.reading) return;
                this.file = null;
                this.fileProblem = e instanceof SheetError ? `${file.name}: ${e.message}` : `Kvell couldn't open ${file.name}. Try saving it again.`;
                return;
            }
        } else {
            this.file = { name: file.name, text: decodeText(bytes) };
        }
        const read = this.importView;
        this.fileProblem = read.problem ? `${file.name}: ${read.problem}` : '';
        if (read.problem) this.file = null;
        else this.focusAfter = '.review-title';
    }

    clearFile() {
        this.reading++; // a file still being read doesn't come back after Clear
        this.file = null;
        this.edits = {};
        this.askingAdd = false;
        this.fileProblem = '';
        this.status = 'The list was cleared; nothing was added.';
        this.focusAfter = '[data-action="choose-file"]';
    }

    /** The file's events read for the school year shown: a row each, with the days Kvell would add (the plan: kvellCalendarPlan). */
    get importView() {
        if (!this.file) return { events: [], rows: [], problem: null };
        const read = readCalendarFile(this.file.name, this.file, { zone: this.center.timeZone, yearStart: this.year });
        if (read.problem) return { events: [], rows: [], problem: read.problem };
        const plan = importPlan(read, { data: this.source, from: this.from, to: this.to, edits: this.edits });
        return { ...plan, events: read.events, problem: null, rows: plan.rows.map((r) => this.importRow(r)) };
    }

    /** One event's row as the table shows it: its guess to change, and whether it was read or changed. */
    importRow(r) {
        return {
            ...r,
            kinds: KINDS.map((k) => ({ ...k, selected: k.value === r.kind })),
            hasTime: r.kind === 'early' || r.kind === 'late',
            timeLabel: r.kind === 'early' ? 'Closes at' : 'Opens at',
            kindId: `${r.key}-kind`,
            said: r.edited ? 'Changed by you' : 'Read from the file, not checked yet',
            saidId: `${r.key}-said`,
            className: r.kind === 'none' ? 'row_ignored' : ''
        };
    }

    get hasFile() {
        return Boolean(this.file);
    }

    get review() {
        const view = this.importView;
        const days = view.rows.reduce((n, r) => n + r.adds.length, 0);
        const needTime = view.rows.filter((r) => r.problem).length;
        const notes = [...view.unread];
        if (view.outside) notes.unshift(`${plural(view.outside, 'event', 'events')} outside this school year ${view.outside === 1 ? 'is' : 'are'} not listed. Switch the year to see ${view.outside === 1 ? 'it' : 'them'}.`);
        if (view.unreadRows?.length) notes.unshift(unreadRowsNote(view.unreadRows));
        return {
            title: `From ${this.file.name}: ${plural(view.rows.length, 'event', 'events')} in this school year`,
            rows: view.rows,
            hasRows: view.rows.length > 0,
            notes: notes.map((text, i) => ({ key: `n${i}`, text })),
            days,
            addLabel: `Add ${plural(days, 'day', 'days')} to the calendar`,
            askText: `Add ${plural(days, 'day', 'days')} to the calendar? Each becomes a special day for the whole center.`,
            yesLabel: `Add ${plural(days, 'day', 'days')}`,
            nothing: days === 0,
            // Said beside Add, so an unavailable Add always has its reason in view.
            needTime: needTime
                ? `${plural(needTime, 'row needs', 'rows need')} a time before ${needTime === 1 ? 'its' : 'their'} days can be added.`
                : days === 0 ? 'Nothing to add: every day listed is already on the calendar, or not a closure.' : ''
        };
    }

    get addDisabled() {
        return this.review.nothing || this.pending.import ? 'true' : null;
    }

    editKind(event) {
        const { key } = event.target.dataset;
        const row = this.importView.rows.find((r) => r.key === key);
        this.edits = { ...this.edits, [key]: { kind: event.target.value, time: row.time } };
        this.askingAdd = false;
    }

    editTime(event) {
        const { key } = event.target.dataset;
        const row = this.importView.rows.find((r) => r.key === key);
        this.edits = { ...this.edits, [key]: { kind: row.kind, time: event.target.value } };
        this.askingAdd = false;
    }

    askAdd() {
        if (this.addDisabled) {
            this.status = this.pending.import ? 'Still adding…' : 'No days to add: every day listed is already on the calendar, or not a closure.';
            return;
        }
        this.askingAdd = true;
        this.focusAfter = '[data-action="add-yes"]';
    }

    keepChecking() {
        this.askingAdd = false;
        this.focusAfter = '[data-action="add-days"]';
    }

    addKey(event) {
        if (event.key === 'Escape') this.keepChecking();
    }

    /** The days ready to add, saved together as one change, answered once (SETUP-48). */
    addDays() {
        const rows = this.importView.rows;
        const records = rows.flatMap((r) => r.records);
        this.askingAdd = false;
        const holds = (data) => records.every((rec) => (data.center?.specialDays ?? []).some((x) => x.date === rec.date && (x.label ?? '').trim() === rec.label
            && Boolean(x.closed) === rec.closed && (x.openTime ?? null) === rec.openTime && (x.closeTime ?? null) === rec.closeTime && !(x.roomIds ?? []).length
            && (x.repeatUntil ?? null) === (rec.repeatUntil ?? null)));
        const n = rows.reduce((sum, r) => sum + r.adds.length, 0);
        this.send('import', { type: 'saveRecords', changes: records.map((record) => ({ type: 'saveRecord', kind: 'specialDay', record })) }, holds, () => {
            this.file = null;
            this.edits = {};
            this.status = `Added ${plural(n, 'day', 'days')} to the calendar.`;
            this.focusAfter = '.year-title';
        }, (why) => {
            this.status = `The days weren't all added: ${why}. The list is still here; any day that was added shows as already on the calendar.`;
        }, `Adding ${plural(n, 'day', 'days')}…`);
    }

    // ---------- shared ----------

    /** Ask the app to save, with a token of its own, answered through `saved`. */
    send(key, change, matches, done, failed, saying = 'Saving…') {
        const token = `year-${++tokens}`;
        this.pending = { ...this.pending, [key]: { token, change, matches, done, failed } };
        this.status = saying;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { ...change, token } } }));
    }

    renderedCallback() {
        if (this.editorFocus) {
            this.template.querySelector('c-kvell-special-day-editor')?.focusOn(this.editorFocus);
            this.editorFocus = null;
        }
        if (this.focusAfter) {
            const target = this.template.querySelector(this.focusAfter);
            this.focusAfter = null;
            if (target) target.focus();
        }
        // The school year's records: ask once for the dates not held (SETUP-49).
        const range = this.source?.range;
        if (!this.hasData || !range || (this.from >= range.from && this.to <= range.to)) return;
        const key = `${this.from}|${this.to}`;
        if (key === this.asked) return;
        this.asked = key;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: this.from, to: this.to } }));
    }
}
