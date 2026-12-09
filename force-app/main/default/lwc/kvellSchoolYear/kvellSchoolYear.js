import { LightningElement, api } from 'lwc';
import { weekdayOf, specialDayDates, programDayDates, programDayOccurs, openWeekdays, isOpenOn } from 'c/coverageRules';
import { word, Word, aWord, count } from 'c/kvellWords';
import { spoken, programLine, closedDayText } from 'c/kvellGrid';
import { clock, isDate, shortDate, shortDateYear, fullDate, monthDay, monthYear } from 'c/kvellDateTime';
import { NO_NAME, nameOf, compareNames, sortPlaces } from 'c/coveragePlaces';
import { holdsAll } from 'c/coverageHeld';
import { readCalendarFile, plusDays, fileKind } from 'c/kvellCalendarFile';
import { importPlan, KINDS } from 'c/kvellCalendarPlan';
import { fileBytes, readSpreadsheet, decodeText, SheetError } from 'c/kvellSheets';
import {
    WEEKDAYS, minutesOf, nameList, specialDayWords, specialDayLine, repeats, repeatWords, repeatChoice, repeatFields,
    placedHours, programProblems, programRecord, placementProblems, specialDayDraft
} from 'c/kvellCalendarRules';
import { start, resume, keptOf, madeFrom, typed, finish, answer, answerAway, cancel, follow, notSaved, heldReason, isWaiting, SAVED, SAVING, NOT_SAVED_YET, handOff, takeOrphans, undid } from 'c/kvellAutosave';
import { hasChanges, keep, kept, letGo } from 'c/kvellDraft';
import { NO_SAVES, send, settle, waiting, merge, aboutFor, idsOf, madeBy } from 'c/kvellSaveTracker';
import { NO_ERRORS, hasErrors, summaryWords } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked, escapeKeeps } from 'c/kvellAskFirst';
import { checkSpecialDay, openSpecial, finishSpecial, answerSpecial, confirmSpecial, followSpecial, sentDays, specialKey, clearsFor, takeBack, madeSpecial } from 'c/kvellSpecialDayEditor';

const CHOOSE_FILE = '[data-action="choose-file"]'; // the box's Choose a file, or the list's Choose another file
const FILE_KEY = 'calendar:file'; // a school-calendar file read and not added, held while the admin is away

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const FILE_MAX = 2 * 1024 * 1024; // a school's calendar is a few kilobytes; anything this big is something else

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

const pad = (n) => String(n).padStart(2, '0');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Fields judged together: a change to one clears the others' errors too.
const PROGRAM_RELATED = {
    where: ['where', 'roomId', 'place'],
    roomId: ['roomId', 'where'],
    place: ['place', 'where'],
    start: ['start', 'end'],
    end: ['start', 'end'],
    who: ['who', 'ageGroupId', 'childCount', 'staffNeeded'],
    ageGroupId: ['ageGroupId', 'who'],
    childCount: ['childCount', 'who'],
    staffNeeded: ['staffNeeded', 'who']
};
const PLACING_RELATED = { programId: ['programId', 'date', 'start', 'end'], date: ['date', 'repeatUntil'], start: ['start', 'end'], end: ['start', 'end'], repeatUntil: ['repeatUntil', 'date'], repeats: ['repeats', 'repeatUntil', 'date'] };
const groupOf = (related, field) => [related[field] ?? [field]];
// A placing's draft also says where it was opened from; those never change, and aren't saved.
const PLACING_UI = ['fixedProgram', 'fixedDate', 'from'];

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
    special = null; // the special day's editor in the panel (kvellAutosave), or null
    editorFocus = null; // 'first' or 'error': where focus goes in the special-day editor once drawn
    removing = NOT_ASKING; // the special day asking "Remove it?" (kvellAskFirst)
    status = '';
    saves = NO_SAVES; // removals, the file's days and saves of editors since closed, sent and not yet answered
    file = null; // the file dropped in: { name, text } for .ics, { name, sheets } for a spreadsheet
    reading = 0; // counts files taken, so only the latest one's read is shown
    fileProblem = '';
    readingName = ''; // the file being read, named in the drop box until its list is shown
    edits = {}; // the admin's changes to Kvell's guesses, by row key: { kind, time }
    askingAdd = false;
    dragging = false;
    dragDepth = 0; // drag enters less leaves over the card: Safari gives no reliable relatedTarget on drag events
    focusDate = null; // the year's one Tab stop, once the admin has moved it
    focusAfter = null;
    asked = '';
    programId = null; // the special program whose editor is in the panel ('new' for one being added)
    programEd = null; // its editor (kvellAutosave)
    removingProgram = false; // the program asking "Remove it?"
    placingEd = null; // a program being placed on a day, or a placed day being changed (kvellAutosave)
    removingPlaced = null; // the placed day asking "Remove it?"
    leaving = false; // the screen is going: nothing more can be sent from it

    @api
    get data() {
        return this.source;
    }
    set data(value) {
        this.source = value;
        // Each open editor follows the records: fields not typed in show what they hold (SHOW-134).
        if (this.special) this.special = followSpecial(this.special, value);
        this.adoptMade(value);
        const held = this.heldProgram;
        if (this.programEd && held) this.programEd = this.followed(this.programEd, this.programDraft(held), nameOf(held));
        const day = this.placingEd && this.programDays.find((d) => d.id === this.placing.id);
        if (day) this.placingEd = this.followed(this.placingEd, this.placedDraft(day, this.placing), nameOf(this.placingProgram));
    }

    /**
     * A new special day, program or placing whose save was refused, or whose outcome can't be told,
     * may have been made all the same: on every reload it is looked for (as it would be found once
     * made) and, once there, adopted. Its editor then changes it, its Add or Place gone, and a change
     * typed since goes to it (SHOW-134).
     */
    adoptMade(data) {
        if (this.special?.adopted) {
            this.special = { ...this.special, adopted: false };
            this.finishSpecialNow(false);
        }
        const program = this.programEd;
        if (program?.making && this.programId === 'new') {
            const made = madeFrom(program, data?.programs ?? [], (x) => (x.name ?? '').trim() === program.making.name);
            if (made) {
                this.programId = made.id;
                this.programEd = this.adopted(program, made.id, this.programDraft(made));
                this.finishProgram(false);
            }
        }
        const placing = this.placingEd;
        if (placing?.making && !placing.ed.draft.id) {
            const d = placing.ed.draft;
            const made = madeFrom(placing, data?.programDays ?? [], (x) => x.programId === d.programId && x.date === d.date);
            if (made) {
                this.placingEd = this.adopted(placing, made.id, this.placedDraft(made, { ...d, id: made.id }));
                this.finishPlacing(false);
            }
        }
    }

    /** An editor on a new one, now on the record made: held no more, nothing waiting to make it again. */
    adopted(st, id, stored) {
        return { ...st, ed: { draft: { ...st.ed.draft, id }, baseline: stored }, held: '', refusedDraft: undefined, conflicts: [], making: undefined, status: '' };
    }

    /** An editor following the records, its words said in the status line when what was typed met a change made elsewhere. */
    followed(st, stored, who) {
        const next = follow(st, stored, who);
        if (next !== st && next.status !== st.status) this.status = next.status;
        return next;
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
     * hold it; otherwise not, and what was being saved stays, "Not saved yet", to try again. Only the
     * answer to a save's own token settles it (kvellSaveTracker).
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (undid(value) && this.status === SAVED) this.status = ''; // SHOW-134: an Undo makes "Saved." stale
        if (!value?.token) return;
        const records = this.source ?? {};
        if (this.special) {
            const out = answerSpecial(this.special, value, records);
            if (out.settled) {
                this.special = followSpecial(out.st, records);
                const label = out.st.ed.draft.label?.trim() || 'The special day';
                this.status = out.settled.ok && out.st.status === SAVED ? `Saved ${label}.` : out.st.status;
                if (out.settled.again) this.finishSpecialNow(false);
                return;
            }
        }
        for (const which of ['programEd', 'placingEd']) {
            const st = this[which];
            const about = aboutFor(st?.saves, value);
            if (!about) continue;
            const confirmed = value.ok && !about.matches(records) ? { ...value, ok: false, error: "Salesforce didn't confirm it" } : value;
            // Refused (perhaps over someone else's change): fields not typed take what the records hold now (D93).
            const out = answer(st, confirmed, this.storedFor(which, st.ed.draft, records));
            this[which] = out.st;
            about.settle(out.settled, records);
            if (out.settled.again) this[which === 'programEd' ? 'finishProgram' : 'finishPlacing'](false);
            return;
        }
        // A save of an editor since closed is still answered here (SHOW-134): "Saved.", or not
        // saved, its draft kept as typed for when it is opened again.
        const away = aboutFor(this.saves, value);
        if (away?.key && away.draft) {
            const confirmed = away.specialDay
                ? confirmSpecial(away, value, records)
                : value.ok && away.matches && !away.matches(records) ? { ...value, ok: false, error: "Salesforce didn't confirm it" } : value;
            const out = answerAway(this.saves, confirmed);
            this.saves = out.saves;
            if (out.kept) keep(away.key, out.kept);
            if (out.settled.ok && out.settled.isNew) this.rekeyMade(out.settled, records);
            this.status = out.status;
            // A change finished after it, kept when the editor closed, goes now (SHOW-134).
            if (out.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
            return;
        }
        const { saves, settled } = settle(this.saves, value);
        if (!settled) return;
        this.saves = saves;
        if (!settled.done) {
            this.status = settled.ok ? SAVED : `${settled.name || 'That change'} wasn't saved.`;
            return;
        }
        if (settled.ok && (settled.matches?.(records) ?? true)) settled.done();
        else settled.failed?.((!settled.ok && typeof value.error === 'string' && value.error.trim() ? settled.why : '') || "Salesforce didn't confirm it");
    }

    /** A program's or placed day's draft as the records now hold it, or undefined for one not made yet. */
    storedFor(which, draft, records) {
        if (!draft?.id) return undefined;
        if (which === 'programEd') {
            const held = (records.programs ?? []).find((p) => p.id === draft.id);
            return held ? this.programDraft(held) : undefined;
        }
        const day = (records.programDays ?? []).find((d) => d.id === draft.id);
        return day ? this.placedDraft(day, draft) : undefined;
    }

    /**
     * A new special day, program or placing made after its editor closed, with a change kept after
     * it: that draft now belongs to the record made, so opening it brings it back (never made twice).
     */
    rekeyMade(settled, records) {
        const later = kept(settled.key);
        if (!later) return;
        const sent = settled.draft;
        let made;
        let stored;
        if (settled.specialDay) {
            made = madeBy(records.center?.specialDays, settled.known, (x) => x.date === sent.date && (x.label ?? '').trim() === (sent.label ?? '').trim());
            stored = made && specialDayDraft(made);
        } else if (settled.key.startsWith('calendar:program:')) {
            made = madeBy(records.programs, settled.known, (x) => (x.name ?? '').trim() === (sent.name ?? '').trim());
            stored = made && this.programDraft(made);
        } else {
            made = madeBy(records.programDays, settled.known, (x) => x.programId === sent.programId && x.date === sent.date);
            stored = made && this.placedDraft(made, sent);
        }
        if (!made) return;
        letGo(settled.key);
        const key = settled.specialDay ? specialKey(stored) : settled.key.startsWith('calendar:program:') ? `calendar:program:${made.id}` : this.placingKey(stored);
        keep(key, { draft: { ...later.draft, id: made.id, ...(settled.specialDay ? { original: stored.original } : {}) }, baseline: stored });
    }

    /**
     * Leaving: the Calendar never asks (D108, SHOW-35). Nothing can be sent from a screen no longer
     * shown, so each open editor's draft not saved is kept as it is, for when the admin comes back.
     */
    disconnectedCallback() {
        this.leaving = true;
        this.closeEditors();
        // Every save still waiting goes to the frame, which answers it: nothing is lost with the
        // screen (SHOW-134); the Calendar shown again takes its own back.
        handOff(this.saves);
        this.saves = NO_SAVES;
        // A school-calendar file read and not yet added is held too, for when the admin comes back
        // (SETUP-43, SHOW-134); never while its days are being added.
        if (this.file && !this.addingDays) keep(FILE_KEY, { draft: { file: this.file, edits: this.edits }, baseline: {} });
        else letGo(FILE_KEY);
    }

    /** Back on the Calendar: a file read and not added comes back as it was, with the admin's changes to it. */
    connectedCallback() {
        // Saves handed to the frame when the Calendar last went, still waiting: back here, so an
        // editor opened again takes its own back and nothing is sent or made twice (SHOW-134).
        this.leaving = false;
        this.saves = merge(this.saves, takeOrphans((key) => key.startsWith('calendar:') || key.startsWith('specialDay:')));
        const held = kept(FILE_KEY);
        if (!held) return;
        letGo(FILE_KEY);
        this.file = held.draft.file;
        this.edits = held.draft.edits ?? {};
        this.status = `The list from ${this.file.name} is still here; nothing from it is added yet.`;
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
            out.push({ key: first, title: monthYear(first), cells, notes: said, programNotes: programSaid });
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
        if (n.first === n.last) return monthDay(n.first);
        const span = `${monthDay(n.first)} to ${Number(n.last.slice(8))}`;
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

    /** Another day: whatever is open gives way without a word, what can be saved saved and the rest kept (SHOW-134). */
    chooseDay(event) {
        const date = event.currentTarget.dataset.date;
        if (date !== this.chosen) this.closeEditors();
        this.closeProgram();
        this.chosen = date;
        this.focusDate = date;
        this.removing = NOT_ASKING;
        this.removingPlaced = null;
        this.status = '';
        this.focusAfter = '.kv-panel-title';
    }

    /** Every editor open in the panel goes: its change finished, a draft that can't be saved kept for when it opens again. */
    closeEditors() {
        this.closeSpecialEditor();
        this.closePlacing();
        this.closeProgram();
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
                asking: isAsked(this.removing, d.id),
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
        const many = programs ? count(programs, 'program', this.words) : '';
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

    /** Close puts the panel away; whatever is open in it gives way without a word (SHOW-134). */
    closePanel() {
        const programId = this.programId;
        this.closeEditors();
        this.removingPlaced = null;
        if (programId) {
            this.focusAfter = programId === 'new' || !this.programs.some((p) => p.id === programId) ? '[data-action="add-program"]' : `[data-program="${programId}"]`;
            return;
        }
        const date = this.chosen;
        this.chosen = null;
        this.removing = NOT_ASKING;
        this.focusAfter = `.day[data-date="${date}"]`;
    }

    /** Escape closes the placing open, or else the panel, returning focus to the day (the special-day editor closes itself on Escape). */
    panelKey(event) {
        if (event.key !== 'Escape' || !this.panelOpen || this.removing || this.removingPlaced || this.removingProgram) return;
        if (this.placingEd) {
            this.closePlacingByHand();
            return;
        }
        this.closePanel();
    }

    addSpecial() {
        this.openEditor(null);
    }

    changeSpecial(event) {
        const id = event.currentTarget.dataset.id;
        if (this.editor?.id === id) return;
        this.openEditor(this.specialDays.find((x) => x.id === id));
    }

    /**
     * The shared special-day editor (D109) opens on a day (or a new one on the chosen date), its name
     * taking focus; a draft kept from before comes back as it was, checked again (SHOW-134).
     */
    openEditor(held) {
        this.closeSpecialEditor();
        this.closePlacing();
        this.removing = NOT_ASKING;
        this.editorFocus = 'first';
        // Its save still waiting from before it was closed comes back to it: never sent twice (SHOW-134).
        const fresh = specialDayDraft(held ?? null, this.chosen);
        const back = takeBack(this.saves, specialKey(fresh, this.chosen), fresh);
        if (back.st) {
            this.saves = back.saves;
            this.special = back.st;
            this.status = SAVING;
            return;
        }
        // A new day pressed before the admin left: the day made since, never a second Add (SHOW-134).
        const made = held ? { st: null, lost: false } : madeSpecial(this.chosen, this.source);
        if (made.st) {
            this.special = followSpecial(made.st, this.source);
            this.status = '';
            this.finishSpecialNow(false);
            return;
        }
        this.special = followSpecial(openSpecial(held, this.chosen, this.chosen), this.source);
        this.status = made.lost ? this.lostWords('special day') : '';
        if (hasChanges(this.special.ed) && heldReason(this.special) !== 'refused') this.finishSpecialNow(false);
    }

    /** The special day in the editor (D109). */
    get editor() {
        return this.special?.ed?.draft ?? null;
    }

    get editorErrors() {
        return this.special?.errors ?? NO_ERRORS;
    }

    get editorHeld() {
        return heldReason(this.special);
    }

    get editing() {
        return Boolean(this.special || this.placingEd);
    }

    /**
     * SETUP-7, D109: new special days sent and not yet in the records (a file's days being added, and a
     * day sent from an editor since closed, included), which the editor checks against; not its own.
     */
    get sentDays() {
        return sentDays([this.saves], this.source);
    }

    editDraft(event) {
        const { draft, clears } = event.detail;
        let st = this.special;
        for (const field of Object.keys(draft)) {
            if (draft[field] !== st.ed.draft[field]) st = typed(st, field, draft[field], [clearsFor(field)]);
        }
        this.special = { ...st, errors: Object.fromEntries(Object.entries(st.errors).filter(([k]) => !clears.includes(k))) };
    }

    finishSpecialEvent(event) {
        this.finishSpecialNow(event.detail.focus, event.detail.byHand);
    }

    /**
     * The editor's change finished: sent when it can be saved (SETUP-6), its errors shown otherwise.
     * A new day is made only by its press, Add special day (`byHand`).
     */
    finishSpecialNow(focus, byHand = false) {
        if (!this.special) return;
        // Asked for by hand (Enter, Try again) with nothing changed, it is still checked, so its problems are said.
        if (focus && !hasChanges(this.special.ed)) {
            const { errors } = checkSpecialDay(this.special.ed.draft, { data: this.source, words: this.words, sent: this.sentDays });
            if (hasErrors(errors)) {
                this.special = { ...this.special, errors };
                this.status = '';
                this.editorFocus = 'error';
                return;
            }
        }
        const out = finishSpecial(this.special, { data: this.source, words: this.words, sent: this.sentDays, key: specialKey(this.special.ed.draft, this.chosen), byHand });
        this.special = out.st;
        if (out.change) {
            letGo(specialKey(out.st.ed.draft, this.chosen));
            this.status = out.st.status;
            this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
        } else if (hasErrors(out.st.errors)) {
            this.status = '';
            if (focus) this.editorFocus = 'error';
        }
    }

    /** The editor goes: its change finished, a draft that can't be saved kept, a save still waiting still counted (SETUP-7). */
    closeSpecialEditor() {
        if (!this.special) return;
        // A refused change isn't sent again by moving on: Try again does that.
        if (!this.leaving && heldReason(this.special) !== 'refused') this.finishSpecialNow(false);
        const st = this.special;
        const key = specialKey(st.ed.draft, this.chosen);
        if (notSaved(st)) keep(key, keptOf(st));
        else letGo(key);
        if (isWaiting(st)) this.saves = merge(this.saves, st.saves);
        this.special = null;
    }

    /** Cancel drops what wasn't saved: a day back as saved, a new one never made closes. */
    cancelSpecial() {
        const st = cancel(this.special);
        letGo(specialKey(st.ed.draft, this.chosen));
        this.status = 'Your changes were dropped; nothing was saved.';
        if (st.ed.draft.id) {
            this.special = st;
            this.editorFocus = 'first';
            return;
        }
        this.special = st;
        this.closeSpecialEditor();
        this.focusAfter = '[data-action="add-special"]';
    }

    closeSpecial() {
        this.closeSpecialEditor();
        this.focusAfter = '[data-action="add-special"]';
    }

    /** Sent with a token of its own (kvellSaveTracker); `done` or `failed` says how it went, once its answer comes. */
    sendChange(change, about, saying = 'Saving…') {
        const out = send(this.saves, change, about, 'year');
        this.saves = out.saves;
        this.status = saying;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    askRemove(event) {
        const { id } = event.currentTarget.dataset;
        this.removing = ask(id, 'Remove it?');
        this.focusAfter = `[data-confirm="${id}"]`;
    }

    keepSpecial() {
        const id = this.removing?.id;
        this.removing = NOT_ASKING;
        this.focusAfter = `[data-remove="${id}"]`;
    }

    removeKey(event) {
        if (this.removing && escapeKeeps(event)) this.keepSpecial();
    }

    removeSpecial(event) {
        const { id } = event.currentTarget.dataset;
        const label = this.specialDays.find((x) => x.id === id)?.label?.trim() || 'Special day';
        this.removing = NOT_ASKING;
        if (this.editor?.id === id) {
            letGo(specialKey(this.editor));
            this.special = null;
        }
        this.focusAfter = '.kv-panel-title';
        this.sendChange({ type: 'removeRecord', kind: 'specialDay', id }, {
            matches: (data) => !(data.center?.specialDays ?? []).some((x) => x.id === id),
            done: () => {
                this.status = `Removed ${label}.`;
            },
            failed: (why) => {
                this.status = `${label} wasn't removed: ${why}.`;
            }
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
        this.removing = NOT_ASKING;
        this.focusAfter = '.kv-panel-title';
        this.sendChange({ type: 'saveRecord', kind: 'specialDay', record: { id, skippedDates } }, {
            matches: (data) => (data.center?.specialDays ?? []).some((x) => x.id === id && (x.skippedDates ?? []).includes(date)),
            done: () => {
                this.status = `Removed ${label} on ${shortDate(date)} only; the rest of the repeat stays.`;
            },
            failed: (why) => {
                this.status = `${label} wasn't removed from ${shortDate(date)}: ${why}.`;
            }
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

    addProgram() {
        this.openProgram('new');
    }

    chooseProgram(event) {
        const id = event.currentTarget.dataset.program;
        if (id === this.programId) return;
        this.openProgram(id);
    }

    /** A program's editor opens; whatever was open gives way without a word, and a draft kept from before comes back (SHOW-134). */
    openProgram(id) {
        this.closeEditors();
        this.chosen = null;
        this.removing = NOT_ASKING;
        this.removingPlaced = null;
        this.programId = id;
        const held = this.programs.find((p) => p.id === id);
        // Its save still waiting from before it was closed comes back to it: never sent twice (SHOW-134).
        const taken = takeBack(this.saves, `calendar:program:${id}`, this.programDraft(held));
        if (taken.st) {
            this.saves = taken.saves;
            this.programEd = taken.st;
            this.removingProgram = false;
            this.status = SAVING;
            this.focusAfter = '.kv-panel-title';
            return;
        }
        const back = kept(`calendar:program:${id}`);
        // A new program pressed before the admin left: the program made since, never a second Add (SHOW-134).
        const made = id === 'new' && madeFrom(back, this.programs, (x) => (x.name ?? '').trim() === back.making.name);
        if (made) {
            letGo('calendar:program:new');
            this.programId = made.id;
            this.programEd = resume({ draft: { ...back.draft, id: made.id }, baseline: this.programDraft(made) });
            this.removingProgram = false;
            this.status = '';
            this.focusAfter = '.kv-panel-title';
            this.finishProgram(false);
            return;
        }
        this.programEd = back ? resume(back) : start(this.programDraft(held));
        if (back && held) this.programEd = follow(this.programEd, this.programDraft(held), nameOf(held));
        this.removingProgram = false;
        this.status = id === 'new' && back?.making ? this.lostWords(word('program', this.words)) : '';
        this.focusAfter = '.kv-panel-title';
        if (back && heldReason(this.programEd) !== 'refused') this.finishProgram(false);
    }

    /** The program's editor goes: its change finished, a draft that can't be saved kept (SHOW-134). */
    closeProgram() {
        if (this.programEd) {
            if (!this.leaving && this.programHeld !== 'refused') this.finishProgram(false);
            const st = this.programEd;
            const key = `calendar:program:${this.programId}`;
            if (notSaved(st)) keep(key, keptOf(st));
            else letGo(key);
            if (isWaiting(st)) this.saves = merge(this.saves, st.saves);
        }
        this.programId = null;
        this.programEd = null;
        this.removingProgram = false;
    }

    get program() {
        return this.programEd?.ed?.draft ?? null;
    }

    get programErrors() {
        return this.programEd?.errors ?? NO_ERRORS;
    }

    get programHeld() {
        return heldReason(this.programEd);
    }

    get programRefused() {
        return this.programHeld === 'refused';
    }

    get notSavedYet() {
        return NOT_SAVED_YET;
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
        if (this.isNewProgram) return NOT_SAVED_YET;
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
        return hasErrors(this.programErrors);
    }

    get programErrorSummary() {
        return summaryWords(this.programErrors);
    }

    /** A key typed in a box: kept, not sent. */
    typeProgram(event) {
        this.programEd = typed(this.programEd, event.target.dataset.program, event.target.value, groupOf(PROGRAM_RELATED, event.target.dataset.program));
    }

    /** A box left, a time read or a box ticked: the program's change is finished (SHOW-134). */
    editProgram(event) {
        this.pickProgram(event);
        this.finishProgram(false);
    }

    /** A choice moved in a list or among radios: kept as it moves (arrow keys step through it), not finished yet. */
    pickProgram(event) {
        const field = event.target.dataset.program;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        if (value !== this.program[field]) this.programEd = typed(this.programEd, field, value, groupOf(PROGRAM_RELATED, field));
    }

    /** A list, or a group of radios, left: its choice is finished. */
    leaveProgramChoice(event) {
        if (event.currentTarget.contains?.(event.relatedTarget)) return;
        this.finishProgram(false);
    }

    /** Enter in a box finishes the program's change at once, focus going to anything left to fix; a new one is made only by its press. */
    programKey(event) {
        if (event.key !== 'Enter' || event.target.tagName === 'BUTTON') return;
        event.preventDefault();
        this.finishProgram(true, this.programId !== 'new');
    }

    /** Add special program: the new one is made now, or focus goes to what to fix. */
    addProgramNow() {
        this.finishProgram(true, true);
    }

    /** Cancel drops what wasn't saved: a program back as saved, a new one never made closes. */
    cancelProgram() {
        const id = this.programId;
        letGo(`calendar:program:${id}`);
        this.programEd = cancel(this.programEd);
        this.status = 'Your changes were dropped; nothing was saved.';
        if (id !== 'new') {
            this.focusAfter = '.kv-panel-title';
            return;
        }
        this.closeProgram();
        this.focusAfter = '[data-action="add-program"]';
    }

    tryProgramAgain() {
        this.finishProgram(true, true);
    }

    /**
     * SETUP-84: a change finished in the program's editor is sent when it can be saved, with a token of
     * its own, settled only by the answer to it and the records holding it. A new one is made only by
     * its press, Add special program (`byHand`), then stays open as itself, ready to be placed on days.
     */
    finishProgram(focus, byHand = false) {
        if (!this.programEd) return;
        // Asked for by hand (Enter) with nothing changed, it is still checked, so its problems are said.
        if (focus && !hasChanges(this.programEd.ed)) {
            const errors = programProblems(this.program, { data: this.source, words: this.words });
            if (hasErrors(errors)) {
                this.programEd = { ...this.programEd, errors };
                this.status = '';
                this.focusAfter = '.program-form [aria-invalid="true"], .program-form [data-invalid="true"]';
                return;
            }
        }
        const before = idsOf(this.programs);
        const id = this.programId;
        const norm = (v) => (v === '' || v === undefined ? null : v);
        const num = (v) => (norm(v) === null ? null : Number(v));
        // What was last sent, so the records are checked for it (a change sent later, once this editor has
        // closed, is checked for itself: SHOW-134).
        let sent = null;
        const out = finish(this.programEd, {
            byHand,
            // Once its press has sent it, changes finished while it is being made go after it.
            explicit: id === 'new' && !isWaiting(this.programEd),
            check: (d) => {
                const errors = programProblems(d, { data: this.source, words: this.words });
                if (hasErrors(errors)) return { errors, record: null };
                sent = programRecord(d);
                return { errors: NO_ERRORS, record: sent };
            },
            change: (r) => ({ type: 'saveRecord', kind: 'program', record: r }),
            about: {
                key: `calendar:program:${id}`,
                // A new one: found again once made, never made twice (SHOW-134).
                isNew: id === 'new',
                known: before,
                matches: (data) => Boolean(find(data)),
                settle: (settled, data) => {
                    const saved = find(data);
                    if (this.programId === id && settled.ok && id === 'new' && saved) {
                        // A new program stays open as itself, ready to be placed on days.
                        this.programId = saved.id;
                        const draft = { ...this.programEd.ed.draft, id: saved.id };
                        this.programEd = { ...this.programEd, ed: { draft, baseline: { ...this.programEd.ed.baseline, id: saved.id } } };
                        this.focusAfter = '[data-action="place-day"]';
                    } else if (this.programId === id && id === 'new') {
                        // Made but not as sent: still the one to change from now on, never made twice.
                        const made = madeBy(this.programs, before, (x) => (x.name ?? '').trim() === sent.name);
                        if (made) {
                            this.programId = made.id;
                            const draft = { ...this.programEd.ed.draft, id: made.id };
                            this.programEd = { ...this.programEd, ed: { draft, baseline: { ...this.programEd.ed.baseline, id: made.id } } };
                        }
                    }
                    this.status = settled.ok
                        ? id === 'new' ? `Saved ${sent.name}. Place it on the days it runs.` : `Saved ${sent.name}.`
                        : this.programEd?.status ?? `${sent.name} wasn't saved.`;
                }
            },
            name: (this.program.name ?? '').trim() || this.addProgramLabel,
            prefix: 'program'
        });
        const same = (x) => (x.name ?? '').trim() === sent.name && (x.active !== false) === sent.active && norm(x.roomId) === sent.roomId
            && norm(typeof x.place === 'string' ? x.place.trim() : x.place) === sent.place && x.start === sent.start && x.end === sent.end
            && norm(x.ageGroupId) === sent.ageGroupId && num(x.childCount) === sent.childCount && num(x.staffNeeded) === sent.staffNeeded;
        const find = (data) => (data.programs ?? []).find((x) => (sent.id ? x.id === sent.id : !before.has(x.id)) && same(x));
        this.programEd = out.st;
        if (out.change) {
            letGo(`calendar:program:${id}`);
            this.status = out.st.status;
            this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
        } else if (hasErrors(out.st.errors)) {
            this.status = '';
            if (focus) this.focusAfter = '.program-form [aria-invalid="true"], .program-form [data-invalid="true"]';
        }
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
        return `It has ${count(this.programCovers.length, 'cover', this.words)} placed, so it can't be removed. Untick Active to stop it running.`;
    }

    get removeProgramAsk() {
        const n = this.programDays.filter((d) => d.programId === this.programId).reduce((sum, d) => sum + this.placedCount(d), 0);
        return `Remove ${this.programTitle}${n ? ` and the ${plural(n, 'day', 'days')} it is placed on` : ''}? Undo brings ${n ? 'them' : 'it'} back.`;
    }

    get removeProgramLabel() {
        return `Remove the ${word('program', this.words)}`;
    }

    askRemoveProgram() {
        this.finishProgram(false);
        this.removingProgram = true;
        this.focusAfter = '[data-confirm-program]';
    }

    keepProgram() {
        this.removingProgram = false;
        this.focusAfter = '[data-action="remove-program"]';
    }

    removeProgramKey(event) {
        if (this.removingProgram && escapeKeeps(event)) this.keepProgram();
    }

    removeProgram() {
        const id = this.programId;
        const name = this.programTitle;
        this.removingProgram = false;
        this.sendChange({ type: 'removeRecord', kind: 'program', id }, {
            matches: (data) => !(data.programs ?? []).some((p) => p.id === id),
            done: () => {
                if (this.programId === id) {
                    letGo(`calendar:program:${id}`);
                    this.placingEd = null;
                    this.programEd = null;
                    this.programId = null;
                }
                this.status = `Removed ${name}.`;
                this.focusAfter = '[data-action="add-program"]';
            },
            failed: (why) => {
                this.status = `${name} wasn't removed: ${why}.`;
            }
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
            .sort((a, b) => String(a.date).localeCompare(String(b.date)) || compareNames(a.who, b.who) || String(a.start).localeCompare(String(b.start)));
    }

    /** "1 cover", "3 covers", in the center's words. */
    coversCount(covers) {
        return count(covers.length, 'cover', this.words);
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
        this.openPlacing({ programId: '', date: this.chosen, fixedProgram: false, fixedDate: true, start: '', end: '', repeats: false, repeatUntil: '', skippedDates: [], from: 'day' });
    }

    /** SETUP-86: from a program's panel: the program is that one, and the date is the admin's to choose; the program's own change is finished first. */
    placeFromProgram() {
        this.finishProgram(false);
        this.openPlacing({ programId: this.programId, date: '', fixedProgram: true, fixedDate: false, start: '', end: '', repeats: false, repeatUntil: '', skippedDates: [], from: 'program' });
    }

    /** A placed day's draft from its record, keeping where the editor was opened from. */
    placedDraft(day, ui) {
        return {
            id: day.id, programId: day.programId, date: day.date, start: day.start || '', end: day.end || '',
            repeats: repeats(day), repeatUntil: day.repeatUntil || '', skippedDates: day.skippedDates ?? [],
            ...Object.fromEntries(PLACING_UI.map((k) => [k, ui[k]]))
        };
    }

    changePlaced(event) {
        const day = this.programDays.find((d) => d.id === event.currentTarget.dataset.id);
        this.openPlacing(this.placedDraft(day, { fixedProgram: true, fixedDate: true, from: 'day' }));
    }

    /** The placing editor opens; one open gives way without a word, and a draft kept from before comes back (SHOW-134). */
    openPlacing(draft) {
        this.closeSpecialEditor();
        this.closePlacing();
        const key = this.placingKey(draft);
        this.removingPlaced = null;
        this.removing = NOT_ASKING;
        this.focusAfter = '.placing-title';
        // Its save still waiting from before it was closed comes back to it: never placed twice (SHOW-134).
        const taken = takeBack(this.saves, key, draft);
        if (taken.st) {
            this.saves = taken.saves;
            this.placingEd = taken.st;
            this.status = SAVING;
            return;
        }
        const back = kept(key);
        // A new placing pressed before the admin left: the placed day made since, never placed twice (SHOW-134).
        const made = !draft.id && madeFrom(back, this.programDays, (x) => x.programId === back.draft.programId && x.date === back.draft.date);
        if (made) {
            letGo(key);
            this.placingEd = resume({ draft: { ...back.draft, id: made.id }, baseline: this.placedDraft(made, back.draft) });
            this.status = '';
            this.finishPlacing(false);
            return;
        }
        this.placingEd = back ? resume(back) : start(draft);
        this.status = !draft.id && back?.making ? "The placing isn't in the list. Check the days placed before you press Place it again." : '';
        if (back && heldReason(this.placingEd) !== 'refused') this.finishPlacing(false);
    }

    /** A new one pressed before the admin left that isn't in the records: check before pressing again. */
    lostWords(what) {
        return `The new ${what} isn't in the list. Check the list before you press Add ${what} again.`;
    }

    placingKey(draft) {
        return `calendar:placing:${draft.id ?? `new:${draft.from}:${draft.from === 'day' ? draft.date : draft.programId}`}`;
    }

    /** The placing editor goes: its change finished, a draft that can't be saved kept (SHOW-134). */
    closePlacing() {
        if (!this.placingEd) return;
        if (!this.leaving && this.placingHeld !== 'refused') this.finishPlacing(false);
        const st = this.placingEd;
        const key = this.placingKey(st.ed.draft);
        if (notSaved(st)) keep(key, keptOf(st));
        else letGo(key);
        if (isWaiting(st)) this.saves = merge(this.saves, st.saves);
        this.placingEd = null;
    }

    /** Close (or Escape) puts the placing away, focus going back to the button that opened it. */
    closePlacingByHand() {
        const from = this.placing?.from;
        this.closePlacing();
        this.focusAfter = from === 'program' ? '[data-action="place-day"]' : '[data-action="place-program"]';
    }

    get placing() {
        return this.placingEd?.ed?.draft ?? null;
    }

    get placeErrors() {
        return this.placingEd?.errors ?? NO_ERRORS;
    }

    get placingHeld() {
        return heldReason(this.placingEd);
    }

    get placingRefused() {
        return this.placingHeld === 'refused';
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

    get hasPlaceErrors() {
        return hasErrors(this.placeErrors);
    }

    get placeErrorSummary() {
        return summaryWords(this.placeErrors);
    }

    get placeInvalid() {
        return Object.fromEntries(Object.keys(this.placeErrors).map((k) => [k, 'true']));
    }

    get placeDescribed() {
        return { programId: this.placeErrors.programId ? 'place-program-error' : null };
    }

    /** A date or time read: the placing's change is finished (SHOW-134). */
    editPlacing(event) {
        this.pickPlacing(event);
        this.finishPlacing(false);
    }

    /** A program picked in the list: kept as the list moves (arrow keys step through it); finished once the list is left. */
    pickPlacing(event) {
        const field = event.target.dataset.place;
        if (event.target.value !== this.placing[field]) this.placingEd = typed(this.placingEd, field, event.target.value, groupOf(PLACING_RELATED, field));
    }

    leavePlacingChoice() {
        this.finishPlacing(false);
    }

    /** Place it: the new placing is made now, or focus goes to what to fix. */
    placeItNow() {
        this.finishPlacing(true, true);
    }

    /** A new placing is made only by its press (SHOW-134). */
    get isNewPlacing() {
        return !this.placing?.id;
    }

    togglePlacingRepeat(event) {
        this.placingEd = typed(this.placingEd, 'repeats', event.target.checked, groupOf(PLACING_RELATED, 'repeats'));
        this.finishPlacing(false);
    }

    /** Cancel drops what wasn't saved: a placed day back as saved, a new placing never made closes. */
    cancelPlacing() {
        const st = this.placingEd;
        letGo(this.placingKey(st.ed.draft));
        this.placingEd = cancel(st);
        this.status = 'Your changes were dropped; nothing was saved.';
        if (st.ed.draft.id) return;
        this.closePlacingByHand();
    }

    /** Enter in a box finishes the placing's change at once, focus going to anything left to fix. */
    placingEnter(event) {
        if (event.key !== 'Enter' || event.target.tagName === 'BUTTON') return;
        event.preventDefault();
        this.finishPlacing(true, Boolean(this.placing?.id));
    }

    tryPlacingAgain() {
        this.finishPlacing(true, true);
    }

    /**
     * SETUP-86: a placing's change, once finished and it can be saved, goes with a token of its own, as
     * kind 'programDay', settled by the answer and the records holding it. A new one is placed only by
     * its press, Place it (`byHand`), then the editor changes that placed day.
     */
    finishPlacing(focus, byHand = false) {
        if (!this.placingEd) return;
        if (focus && !hasChanges(this.placingEd.ed)) {
            const errors = placementProblems(this.placing, { data: this.source, words: this.words });
            if (hasErrors(errors)) {
                this.placingEd = { ...this.placingEd, errors };
                this.status = '';
                this.focusAfter = '.placing [aria-invalid="true"], .placing [data-invalid="true"], .placing .focus-error';
                return;
            }
        }
        const d = this.placing;
        const held = this.programDays.find((x) => x.id === d.id);
        const before = idsOf(this.programDays);
        let sent = null;
        const out = finish(this.placingEd, {
            byHand,
            // Once its press has sent it, changes finished while it is being placed go after it.
            explicit: !d.id && !isWaiting(this.placingEd),
            check: (draft) => {
                const errors = placementProblems(draft, { data: this.source, words: this.words });
                if (hasErrors(errors)) return { errors, record: null };
                const record = draft.id ? { id: draft.id } : { programId: draft.programId, date: draft.date };
                Object.assign(record, { start: draft.start || null, end: draft.end || null }, repeatFields(draft, held));
                sent = { record, draft };
                return { errors: NO_ERRORS, record };
            },
            change: (record) => ({ type: 'saveRecord', kind: 'programDay', record }),
            about: {
                key: this.placingKey(d),
                isNew: !d.id,
                known: before,
                matches: (data) => Boolean(placed(data)),
                settle: (settled, data) => {
                    const name = nameOf(this.programs.find((p) => p.id === sent.draft.programId));
                    const until = sent.draft.repeats ? sent.draft.repeatUntil : null;
                    const when = `${shortDate(sent.draft.date)}${until ? `, every ${WEEKDAYS[weekdayOf(sent.draft.date) - 1]} until ${shortDateYear(until)}` : ''}`;
                    // A new placing, once made (or made in part), is the one changed from then on: never placed twice.
                    const made = !sent.draft.id && (placed(data) ?? madeBy(data.programDays, before, (x) => x.programId === sent.draft.programId && x.date === sent.draft.date));
                    if (made && this.placingEd && !this.placing.id) {
                        const { draft, baseline } = this.placingEd.ed;
                        this.placingEd = { ...this.placingEd, ed: { draft: { ...draft, id: made.id }, baseline: { ...baseline, id: made.id } } };
                    }
                    if (!settled.ok) {
                        this.status = `${name} wasn't ${sent.draft.id ? 'saved' : 'placed'}. What you typed is still here.`;
                        return;
                    }
                    this.status = sent.draft.id ? `Saved ${name} on ${when}${withCovers}.` : `Placed ${name} on ${when}.`;
                }
            },
            name: nameOf(this.placingProgram),
            prefix: 'placing'
        });
        // ACT-75: a changed day that no longer runs on some dates takes their covers with it (the door removes them); said once saved.
        let withCovers = '';
        const placed = (data) => {
            const until = sent.draft.repeats ? sent.draft.repeatUntil : null;
            return (data.programDays ?? []).find((x) => (sent.draft.id ? x.id === sent.draft.id : !before.has(x.id)) && x.programId === sent.draft.programId && x.date === sent.draft.date
                && (x.start || null) === sent.record.start && (x.end || null) === sent.record.end && (x.repeatUntil || null) === until);
        };
        if (out.change && held) {
            const until = d.repeats ? d.repeatUntil : null;
            const now = { ...held, date: d.date, repeatUntil: until, skippedDates: sent.record.skippedDates ?? held.skippedDates };
            const taken = this.coversTakenOff(held, this.placedDates(held).filter((date) => !programDayOccurs(now, date)));
            withCovers = taken.length ? `; its ${this.coversCount(taken)} on the dates it no longer runs went with it` : '';
        }
        this.placingEd = out.st;
        if (out.change) {
            letGo(this.placingKey(d));
            this.status = out.st.status;
            this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
        } else if (hasErrors(out.st.errors)) {
            this.status = '';
            if (focus) this.focusAfter = '.placing [aria-invalid="true"], .placing [data-invalid="true"], .placing .focus-error';
        }
    }

    askRemovePlaced(event) {
        if (this.placingEd) return;
        this.removingPlaced = event.currentTarget.dataset.id;
        this.focusAfter = `[data-confirm-placed="${this.removingPlaced}"]`;
    }

    keepPlaced() {
        const id = this.removingPlaced;
        this.removingPlaced = null;
        this.focusAfter = `[data-remove-placed="${id}"]`;
    }

    removePlacedKey(event) {
        if (this.removingPlaced && escapeKeeps(event)) this.keepPlaced();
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
        this.sendChange(change, {
            matches: (data) => !(data.programDays ?? []).some((x) => x.id === id) && gone(data),
            done: () => {
                this.status = repeats(day) ? `Removed ${name} on every ${WEEKDAYS[weekdayOf(day.date) - 1]}${withCovers}.` : `Removed ${name} from ${shortDate(date)}${withCovers}.`;
            },
            failed: (why) => {
                this.status = `${name} wasn't removed: ${why}.`;
            }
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
        this.sendChange(change, {
            matches: (data) => (data.programDays ?? []).some((x) => x.id === id && (x.skippedDates ?? []).includes(date)) && gone(data),
            done: () => {
                this.status = `Took ${name} off ${shortDate(date)}${withCovers}; the rest of the repeat stays.`;
            },
            failed: (why) => {
                this.status = `${name} wasn't taken off ${shortDate(date)}: ${why}.`;
            }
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

    /** Each part of the card entered counts once, so moving from one part to another keeps the shade. */
    dragEnter(event) {
        event.preventDefault();
        this.dragDepth++;
        this.dragging = true;
    }

    dragOver(event) {
        event.preventDefault();
    }

    /** Off the card only once every part entered has been left. */
    dragLeave() {
        this.dragDepth = Math.max(0, this.dragDepth - 1);
        if (!this.dragDepth) this.dragging = false;
    }

    drop(event) {
        event.preventDefault();
        this.dragDepth = 0;
        this.dragging = false;
        const file = event.dataTransfer?.files?.[0];
        if (file) this.takeFile(file);
    }

    /**
     * D112: a calendar is in once the school year shown holds a special day for the whole center,
     * which is what a file's days are. Kvell keeps no mark of where a day came from, so one added
     * by hand counts too: either way the year has its closures, and the box steps aside for it.
     */
    get calendarIn() {
        return this.specialDays.some((d) => !(d.roomIds ?? []).length && specialDayDates(d, this.from, this.to).length > 0);
    }

    /** The box: small once a calendar is in, unless a file is being read in it. */
    get compactDrop() {
        return this.calendarIn && !this.readingName;
    }

    get importClass() {
        return `kv-card kv-surface import${this.compactDrop && !this.file ? ' import_small' : ''}`;
    }

    /** A file held over the list: it would replace the list, so the card says so while it is there. */
    get replacing() {
        return this.dragging && Boolean(this.file);
    }

    get dropClass() {
        return `drop${this.compactDrop ? ' drop_small' : ''}${this.dragging ? ' drop_over' : ''}`;
    }

    get chooseClass() {
        return `kv-button kv-button_secondary kv-focus${this.compactDrop ? ' kv-button_small' : ''}`;
    }

    /** What the box is, shown rather than explained (D112): the kinds of file are in the picker and said to screen readers. */
    get dropWords() {
        if (this.readingName) return `Reading ${this.readingName}…`;
        return this.calendarIn ? 'Drop a calendar here' : "Drop the school's calendar here";
    }

    /** Read the file here in the browser: it is never uploaded or sent anywhere (SETUP-43). */
    async takeFile(file) {
        if (this.addingDays) {
            this.fileProblem = 'Wait until the days being added are saved.';
            return;
        }
        this.askingAdd = false;
        this.edits = {};
        // The latest file wins: a list shown gives way to the file being read, in the box's place,
        // and focus, which may have been on the list, goes to the box's Choose a file.
        if (this.file) this.focusAfter = CHOOSE_FILE;
        this.file = null;
        this.fileProblem = '';
        // A read that finishes after another file was taken, or the list was cleared, is ignored.
        const mine = ++this.reading;
        if (file.size > FILE_MAX) {
            if (this.readingName && this.status === `Reading ${this.readingName}…`) this.status = '';
            this.readingName = '';
            this.refuse(`${file.name} is too big to be a school calendar. Export just the school year's events.`);
            return;
        }
        const saying = `Reading ${file.name}…`;
        this.readingName = file.name;
        this.status = saying;
        const done = () => {
            this.readingName = '';
            if (this.status === saying) this.status = '';
        };
        let bytes;
        try {
            bytes = await fileBytes(file);
        } catch {
            if (mine !== this.reading) return;
            done();
            this.refuse(`Kvell couldn't open ${file.name}. Try saving it again.`);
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
                done();
                this.refuse(e instanceof SheetError ? `${file.name}: ${e.message}` : `Kvell couldn't open ${file.name}. Try saving it again.`);
                return;
            }
        } else {
            this.file = { name: file.name, text: decodeText(bytes) };
        }
        done();
        const read = this.importView;
        // Read: the list takes the box's place, and focus goes to its title, which names the file.
        if (read.problem) {
            this.file = null;
            this.refuse(`${file.name}: ${read.problem}`);
        } else {
            this.fileProblem = '';
            this.focusAfter = '.review-title';
        }
    }

    /** A file refused: said in place under the box, focus on its Choose a file, ready for another. */
    refuse(problem) {
        this.fileProblem = problem;
        this.focusAfter = CHOOSE_FILE;
    }

    clearFile() {
        this.reading++; // a file still being read doesn't come back after Clear
        this.readingName = '';
        this.file = null;
        this.edits = {};
        this.askingAdd = false;
        this.fileProblem = '';
        this.status = 'The list was cleared; nothing was added.';
        this.focusAfter = CHOOSE_FILE;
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
        return this.review.nothing || this.addingDays ? 'true' : null;
    }

    /** The file's days are being added: their save waits for its answer. */
    get addingDays() {
        return waiting(this.saves, (about) => Boolean(about.newDays));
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
            this.status = this.addingDays ? 'Still adding…' : 'No days to add: every day listed is already on the calendar, or not a closure.';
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
        // D115: a calendar file's days are known to everyone, so adding them drafts no messages.
        this.sendChange({ type: 'saveRecords', fromFile: true, changes: records.map((record) => ({ type: 'saveRecord', kind: 'specialDay', record })) }, {
            newDays: records,
            matches: holds,
            done: () => {
                this.file = null;
                this.edits = {};
                this.status = `Added ${plural(n, 'day', 'days')} to the calendar.`;
                this.focusAfter = '.year-title';
            },
            failed: (why) => {
                this.status = `The days weren't all added: ${why}. The list is still here; any day that was added shows as already on the calendar.`;
            }
        }, `Adding ${plural(n, 'day', 'days')}…`);
    }

    // ---------- shared ----------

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
        if (!this.hasData || holdsAll(this.source?.range, this.from, this.to)) return;
        const key = `${this.from}|${this.to}`;
        if (key === this.asked) return;
        this.asked = key;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: this.from, to: this.to } }));
    }
}
