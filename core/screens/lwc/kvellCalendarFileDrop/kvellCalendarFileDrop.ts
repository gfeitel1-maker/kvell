import { LightningElement, api } from 'lwc';
import { specialDayDates } from 'c/kvellRules';
import { readCalendarFile, fileKind } from 'c/kvellCalendarFile';
import { importPlan, KINDS } from 'c/kvellCalendarPlan';
import { fileBytes, readSpreadsheet, decodeText, SheetError } from 'c/kvellSheets';
import { nameList } from 'c/kvellCalendarRules';
import { handOff, SAVED } from 'c/kvellAutosave';
import { keep, kept, letGo } from 'c/kvellDraft';
import { NO_SAVES, failedWords, send, settle, waiting } from 'c/kvellSaveTracker';
import { word, yearWord } from 'c/kvellWords';
import { sheetOf, yearFirstMonth } from 'c/kvellKinds';
import type { Id, DateText, TimeText } from 'kvell/types';
import type { Added, CalendarData, DayRecord, Edit, Kind } from 'c/kvellCalendarPlan';
import type { CalendarEvent } from 'c/kvellCalendarFile';
import type { Sheet } from 'c/kvellSheets';
import type { Answer, Saves, Settled } from 'c/kvellSaveTracker';

/** a file dropped in: its text (.ics) or its sheets (.xlsx, .csv) */
export type DroppedFile = { name: string, text?: string, sheets?: Sheet[] };
/** a file read and not added, held while the admin is away, with their changes to it */
export type HeldFile = { file: DroppedFile, edits?: Record<string, Edit>, ticks?: Record<string, boolean> };
/** what the part holds as it moves (D217): its file, the admin's changes, a refusal, where focus goes */
export type Carried = { file: DroppedFile | null, edits: Record<string, Edit>, ticks: Record<string, boolean>, problem: string,
  focus: string | null };
/** an event's row as kvellCalendarPlan's importPlan gives it (a calendar imported again adds its group, what it was, what it removes, and whether it is ticked and ready) */
export type PlanRow = { key: string, name: string, when: string, times: string, kind: Kind, time: TimeText | null, edited: boolean,
  problem: string | null, guess: string, facts: string, adds: DateText[], records: DayRecord[], group?: 'new' | 'changed' | 'gone',
  was?: string, removes?: Id[], markKey?: string, ticked?: boolean, ready?: boolean };
/** an event's row as the table shows it (importRow) */
export type ShownRow = PlanRow & { gone: boolean, tickLabel: string, kinds: { value: string, label: string, selected: boolean }[],
  hasTime: boolean, timeLabel: string, kindId: string, said: string, saidId: string, className: string };
/** a file's events read for the school year shown, with the plan for them */
export type PlanView = Omit<ReturnType<typeof importPlan>, 'rows'> & { events: CalendarEvent[], problem: null, rows: ShownRow[] };
/** no file, or one that can't be read */
export type NoPlan = { events: CalendarEvent[], rows: ShownRow[], problem: string | null };
/** the list as the card shows it */
export type Review = { title: string, again?: boolean, rows: ShownRow[], groups: { group: string, heading: string, rows: ShownRow[] }[],
  hasRows: boolean, notes: { key: string, text: string }[], days: number, ready?: ShownRow[], addLabel: string, askText: string,
  yesLabel: string, nothing: boolean, needTime: string };
/** what the file's days, sent, need back when answered */
export type Sent = { newDays: DayRecord[], matches: (data: CalendarData) => boolean, done: () => void, failed: (why: string) => void };

const CHOOSE_FILE = '[data-action="choose-file"]'; // the box's Choose a file, or the list's Choose another file
export const FILE_KEY = 'calendar:file'; // a school-calendar file read and not added, held while the admin is away
const FILE_MAX = 2 * 1024 * 1024; // a school's calendar is a few kilobytes; anything this big is something else

const plural: (n: number, one: string, many: string) => string = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const capital: (text: string) => string = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** ["add 2 days", "change 1 event"] as "add 2 days and change 1 event". */
const andList: (parts: string[]) => string = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '');
// D158 (SETUP-152): a calendar imported again is listed in three groups, each headed by its name.
const GROUPS = [
    { group: 'new', name: 'New', tick: 'Add' },
    { group: 'changed', name: 'Changed', tick: 'Change' },
    { group: 'gone', name: 'No longer in the file', tick: 'Remove' }
];

/** "2 rows have no readable date (rows 4 and 9).": row numbers as in the file. */
function unreadRowsNote(numbers: number[]): string {
    const n = numbers.length;
    const shown = n > 8 ? [...numbers.slice(0, 7), `${n - 7} more`] : numbers;
    return `${plural(n, 'row has', 'rows have')} no readable date (${n === 1 ? 'row' : 'rows'} ${nameList(shown.map(String))}).`;
}

/** A day from the file is held once the records have a whole-center day just like it, its mark too. */
function holdsDay(data: CalendarData, rec: DayRecord): boolean {
    return (data.center?.specialDays ?? []).some((x) => x.date === rec.date && (x.label ?? '').trim() === (rec.label ?? '').trim()
        && Boolean(x.closed) === rec.closed && (x.openTime ?? null) === rec.openTime && (x.closeTime ?? null) === rec.closeTime && !(x.roomIds ?? []).length
        && (x.repeatUntil ?? null) === (rec.repeatUntil ?? null) && (x.fromCalendar ?? null) === (rec.fromCalendar ?? null));
}

/** SETUP-155: the records of the events added from files are as the plan left them. */
function holdsEvents(data: CalendarData, saves: ReturnType<typeof importPlan>['calendarEvents']): boolean {
    const held = data.calendarEvents ?? [];
    const same: (x: Record<string, unknown>, rec: Record<string, unknown>) => boolean = (x, rec) => Object.keys(rec).every((f) => f === 'id' || (x[f] ?? null) === (rec[f] ?? null));
    return saves.every((c) => (c.type === 'removeRecord'
        ? !held.some((x) => x.id === c.id)
        // A save, not a remove, carries its event's record (kvellCalendarPlan's eventChanges).
        : held.some((x) => ((c.record as Partial<Added>).id ? x.id === (c.record as Partial<Added>).id : true) && same(x, c.record as Partial<Added>))));
}

/**
 * The Calendar's school calendar, dropped in (D112): a file (.ics, .xlsx or .csv) read here in the
 * browser and sent nowhere, its events listed with Kvell's guess for each, marked as not checked yet
 * (D66). Nothing is saved until the admin presses "Add N days to the calendar" and answers yes.
 *
 * Inputs: `data` (the Calendar's records), `from` and `to` (the school year shown, "YYYY-MM-DD"),
 * `year` (by the year its first month is in: a school year's September), `saved` { token, ok, error }: the answer to a change
 * sent with a token; only this part's own tokens are settled here; `place`: 'panel' in the right
 * column's action card, where the box sits with no card of its own (D217); `carried`: what the part
 * held where it was drawn before (`handOver()`), taken as it is drawn again.
 * Events: `save` { change }: { type: 'saveRecords', fromFile: true, changes, token } (the file's days);
 * `status` { status, ifShowing }: words for the Calendar's one status line, put there only while it
 * still says `ifShowing` when that is given; `focusyear`: focus goes to the year's title; `listed`
 * { listed }: a list read is shown, or gone (never while a file is being read), so the Calendar
 * draws the part where it goes: the box in the right column, the list atop the middle (D217).
 * Methods: `stopAsking()` (the year moved: no "Add N days?" stays open); `sent`, the saves sent and
 * not yet answered (the days being added, which the special-day editor checks against);
 * `handOver()`, what this part holds, for the part drawn in its new place.
 *
 * A file read and not added is held while the admin is away (SETUP-43, SHOW-134) and comes back
 * here; the Calendar says so in its status line when it is shown again.
 */
export default class KvellCalendarFileDrop extends LightningElement {
    @api data: CalendarData | undefined;
    @api from: DateText | undefined;
    @api to: DateText | undefined;
    @api year: number | undefined;
    _saved: Answer | undefined;
    saves: Saves = NO_SAVES; // the file's days sent and not yet answered
    file: DroppedFile | null = null; // the file dropped in: { name, text } for .ics, { name, sheets } for a spreadsheet
    reading = 0; // counts files taken, so only the latest one's read is shown
    fileProblem = '';
    readingName = ''; // the file being read, named in the drop box until its list is shown
    edits: Record<string, Edit> = {}; // the admin's changes to Kvell's guesses, by row key: { kind, time }
    ticks: Record<string, boolean> = {}; // D158: the admin's ticks on a calendar imported again, by row key
    askingAdd = false;
    dragging = false;
    dragDepth = 0; // drag enters less leaves over the card: Safari gives no reliable relatedTarget on drag events
    focusAfter: string | null = null;
    @api place: string | undefined;
    @api carried: Carried | undefined;
    listedShown = false; // whether the Calendar was last told a list is shown (`listed`)
    movedFocus: string | null = null; // where focus went as the list came or went, for the part drawn in its new place
    handedOver = false; // moving: what this part holds goes on in the new place, not held for the tab

    /** The answer to the file's days: added once the reloaded records hold them (SETUP-48). */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value: Answer | undefined) {
        this._saved = value;
        if (!value?.token) return;
        const records = this.data ?? {};
        // Only this part's own saves are settled here: the file's days, each sent with what it needs back (Sent).
        const { saves, settled } = settle(this.saves, value) as { saves: Saves, settled: (Settled & Sent) | null };
        if (!settled) return;
        this.saves = saves;
        if (settled.ok && (settled.matches?.(records) ?? true)) settled.done();
        else settled.failed?.((!settled.ok && typeof value.error === 'string' && value.error.trim() ? settled.why : '') || "Kvell couldn't confirm it");
    }

    /** The saves sent and not yet answered: the file's days being added. */
    @api
    get sent() {
        return this.saves;
    }

    /** The year moved: an "Add N days?" asked for the year before goes. */
    @api
    stopAsking() {
        this.askingAdd = false;
    }

    /** Back on the Calendar: a file read and not added comes back as it was, with the admin's changes to it. */
    connectedCallback() {
        // D217: drawn again in its new place, it carries on with what the part before held.
        if (this.carried) {
            const c = this.carried;
            this.file = c.file;
            this.edits = c.edits;
            this.ticks = c.ticks;
            this.fileProblem = c.problem;
            this.focusAfter = c.focus;
            this.listedShown = Boolean(c.file);
            return;
        }
        // What disconnectedCallback keeps under FILE_KEY.
        const held = kept(FILE_KEY) as { draft: HeldFile } | null | undefined;
        if (!held) return;
        letGo(FILE_KEY);
        this.file = held.draft.file;
        this.edits = held.draft.edits ?? {};
        this.ticks = held.draft.ticks ?? {};
    }

    /** Leaving: the file's days still waiting go to the frame, which answers them; a file read and not added is held. */
    disconnectedCallback() {
        // Asked before the saves go to the frame, which empties them here.
        const adding = this.addingDays;
        handOff(this.saves);
        this.saves = NO_SAVES;
        // A school-calendar file read and not yet added is held too, for when the admin comes back
        // (SETUP-43, SHOW-134); never while its days are being added.
        if (this.handedOver) return;
        if (this.file && !adding) keep(FILE_KEY, { draft: { file: this.file, edits: this.edits, ticks: this.ticks }, baseline: {} });
        else letGo(FILE_KEY);
    }

    renderedCallback() {
        const focus = this.focusAfter;
        if (this.focusAfter) {
            // A screen with its own shadow root (not light DOM), so it has a template.
            const target = (this.template as NonNullable<typeof this.template>).querySelector(this.focusAfter) as HTMLElement | null;
            this.focusAfter = null;
            if (target) target.focus();
        }
        // D217: a list shown or gone moves the part (the box in the right column, the list atop the
        // middle); never while a file is being read, so its read finishes where it started.
        if (!this.readingName && this.hasFile !== this.listedShown) {
            this.listedShown = this.hasFile;
            this.movedFocus = focus;
            this.dispatchEvent(new CustomEvent('listed', { detail: { listed: this.hasFile } }));
        }
    }

    /**
     * D217: what this part holds, for the part drawn in its new place, which takes it on (`carried`);
     * this one, going, holds nothing for the tab.
     */
    @api
    handOver(): Carried {
        this.handedOver = true;
        return { file: this.file, edits: this.edits, ticks: this.ticks, problem: this.fileProblem, focus: this.movedFocus };
    }

    /** Words for the Calendar's status line; with `ifShowing`, only while it still says that. */
    say(status: string, ifShowing?: string) {
        this.dispatchEvent(new CustomEvent('status', { detail: { status, ifShowing } }));
    }

    get center() {
        return this.data?.center ?? {};
    }

    get specialDays() {
        return this.center.specialDays ?? [];
    }

    /** The department's sheet (kvellKinds). */
    get sheet() {
        return sheetOf(this.data?.center);
    }

    /** "school year", or "year" where there is none (KIND-10). */
    get yearSaid() {
        return yearWord(this.sheet, this.data?.words);
    }

    /** "another school year", "other school years": where the events outside the one shown are. */
    otherYears(n: number) {
        return n === 1 ? `another ${this.yearSaid}` : `other ${yearWord(this.sheet, this.data?.words, true)}`;
    }

    /** Whose calendar the box takes: "The school's calendar". */
    get calendarLabel() {
        return `The ${word('school', this.data?.words)}'s calendar`;
    }

    chooseFile() {
        // A screen with its own shadow root, and the box always has its file input.
        ((this.template as NonNullable<typeof this.template>).querySelector('input[type="file"]') as HTMLInputElement).click();
    }

    /**
     * @param event the file input's change
     */
    fileChosen(event: { target: HTMLInputElement }) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void this.takeFile(file);
    }

    /** Each part of the card entered counts once, so moving from one part to another keeps the shade. */
    dragEnter(event: DragEvent) {
        event.preventDefault();
        this.dragDepth++;
        this.dragging = true;
    }

    dragOver(event: DragEvent) {
        event.preventDefault();
    }

    /** Off the card only once every part entered has been left. */
    dragLeave() {
        this.dragDepth = Math.max(0, this.dragDepth - 1);
        if (!this.dragDepth) this.dragging = false;
    }

    drop(event: DragEvent) {
        event.preventDefault();
        this.dragDepth = 0;
        this.dragging = false;
        const file = event.dataTransfer?.files?.[0];
        if (file) void this.takeFile(file);
    }

    /**
     * D112: a calendar is in once the school year shown holds a special day for the whole center,
     * which is what a file's days are. One added by hand counts too, though only a file's days carry
     * its mark (SETUP-150): either way the year has its closures, and the box steps aside for it.
     */
    get calendarIn() {
        // The Calendar gives the school year shown.
        return this.specialDays.some((d) => !(d.roomIds ?? []).length && specialDayDates(d, this.from as DateText, this.to as DateText).length > 0);
    }

    /** The box: small once a calendar is in, unless a file is being read in it. */
    get compactDrop() {
        return this.calendarIn && !this.readingName;
    }

    get importClass() {
        // D217: in the right column's action card the box has no card of its own.
        const card = this.place === 'panel' ? 'import import_panel' : 'kv-card kv-surface import';
        return `${card}${this.compactDrop && !this.file ? ' import_small' : ''}`;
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
        return this.calendarIn ? 'Drop a calendar here' : `Drop the ${word('school', this.data?.words)}'s calendar here`;
    }

    /** Read the file here in the browser: it is never uploaded or sent anywhere (SETUP-43). */
    async takeFile(file: File) {
        if (this.addingDays) {
            this.fileProblem = 'Still saving. Please try again in a moment.';
            return;
        }
        this.askingAdd = false;
        this.edits = {};
        this.ticks = {};
        // The latest file wins: a list shown gives way to the file being read, in the box's place,
        // and focus, which may have been on the list, goes to the box's Choose a file.
        if (this.file) this.focusAfter = CHOOSE_FILE;
        this.file = null;
        this.fileProblem = '';
        // A read that finishes after another file was taken, or the list was cleared, is ignored.
        const mine = ++this.reading;
        if (file.size > FILE_MAX) {
            if (this.readingName) this.say('', `Reading ${this.readingName}…`);
            this.readingName = '';
            this.refuse(`${file.name} is too big. Try exporting just this ${this.yearSaid}.`);
            return;
        }
        const saying = `Reading ${file.name}…`;
        this.readingName = file.name;
        this.say(saying);
        const done = () => {
            this.readingName = '';
            this.say('', saying);
        };
        let bytes: Uint8Array;
        try {
            bytes = await fileBytes(file);
        } catch {
            if (mine !== this.reading) return;
            done();
            this.refuse(`${file.name} couldn't be read. Try saving it again.`);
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
                this.refuse(e instanceof SheetError ? `${file.name}: ${e.message}` : `${file.name} couldn't be read. Try saving it again.`);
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
    refuse(problem: string) {
        this.fileProblem = problem;
        this.focusAfter = CHOOSE_FILE;
    }

    clearFile() {
        this.reading++; // a file still being read doesn't come back after Clear
        this.readingName = '';
        this.file = null;
        this.edits = {};
        this.ticks = {};
        this.askingAdd = false;
        this.fileProblem = '';
        this.say('List cleared.');
        this.focusAfter = CHOOSE_FILE;
    }

    /** The file's events read for the school year shown: a row each, with the days Kvell would add (the plan: kvellCalendarPlan). */
    get importView(): PlanView | NoPlan {
        if (!this.file) return { events: [], rows: [], problem: null };
        const read = readCalendarFile(this.file.name, this.file, { zone: this.center.timeZone, yearStart: this.year, firstMonth: yearFirstMonth(this.sheet) });
        if (read.problem) return { events: [], rows: [], problem: read.problem };
        // The Calendar gives the school year shown.
        const plan = importPlan(read, { data: this.data, from: this.from as DateText, to: this.to as DateText, edits: this.edits, ticks: this.ticks });
        return { ...plan, events: read.events, problem: null, rows: plan.rows.map((r) => this.importRow(r)) };
    }

    /** One event's row as the table shows it: its guess to change, and whether it was read or changed. */
    importRow(r: PlanRow): ShownRow {
        const tick = GROUPS.find((g) => g.group === r.group)?.tick;
        return {
            ...r,
            gone: r.group === 'gone',
            tickLabel: tick ? `${tick} ${r.name}` : '',
            kinds: KINDS.map((k) => ({ ...k, selected: k.value === r.kind })),
            hasTime: r.kind === 'early' || r.kind === 'late',
            timeLabel: r.kind === 'early' ? 'Closes at' : 'Opens at',
            kindId: `${r.key}-kind`,
            said: r.edited ? 'Changed by you' : 'Not checked yet',
            saidId: `${r.key}-said`,
            className: r.kind === 'none' ? 'row_ignored' : ''
        };
    }

    get hasFile() {
        return Boolean(this.file);
    }

    get review(): Review {
        // The list is shown only for a file read without a problem.
        const view = this.importView as PlanView;
        if (view.again) return this.againReview(view);
        const days = view.rows.reduce((n, r) => n + r.adds.length, 0);
        const needTime = view.rows.filter((r) => r.problem).length;
        const notes = [...view.unread];
        if (view.outside) notes.unshift(`${plural(view.outside, 'event', 'events')} in ${this.otherYears(view.outside)}.`);
        if (view.unreadRows?.length) notes.unshift(unreadRowsNote(view.unreadRows));
        return {
            // The list is shown only with a file.
            title: `From ${(this.file as DroppedFile).name}: ${plural(view.rows.length, 'event', 'events')} in this ${this.yearSaid}`,
            rows: view.rows,
            groups: [{ group: 'all', heading: '', rows: view.rows }],
            hasRows: view.rows.length > 0,
            notes: notes.map((text, i) => ({ key: `n${i}`, text })),
            days,
            addLabel: `Add ${plural(days, 'day', 'days')} to the calendar`,
            askText: `Add ${plural(days, 'day', 'days')} for the whole ${word('center', this.data?.words)}?`,
            yesLabel: `Add ${plural(days, 'day', 'days')}`,
            nothing: days === 0,
            // Said beside Add, so an unavailable Add always has its reason in view.
            needTime: needTime
                ? `${plural(needTime, 'row needs', 'rows need')} a time.`
                : days === 0 ? 'Nothing new to add.' : ''
        };
    }

    /** The notes above the list: rows with no date, events in other years, repeats read in part. */
    notesOf(view: PlanView, more: string[] = []): { key: string, text: string }[] {
        const notes = [...more, ...view.unread];
        if (view.outside) notes.unshift(`${plural(view.outside, 'event', 'events')} in ${this.otherYears(view.outside)}.`);
        if (view.unreadRows?.length) notes.unshift(unreadRowsNote(view.unreadRows));
        return notes.map((text, i) => ({ key: `n${i}`, text }));
    }

    /**
     * D158 (SETUP-152, SETUP-153): a calendar imported again, over days that came from a file: the rows
     * in their groups (New, Changed, No longer in the file), the events unchanged counted, and one
     * button applying the rows ticked.
     */
    againReview(view: PlanView): Review {
        const ready = view.rows.filter((r) => r.ready);
        const days = ready.filter((r) => r.group === 'new').reduce((n, r) => n + r.adds.length, 0);
        const changed = ready.filter((r) => r.group === 'changed').length;
        const gone = ready.filter((r) => r.group === 'gone').length;
        const n = ready.length;
        const needTime = view.rows.filter((r) => r.ticked && r.problem).length;
        const counted: string[] = [];
        if (view.unchanged) counted.push(`${plural(view.unchanged, 'event', 'events')} unchanged.`);
        if (view.notAdded) counted.push(`${plural(view.notAdded, 'event', 'events')} not added: not closures, or already on the calendar.`);
        if (view.removedByHand) counted.push(`${plural(view.removedByHand, 'event', 'events')} removed here by hand, unchanged in the file.`);
        if (view.outsideFile) counted.push(`${plural(view.outsideFile, 'event', 'events')} from an earlier file outside the dates this file covers.`);
        const parts = [...(days ? [`add ${plural(days, 'day', 'days')}`] : []), ...(changed ? [`change ${plural(changed, 'event', 'events')}`] : []), ...(gone ? [`remove ${plural(gone, 'event', 'events')}`] : [])];
        return {
            // The list is shown only with a file.
            title: `From ${(this.file as DroppedFile).name}: ${plural(view.rows.filter((r) => r.group !== 'gone').length + view.unchanged + view.notAdded + view.removedByHand, 'event', 'events')} in this ${this.yearSaid}`,
            again: true,
            rows: view.rows,
            groups: GROUPS.map((g) => ({ ...g, rows: view.rows.filter((r) => r.group === g.group) })).filter((g) => g.rows.length)
                .map((g) => ({ ...g, heading: `${g.name} · ${g.rows.length}` })),
            hasRows: view.rows.length > 0,
            notes: this.notesOf(view, counted),
            days,
            ready,
            addLabel: `Apply ${plural(n, 'change', 'changes')} to the calendar`,
            askText: `${capital(andList(parts))} for the whole ${word('center', this.data?.words)}?`,
            yesLabel: `Apply ${plural(n, 'change', 'changes')}`,
            nothing: n === 0,
            needTime: needTime ? `${plural(needTime, 'row needs', 'rows need')} a time.` : n === 0 ? 'Nothing ticked to apply.' : ''
        };
    }

    get addDisabled() {
        return this.review.nothing || this.addingDays ? 'true' : null;
    }

    /** The file's days are being added: their save waits for its answer. */
    get addingDays() {
        return waiting(this.saves, (about) => Boolean((about as Partial<Sent>).newDays));
    }

    /**
     * @param event a row's kind chosen, from KINDS
     */
    editKind(event: { target: { dataset: { key: string }, value: Kind } }) {
        const { key } = event.target.dataset;
        // The row whose kind this is, in the list.
        const row = this.importView.rows.find((r) => r.key === key) as ShownRow;
        this.edits = { ...this.edits, [key]: { kind: event.target.value, time: row.time } };
        this.askingAdd = false;
    }

    /**
     * @param event a row's time typed
     */
    editTime(event: { target: { dataset: { key: string }, value: TimeText } }) {
        const { key } = event.target.dataset;
        // The row whose time this is, in the list.
        const row = this.importView.rows.find((r) => r.key === key) as ShownRow;
        this.edits = { ...this.edits, [key]: { kind: row.kind, time: event.target.value } };
        this.askingAdd = false;
    }

    askAdd() {
        if (this.addDisabled) {
            this.say(this.addingDays ? 'Still adding…' : this.review.again ? 'Nothing ticked to apply.' : 'Nothing new to add.');
            return;
        }
        this.askingAdd = true;
        this.focusAfter = '[data-action="add-yes"]';
    }

    keepChecking() {
        this.askingAdd = false;
        this.focusAfter = '[data-action="add-days"]';
    }

    addKey(event: KeyboardEvent) {
        if (event.key === 'Escape') this.keepChecking();
    }

    /** D158: a row ticked or unticked; the question, if open, goes, as for any change to the list. */
    tick(event: { target: { dataset: { key: string }, checked: boolean } }) {
        this.ticks = { ...this.ticks, [event.target.dataset.key]: event.target.checked };
        this.askingAdd = false;
    }

    /** The days ready to add, saved together as one change, answered once (SETUP-48). */
    addDays() {
        if (this.review.again) {
            this.applyChanges();
            return;
        }
        // Add is offered only for a file read without a problem.
        const rows = (this.importView as PlanView).rows;
        const records = rows.flatMap((r) => r.records);
        this.askingAdd = false;
        // Add is offered only for a file read without a problem.
        const { calendarEvents } = this.importView as PlanView;
        const holds: (data: CalendarData) => boolean = (data) => records.every((rec) => holdsDay(data, rec)) && holdsEvents(data, calendarEvents);
        const n = rows.reduce((sum, r) => sum + r.adds.length, 0);
        const changes = [...records.map((record) => ({ type: 'saveRecord', kind: 'specialDay', record })), ...calendarEvents];
        // D115: a calendar file's days are known to everyone, so adding them drafts no messages.
        // What was done is said by the frame's saved line, from `how` and `count` (SHOW-790).
        const out = send(this.saves, { type: 'saveRecords', fromFile: true, how: 'calendarAdded', count: n, changes }, {
            newDays: records,
            matches: holds,
            done: () => {
                this.file = null;
                this.edits = {};
                this.say(SAVED);
                this.dispatchEvent(new CustomEvent('focusyear'));
            },
            failed: (why: string) => {
                this.say(failedWords('Not every day was added', why));
            }
        }, 'year');
        this.saves = out.saves;
        this.say(`Adding ${plural(n, 'day', 'days')}…`);
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    /**
     * D158 (SETUP-153): the rows ticked, saved together as one change with a token and undone as one:
     * the days each changed or gone row replaces removed, the days of each new or changed row added,
     * drafting no messages (D115). Days added by hand are never in it.
     */
    applyChanges() {
        // Apply is offered only for a calendar imported again, whose review lists the rows ready.
        const { ready } = this.review as Review & { ready: ShownRow[] };
        // Apply is offered only for a file read without a problem.
        const { calendarEvents } = this.importView as PlanView;
        const n = ready.length;
        // A calendar imported again gives every row what it removes.
        const removes = ready.flatMap((r) => (r.removes as Id[]));
        const records = ready.flatMap((r) => r.records);
        this.askingAdd = false;
        const holds: (data: CalendarData) => boolean = (data) => records.every((rec) => holdsDay(data, rec)) && !(data.center?.specialDays ?? []).some((x) => removes.includes(x.id)) && holdsEvents(data, calendarEvents);
        const changes = [
            ...removes.map((id) => ({ type: 'removeRecord', kind: 'specialDay', id })),
            ...records.map((record) => ({ type: 'saveRecord', kind: 'specialDay', record })),
            ...calendarEvents
        ];
        // What was done is said by the frame's saved line, from `how` and `count` (SHOW-790).
        const out = send(this.saves, { type: 'saveRecords', fromFile: true, how: 'calendarApplied', count: n, changes }, {
            newDays: records,
            matches: holds,
            done: () => {
                this.file = null;
                this.edits = {};
                this.ticks = {};
                this.say(SAVED);
                this.dispatchEvent(new CustomEvent('focusyear'));
            },
            failed: (why: string) => {
                this.say(failedWords('Not every change was applied', why));
            }
        }, 'year');
        this.saves = out.saves;
        this.say(`Applying ${plural(n, 'change', 'changes')}…`);
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }
}
