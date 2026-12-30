import { LightningElement, api } from 'lwc';
import { specialDayDates, openWeekdays, isOpenOn } from 'c/kvellRules';
import { word, Word, aWord, AWord, count, yearWord } from 'c/kvellWords';
import { sheetOf, hasPiece, yearFirstMonth } from 'c/kvellKinds';
import { closedDayText } from 'c/kvellGrid';
import { calendarNeeds } from 'c/kvellSummary';
import { clock, shortDate, fullDate, monthDay, monthYear, weekdayOf } from 'c/kvellDateTime';
import { nameOf } from 'c/coveragePlaces';
import { plusDays } from 'c/kvellCalendarFile';
import {
    WEEKDAYS, minutesOf, specialDayWords, specialDayLine, repeats, repeatWords, repeatChoice, programProblems, programRecord, placementProblems, specialDayDraft
} from 'c/kvellCalendarRules';
import { start, resume, keptOf, madeFrom, typed, finish, answer, cancel, follow, notSaved, heldReason, isWaiting, lineWords, SAVED, SAVING, NOT_SAVED_YET, handOff, undid } from 'c/kvellAutosave';
import { NO_SESSION, arrive, say, sayDone, inSlot, withAway, hearAway, failedAway, moved } from 'c/kvellEditorSession';
import { hasChanges, keep, kept, letGo } from 'c/kvellDraft';
import { NO_SAVES, send, settle, merge, aboutFor, idsOf, madeBy, failedWords } from 'c/kvellSaveTracker';
import { NO_ERRORS, hasErrors, summaryWords } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked, escapeKeeps } from 'c/kvellAskFirst';
import { checkSpecialDay, openSpecial, finishSpecial, answerSpecial, confirmSpecial, followSpecial, sentDays, specialKey, clearsFor, takeBack, madeSpecial } from 'c/kvellSpecialDayEditor';
import { FILE_KEY } from 'c/kvellCalendarFileDrop';
import { tellBar } from 'c/kvellBar';
import {
    plural, PROGRAM_RELATED, programKey, roomNameIn, programFacts, programDraft, programRows, roomOptions, groupOptions, programDescribed, invalidOf,
    programSaved, programCovers, removeProgramAsk, programCoversNote, programPlacedRows, lostWords, programsEmpty
} from './programs';
import {
    PLACING_RELATED, placingKey, newPlacing, placedDraft, programsByDate, placedWords, placedDates, coversTakenOff, coversCount, coversList, withCovers, coversGone,
    chosenProgramRows, placingOptions, placingTitle, usualTime, placingRepeatNote, noProgramsToPlace, placingRecord, placedSaved, coversDropped
} from './placing';
import type { Records, Id, DateText, TimeText, SpecialDay, Program, ProgramDay } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';
import type { Editor, Kept, Sent, Making, Answered } from 'c/kvellAutosave';
import type { Session } from 'c/kvellEditorSession';
import type { Values } from 'c/kvellDraft';
import type { Saves, Answer, Settled } from 'c/kvellSaveTracker';
import type { SpecialEditor, SpecialSent } from 'c/kvellSpecialDayEditor';
import type { SpecialDayDraft, PlacementErrors } from 'c/kvellCalendarRules';
import type { ProgramDraft, SentProgram } from './programs';
import type { PlacingDraft } from './placing';

/** the program's editor (kvellAutosave's) on its draft */
export type ProgramEditor = Editor & { ed: { draft: ProgramDraft, baseline: Values } };
/** the placing's editor (kvellAutosave's) on its draft */
export type PlacingEditor = Editor & { ed: { draft: PlacingDraft, baseline: Values } };
/** the screen's field holding the program's or the placing's editor */
export type EditorField = 'programEd' | 'placingEd';
/** an editor's save, answered (kvellAutosave's answer) */
export type EditorSettled = Settled & Sent & { again: boolean };
/** what an editor's save carries (finish's `about`): how its answer is checked and settled */
export type EditorAbout = { key: string, isNew: boolean, known: Set<Id>, matches: (data: Records) => boolean, settle: (settled: EditorSettled, data: Records) => void };
/** what a change sent from the screen itself (sendChange) carries: how its answer is checked, and what follows */
export type ChangeAbout = { matches?: (data: Records) => boolean, done?: () => void, failed?: (why: string) => void };
/** a draft sent: a special day's, a program's or a placing's */
export type AnyDraft = Partial<SpecialDayDraft> & Partial<ProgramDraft> & Partial<PlacingDraft>;
/** what the save of an editor since closed carries: what its finish sent (Sent), a special day's marked `specialDay` */
export type AwayAbout = Partial<Sent> & { specialDay?: true, matches?: (data: Records) => boolean };
/** a closed editor's save of a new record, answered */
export type Rekeyed = Answered & { key: string, draft: AnyDraft, specialDay?: true };
/** one line under a month: a special day (or a program placed) on a run of days, or a repeat's days in the month */
export type Note = { key: string, first: DateText, last: DateText, text: string, count: number, repeatOf: Id | null };
/** a box, list, radio or tick in the program's form, named by its data-program */
export type ProgramInput = { target: { dataset: { program: string }, type?: string, checked?: boolean, value: string } };
/** a date, time or list in the placing's form, named by its data-place */
export type PlacingInput = { target: { dataset: { place: string }, value: string } };
/** a placing's draft kept while the admin is away */
export type KeptPlacing = Kept & { draft: PlacingDraft };
/** a placing's change as sent: its record (placingRecord) and the draft it was made from */
export type PlacedSent = { record: { start?: TimeText | null, end?: TimeText | null, skippedDates?: DateText[] }, draft: PlacingDraft };
/** the school-calendar file's own part (c-kvell-calendar-file-drop) */
export type FileDropPart = { stopAsking(): void, sent: Saves };

export { programFacts };

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// ---------- the calendar's own helpers ----------

const pad: (n: number) => string = (n) => String(n).padStart(2, '0');
const groupOf: (related: Readonly<Record<string, string[]>>, field: string) => string[][] = (related, field) => [related[field] ?? [field]];

type MonthBar = import('c/kvellBar').BarDates & { previousDisabled: boolean, nextDisabled: boolean };
type SeasonMonth = { key: string, title: string, selected: boolean, firstOpen: DateText };

/** The year shown that a date falls in: the year its first month is in (a school year's September). */
function yearOf(date: DateText, firstMonth: number) {
    const [y, m] = date.split('-').map(Number);
    return m >= firstMonth ? y : y - 1;
}

/** What a special day does to a day's mark, strongest first: closed, closed for some rooms, closes early, opens late. */
function markOf(days: SpecialDay[]) {
    if (days.some((d) => d.closed && !(d.roomIds ?? []).length)) return 'closed';
    if (days.some((d) => d.closed)) return 'rooms';
    if (days.some((d) => minutesOf(d.closeTime) !== null)) return 'early';
    if (days.length) return 'late';
    return '';
}

/**
 * Calendar: where the school year is set up (D91). The year (September to August, or January to
 * December on a sheet with no school year, KIND-11; with a year switch) as twelve compact months; each day the center opens is a button marked when a special day
 * closes it (for the whole center or chosen rooms), opens it late or ends it early, and each month
 * says its special days in words under it, so no legend is needed (D55). Choosing a day opens its
 * details in the right-hand panel (the side-panel rule), where its special days are added, changed
 * or removed with the same checks as Setup (SETUP-6).
 *
 * The school's own calendar can be dropped in as a file (.ics, .xlsx or .csv): its own part,
 * c-kvell-calendar-file-drop, reads it and lists it, sends its days with tokens of its own (which this
 * screen passes on, and leaves for it to settle), and puts its words in this screen's one status line.
 *
 * Special programs (D106) are set up here and placed on days: their views and checks are worked out
 * by plain functions beside it, `programs.ts` (the list and a program's editor) and `placing.ts`
 * (placing one on days, and the covers a change takes with it); this screen holds their editors.
 *
 * The year needs no dates loaded of its own (SETUP-49): special days and programs' days are all
 * loaded, whatever their dates, and today's records, which the frame keeps held, name covers and draft messages.
 *
 * Inputs: `data` (the rules input, with `range` when the records held are limited), `today`,
 * `words` (the center's words; `data.words` when not given), `saved` { token, ok, error }, the answer
 * to a change sent with a token.
 * Events: `save` { change }: { type: 'saveRecord', kind: 'specialDay', record, token },
 * { type: 'removeRecord', kind: 'specialDay', id, token } or { type: 'saveRecords', changes, token }
 * (the days from a file), each answered through `saved`; `navigate` { screen: 'setup' }.
 */
export default class KvellSchoolYear extends LightningElement {
    @api season?: { dates: DateText[], title: string };
    @api today: DateText | undefined;
    _words: CenterWords | undefined;
    source: Records | undefined;
    _saved: Answer | undefined;
    yearStart: number | null = null; // the year shown, by the year its first month is in; null for today's
    chosen: DateText | null = null; // the date whose details are in the panel
    editorFocus: 'first' | 'error' | null = null; // 'first' or 'error': where focus goes in the special-day editor once drawn
    removing = NOT_ASKING; // the special day asking "Remove it?" (kvellAskFirst)
    focusDate: DateText | null = null; // the year's one Tab stop, once the admin has moved it
    focusAfter: string | null = null;
    programId: Id | null = null; // the special program whose editor is in the panel ('new' for one being added)
    removingProgram = false; // the program asking "Remove it?"
    removingPlaced: Id | null = null; // the placed day asking "Remove it?"
    leaving = false; // the screen is going: nothing more can be sent from it
    fileListed = false; // D217: a list read from the school's calendar is shown atop the middle, not the box in the right column
    fileCarried: object | null = null; // D217: what the file's part held where it was drawn before, for it in its new place

    // The editor session (kvellEditorSession): the special day's editor, the program's and the
    // placing's, each in its slot while open; the removals and the saves of editors since closed
    // (`saves`); and the one status line, which never says "Saved." (nor the screen's own words for
    // a save done) while a save waits or one isn't saved and isn't dealt with (SHOW-134). The fields
    // below are read from it and set through it; the editors are the screen's, the session's copy
    // drawn from them at every change.
    session: Session = { ...NO_SESSION, slots: { special: { key: '', editing: null }, program: { key: '', editing: null }, placing: { key: '', editing: null } } };
    _special: SpecialEditor | null = null;
    _programEd: ProgramEditor | null = null;
    _placingEd: PlacingEditor | null = null;

    /** The special day's editor in the panel (kvellAutosave), or null. */
    get special(): SpecialEditor | null {
        return this._special;
    }
    set special(st: SpecialEditor | Editor | null | undefined) {
        // Every editor put here is on a special day's draft (openSpecial, finishSpecial, answerSpecial,
        // followSpecial, takeBack, madeSpecial), and followSpecial gives undefined only for none.
        this._special = st as SpecialEditor | null;
        this.syncSession();
    }

    /** The program's editor (kvellAutosave), or null. */
    get programEd(): ProgramEditor | null {
        return this._programEd;
    }
    set programEd(st: Editor | null) {
        // Every editor put here is on a program's draft: started or resumed on one, then typed, finished,
        // answered or cancelled, each of which gives back an editor on the same draft.
        this._programEd = st as ProgramEditor | null;
        this.syncSession();
    }

    /** A program being placed on a day, or a placed day being changed (kvellAutosave), or null. */
    get placingEd(): PlacingEditor | null {
        return this._placingEd;
    }
    set placingEd(st: Editor | null) {
        // Every editor put here is on a placing's draft: started or resumed on one, then typed, finished,
        // answered or cancelled, each of which gives back an editor on the same draft.
        this._placingEd = st as PlacingEditor | null;
        this.syncSession();
    }

    /** Removals and saves of editors since closed, sent and not yet answered (the file's days: its part's own). */
    get saves() {
        return this.session.away;
    }
    set saves(value: Saves) {
        this.session = withAway(this.session, value);
    }

    /** The one status line. */
    get status() {
        return this.session.status;
    }
    set status(words: string) {
        this.session = say(this.session, words);
    }

    /** The screen's own words for a save done that the saved line doesn't say (covers taken off with it, ACT-75): they wait as "Saved." does (SHOW-134). */
    sayDone(words: string) {
        this.session = sayDone(this.session, words);
    }

    /** The editors into the session, each under the key its drafts and saves are kept by. */
    syncSession() {
        // Each call below gives a key with its editor (`editor && key`), so where there is an editor, there is its key.
        const at: (key: string | null | false, editing: Editor | null) => { key: string, editing: Editor | null } = (key, editing) => (editing ? ({ key, editing } as { key: string, editing: Editor }) : { key: '', editing: null });
        // A special day's editor opens only on a chosen day; the program's only with its id (openProgram).
        let s = inSlot(this.session, 'special', (v) => ({ ...v, ...at(this._special && specialKey(this._special.ed.draft, this.chosen as DateText), this._special) }));
        s = inSlot(s, 'program', (v) => ({ ...v, ...at(this._programEd && programKey(this.programId as Id), this._programEd) }));
        this.session = inSlot(s, 'placing', (v) => ({ ...v, ...at(this._placingEd && placingKey(this._placingEd.ed.draft), this._placingEd) }));
    }

    /** An editor refused and put away (its draft kept): the line says so until it is opened again (SHOW-134). */
    refusedAway(st: Editor, key: string, name: string) {
        if (heldReason(st) !== 'refused' || isWaiting(st)) return;
        const words = `${name} wasn't saved. Open it again to finish.`;
        this.session = failedAway(this.session, key, words);
        // Said now, in place of what the refusal said while it was open.
        this.status = words;
    }

    @api
    get data() {
        return this.source;
    }
    set data(value: Records | undefined) {
        this.source = value;
        if (this.season) return;
        // Each open editor follows the records: fields not typed in show what they hold (SHOW-134).
        if (this.special) this.special = followSpecial(this.special, value);
        this.adoptMade(value);
        const held = this.heldProgram;
        if (this.programEd && held) this.programEd = this.followed(this.programEd, programDraft(held), nameOf(held));
        // Looked for only while a placing is open (placingEd), so it has its draft; and found only then.
        const day = this.placingEd && this.programDays.find((d) => d.id === (this.placing as PlacingDraft).id);
        if (day) this.placingEd = this.followed(this.placingEd as PlacingEditor, placedDraft(day, this.placing as PlacingDraft), nameOf(this.placingProgram));
    }

    /**
     * A new special day, program or placing whose save was refused, or whose outcome can't be told,
     * may have been made all the same: on every reload it is looked for (as it would be found once
     * made) and, once there, adopted. Its editor then changes it, its Add or Place gone, and a change
     * typed since goes to it (SHOW-134).
     */
    adoptMade(data: Records | undefined) {
        if (this.special?.adopted) {
            this.special = { ...this.special, adopted: false };
            this.finishSpecialNow(false);
        }
        const program = this.programEd;
        if (program?.making && this.programId === 'new') {
            // Checked just above (program.making).
            const made = madeFrom(program, data?.programs ?? [], (x) => (x.name ?? '').trim() === (program.making as Making).name);
            if (made) {
                this.programId = made.id;
                this.programEd = this.adopted(program, made.id, programDraft(made));
                this.finishProgram(false);
            }
        }
        const placing = this.placingEd;
        if (placing?.making && !placing.ed.draft.id) {
            const d = placing.ed.draft;
            const made = madeFrom(placing, data?.programDays ?? [], (x) => x.programId === d.programId && x.date === d.date);
            if (made) {
                // placedDraft reads only what the editor adds to a placing (fixedProgram, fixedDate, from): the whole draft is given.
                this.placingEd = this.adopted(placing, made.id, placedDraft(made, { ...d, id: made.id } as PlacingDraft));
                this.finishPlacing(false);
            }
        }
    }

    /** An editor on a new one, now on the record made: held no more, nothing waiting to make it again. */
    adopted<E extends ProgramEditor | PlacingEditor>(st: E, id: Id, stored: Values): E {
        return { ...st, ed: { draft: { ...st.ed.draft, id }, baseline: stored }, held: '', refusedDraft: undefined, conflicts: [], making: undefined, status: '' };
    }

    /** An editor following the records, its words said in the status line when what was typed met a change made elsewhere. */
    followed<E extends Editor>(st: E, stored: Values, who: string): E {
        const next = follow(st, stored, who);
        if (next !== st && next.status !== st.status) this.status = next.status;
        return next;
    }

    @api
    get words() {
        return this._words ?? this.source?.words;
    }
    set words(value: CenterWords | undefined) {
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
    set saved(value: Answer | undefined) {
        this.hearSaved(value);
        // What a refusal just put on the line, which the frame says too (kvellAutosave's lineWords).
        this.answerSaid = value?.ok === false ? this.status : null;
    }

    /** What a refusal just answered put on the status line (SHOW-134), or null. */
    answerSaid = (null as string | null);

    /** The status line as shown: the answer to a save is the frame's to say, once (SHOW-134, D200). */
    get statusShown() {
        return lineWords(this.status, this.answerSaid);
    }

    hearSaved(value: Answer | undefined) {
        this._saved = value;
        if (undid(value) && this.status === SAVED) this.status = ''; // SHOW-134: an Undo makes "Saved." stale
        if (!value?.token) return;
        const records = this.source ?? {};
        if (this.special) {
            const out = answerSpecial(this.special, value, records);
            if (out.settled) {
                // answerSpecial gives back the special day's editor it was given.
                this.special = followSpecial(out.st as SpecialEditor, records);
                // Saved, it is the frame's saved line's to say (SHOW-134); else the editor's own words.
                this.status = (out.st as SpecialEditor).status;
                if (out.settled.again) this.finishSpecialNow(false);
                return;
            }
        }
        // The program's and the placing's editors.
        for (const which of (['programEd', 'placingEd'] as EditorField[])) {
            // Null when that editor isn't open: then aboutFor finds nothing and the loop goes on, before st is read.
            const st = this[which] as ProgramEditor | PlacingEditor;
            // An editor's saves carry the about its finish gave (finishProgram, finishPlacing).
            const about = aboutFor(st?.saves, value) as EditorAbout | null;
            if (!about) continue;
            const confirmed = value.ok && !about.matches(records) ? { ...value, ok: false, error: "Kvell couldn't confirm it" } : value;
            // Refused (perhaps over someone else's change): fields not typed take what the records hold now (D93).
            const out = answer(st, confirmed, this.storedFor(which, st.ed.draft, records));
            this[which] = out.st;
            // The answer is to this editor's save (aboutFor found it there), so answer settles one.
            about.settle(out.settled as EditorSettled, records);
            // The answer is to this editor's save (aboutFor found it there), so answer settles one.
            if ((out.settled as EditorSettled).again) this[which === 'programEd' ? 'finishProgram' : 'finishPlacing'](false);
            return;
        }
        // A save of an editor since closed is still answered here (SHOW-134): "Saved.", or not
        // saved, its draft kept as typed for when it is opened again.
        // An editor closed hands its saves here, with what its finish sent (closeSpecialEditor, closeProgram, closePlacing).
        const away = aboutFor(this.saves, value) as AwayAbout | null;
        if (away?.key && away.draft) {
            // A special day's save (away.specialDay) has a special day's draft.
            const confirmed = away.specialDay
                ? confirmSpecial(away as SpecialSent, value, records)
                : value.ok && away.matches && !away.matches(records) ? { ...value, ok: false, error: "Kvell couldn't confirm it" } : value;
            const out = hearAway(this.session, confirmed);
            this.session = out.session;
            // A closed editor's save was sent by its finish with its draft and baseline, so what is kept has both.
            if (out.kept) keep(away.key, out.kept as Kept);
            // The answer is to a closed editor's save (away, found above), so hearAway settles it; that save was
            // sent with its key and draft (checked above).
            if ((out.settled as Rekeyed).ok && (out.settled as Rekeyed).isNew) this.rekeyMade(out.settled as Rekeyed, records);
            // A change finished after it, kept when the editor closed, goes now (SHOW-134).
            if (out.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
            return;
        }
        // The saves left here are the screen's own (sendChange), with what ChangeAbout says; an editor's were answered
        // above (a name is read only should a save come back without its done).
        const { saves, settled } = settle(this.saves, value) as { saves: Saves, settled: (Settled & ChangeAbout & { name?: string }) | null };
        if (!settled) return;
        this.saves = saves;
        if (!settled.done) {
            this.status = settled.ok ? SAVED : `${settled.name || 'That change'} wasn't saved.`;
            return;
        }
        if (settled.ok && (settled.matches?.(records) ?? true)) settled.done();
        else settled.failed?.((!settled.ok && typeof value.error === 'string' && value.error.trim() ? settled.why : '') || "Kvell couldn't confirm it");
    }

    /** A program's or placed day's draft as the records now hold it, or undefined for one not made yet. */
    storedFor(which: EditorField, draft: ProgramDraft | PlacingDraft, records: Records): Values | undefined {
        if (!draft?.id) return undefined;
        if (which === 'programEd') {
            const held = (records.programs ?? []).find((p) => p.id === draft.id);
            return held ? programDraft(held) : undefined;
        }
        const day = (records.programDays ?? []).find((d) => d.id === draft.id);
        // Not the program's editor (returned above), so the placing's draft.
        return day ? placedDraft(day, draft as PlacingDraft) : undefined;
    }

    /**
     * A new special day, program or placing made after its editor closed, with a change kept after
     * it: that draft now belongs to the record made, so opening it brings it back (never made twice).
     */
    rekeyMade(settled: Rekeyed, records: Records) {
        // What closing an editor keeps under its key (keptOf).
        const later = kept(settled.key) as Kept | null | undefined;
        if (!later) return;
        const sent = settled.draft;
        let made;
        let stored;
        if (settled.specialDay) {
            made = madeBy(records.center?.specialDays, settled.known, (x) => x.date === sent.date && (x.label ?? '').trim() === (sent.label ?? '').trim());
            stored = made && specialDayDraft(made);
        } else if (settled.key.startsWith('calendar:program:')) {
            made = madeBy(records.programs, settled.known, (x) => (x.name ?? '').trim() === (sent.name ?? '').trim());
            stored = made && programDraft(made);
        } else {
            made = madeBy(records.programDays, settled.known, (x) => x.programId === sent.programId && x.date === sent.date);
            stored = made && placedDraft(made, sent);
        }
        if (!made) return;
        letGo(settled.key);
        // Made, so stored was set with it above: a placing's on the placing's branch, a special day's on its own.
        const key = settled.specialDay ? specialKey(stored) : settled.key.startsWith('calendar:program:') ? programKey(made.id) : placingKey(stored as PlacingDraft);
        // Made, so stored was set with it above: a placing's on the placing's branch, a special day's on its own.
        keep(key, { draft: { ...later.draft, id: made.id, ...(settled.specialDay ? { original: (stored as SpecialDayDraft).original } : {}) }, baseline: stored as Values });
        // Its words on the line ("Your last change … isn't saved yet") follow it, so opening the record made ends them.
        this.session = moved(this.session, settled.key, key);
    }

    /**
     * Leaving: the Calendar never asks (D108, SHOW-35). Nothing can be sent from a screen no longer
     * shown, so each open editor's draft not saved is kept as it is, for when the admin comes back.
     */
    disconnectedCallback() {
        if (this.season) return;
        this.leaving = true;
        this.closeEditors();
        // Every save still waiting goes to the frame, which answers it: nothing is lost with the
        // screen (SHOW-134); the Calendar shown again takes its own back.
        handOff(this.saves);
        this.saves = NO_SAVES;
        // A school-calendar file read and not yet added is held by its own part (SETUP-43, SHOW-134).
    }

    /** Back on the Calendar: a file read and not added comes back as it was, with the admin's changes to it. */
    connectedCallback() {
        if (this.season) return;
        // Saves handed to the frame when the Calendar last went, still waiting: back here, so an
        // editor opened again takes its own back and nothing is sent or made twice (SHOW-134).
        this.leaving = false;
        this.session = arrive(this.session, (key) => key.startsWith('calendar:') || key.startsWith('specialDay:'));
        // The file itself comes back in its own part, once drawn; it is said here, as the screen comes back.
        // What the file's own part keeps there: the file read and not added (kvellCalendarFileDrop).
        const held = kept(FILE_KEY) as { draft: { file: { name: string } } } | null | undefined;
        if (held) this.status = `${held.draft.file.name} hasn't been added yet.`;
        // D217: the list comes back where a list is shown, atop the middle.
        this.fileListed = Boolean(held);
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

    /** The department's sheet (kvellKinds). */
    get sheet() {
        return sheetOf(this.source?.center);
    }

    /** KIND-11: September for a school year, else January. */
    get firstMonth() {
        if (this.season) return Number(this.season.dates[0].slice(5, 7));
        return yearFirstMonth(this.sheet);
    }

    get year() {
        if (this.season) return Number(this.season.dates[0].slice(0, 4));
        // Drawn only with today (hasData).
        return this.yearStart ?? yearOf(this.today as DateText, this.firstMonth);
    }

    get from() {
        return `${this.year}-${pad(this.firstMonth)}-01`;
    }

    get to() {
        return plusDays(`${this.year + 1}-${pad(this.firstMonth)}-01`, -1);
    }

    /** "2026 to 2027", or "2027" for a year that starts in January. */
    get yearSpan() {
        return this.firstMonth === 1 ? `${this.year}` : `${this.year} to ${this.year + 1}`;
    }

    /** "school year", or "year" where there is none. */
    get yearSaid() {
        return yearWord(this.sheet, this.words);
    }

    // ---------- the year ----------

    get yearTitle() {
        if (this.season) return this.season.title;
        const said = this.yearSaid;
        return `${said.charAt(0).toUpperCase()}${said.slice(1)} ${this.yearSpan}`;
    }

    /**
     * D218: the year in the frame's top bar, between the same arrows as Coverage's date, with the same
     * mark back to the year today is in while another shows.
     */
    get bar(): import('c/kvellBar').Bar {
        // Asked only with today (hasData).
        const away = this.year !== yearOf(this.today as DateText, this.firstMonth);
        const one = hasPiece(this.sheet, 'schoolYear') ? aWord('schoolYear', this.words) : 'a year';
        return { dates: { label: this.yearSpan, previous: 'Previous year', next: 'Next year', group: `Choose ${one}`, today: `Back to this ${this.yearSaid}`, away } };
    }

    /** The top bar's arrows and its mark back to this year (D218). */
    @api
    barAction(key: string) {
        if (key === 'previous') this.previousYear();
        else if (key === 'next') this.nextYear();
        else if (key === 'today') this.thisYear();
    }

    previousYear() {
        this.moveYear(this.year - 1);
    }

    nextYear() {
        this.moveYear(this.year + 1);
    }

    thisYear() {
        // Its button is drawn only with today (hasData).
        this.moveYear(yearOf(this.today as DateText, this.firstMonth));
    }

    moveYear(year: number) {
        this.yearStart = year;
        this.focusDate = null;
        this.fileDrop?.stopAsking();
    }

    /** Special days by date in the school year shown, each repeat on every day it applies (SETUP-71, R23). */
    get byDate() {
        const map: Map<DateText, SpecialDay[]> = new Map();
        for (const d of this.specialDays) {
            for (const date of specialDayDates(d, this.from, this.to)) {
                if (!map.has(date)) map.set(date, []);
                // Set just above when missing.
                (map.get(date) as SpecialDay[]).push(d);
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

    /** SETUP-88: the special programs placed in the school year shown, by date (placing.ts). */
    get programsByDate() {
        return programsByDate(this.source, this.from, this.to);
    }

    /** A day that can be chosen: one the center opens, or one a special program runs on (D106: it can run on a closed day). */
    choosable(d: DateText | null | undefined, programDates: Map<DateText, unknown[]> = this.programsByDate): d is DateText {
        if (this.season) return Boolean(d && this.season.dates.includes(d));
        // Boolean(d) comes first, so d is a date from then on (Boolean doesn't narrow it for the checker).
        return Boolean(d) && (d as DateText) >= this.from && (d as DateText) <= this.to && (this.openDays.includes(weekdayOf(d as DateText)) || programDates.has(d as DateText));
    }

    /**
     * The one day of the year that is a Tab stop: the one moved to, else the chosen day, else today, else
     * the next open day after it (SHOW-640), else the first open day (U18).
     */
    get tabStop() {
        const programDates = this.programsByDate;
        const open: (d: DateText | null | undefined) => d is DateText = (d) => this.choosable(d, programDates);
        if (open(this.focusDate)) return this.focusDate;
        if (open(this.chosen)) return this.chosen;
        // SHOW-640: a weekday a special day closes is no open day, so the search passes it.
        if (this.today) for (let d = this.today as DateText; d <= this.to; d = plusDays(d, 1)) if (open(d) && isOpenOn(this.center, d)) return d;
        for (let d = this.from; d <= this.to; d = plusDays(d, 1)) if (open(d)) return d;
        return null;
    }

    /** What a day says in words: its special days, each in its one line (D104), or that it opens as usual. */
    dayWords(days: SpecialDay[]) {
        if (!days.length) return 'open as usual';
        return days.map((d) => `${this.line(d)}${repeats(d) ? `, ${repeatWords(d)}` : ''}`).join('; ');
    }

    /** The chosen rooms' names, in the order chosen. */
    roomNames(d: SpecialDay) {
        // Drawn only with data (hasData).
        return (d.roomIds ?? []).map((id) => roomNameIn(this.source as Records, id));
    }

    /** A special day in one line (D104), its rooms named once. */
    line(d: SpecialDay) {
        return specialDayLine(d, this.words, this.roomNames(d));
    }

    /** The keyboard stop and the frame always refer to the same month. */
    get showSchoolMonths() {
        return !this.season;
    }

    get seasonMonths(): SeasonMonth[] {
        if (!this.season) return [];
        const selected = this.tabStop?.slice(0, 7);
        const months = new Map<string, SeasonMonth>();
        for (const date of this.season.dates) {
            const key = date.slice(0, 7);
            if (!months.has(key)) months.set(key, { key, title: monthYear(date), selected: key === selected, firstOpen: date });
        }
        return [...months.values()];
    }

    @api
    get monthBar(): MonthBar | null {
        const months = this.seasonMonths;
        const index = months.findIndex(m => m.selected);
        if (index < 0) return null;
        return {
            label: months[index].title, group: 'Choose a month',
            previous: 'Previous month', next: 'Next month',
            previousDisabled: index === 0, nextDisabled: index === months.length - 1,
            today: 'Today', away: false
        };
    }

    @api
    stepMonth(direction: 'previous' | 'next') {
        const months = this.seasonMonths;
        const index = months.findIndex(m => m.selected);
        if (index < 0) return;
        const month = months[index + (direction === 'previous' ? -1 : 1)];
        if (!month) return;
        this.focusDate = month.firstOpen;
        this.notifyMonth();
    }

    notifyMonth() {
        this.dispatchEvent(new CustomEvent('monthchange', { detail: this.monthBar }));
    }

    /** Twelve months from the year's first: each day a button (or, on a day the center never opens, a quiet number), and its special days in words. */
    get months() {
        // The opening pattern is identical for every cell in this render.
        const openDays = this.openDays;
        const byDate = this.byDate;
        const programDates = this.programsByDate;
        const stop = this.tabStop;
        const out = [];
        for (let i = 0; i < 12; i++) {
            const m = ((this.firstMonth - 1 + i) % 12) + 1;
            const y = m >= this.firstMonth ? this.year : this.year + 1;
            const first = `${y}-${pad(m)}-01`;
            if (this.season && stop?.slice(0, 7) !== first.slice(0, 7)) continue;
            const cells: object[] = [];
            for (let b = 1; b < weekdayOf(first); b++) cells.push({ key: `${first}-blank-${b}`, blank: true });
            const notes: Note[] = [];
            const programNotes: Note[] = [];
            for (let d = first; d.slice(5, 7) === pad(m); d = plusDays(d, 1)) {
                const days = byDate.get(d) ?? [];
                const placed = programDates.get(d) ?? [];
                const centerOpen = openDays.includes(weekdayOf(d));
                // SETUP-88: a day a special program runs on can be chosen, even one the center never opens.
                const open = this.season ? this.season.dates.includes(d) : centerOpen || placed.length > 0;
                const mark = centerOpen ? markOf(days) : '';
                const isToday = d === this.today;
                const programWords = placed.map((p) => `${word('program', this.words)}: ${placedWords(p)}`).join('; ');
                const label = `${fullDate(d)}${isToday ? ', today' : ''}: ${centerOpen ? this.dayWords(days) : `the ${word('center', this.words)} is closed on these days`}${programWords ? `; ${programWords}` : ''}`;
                cells.push({
                    key: d,
                    date: d,
                    number: Number(d.slice(8)),
                    open,
                    label,
                    tabIndex: d === stop ? '0' : '-1',
                    className: open
                        ? `day kv-focus${centerOpen ? '' : ' day_off'}${mark ? ` day_${mark}` : ''}${placed.length ? ' day_program' : ''}${isToday ? ' kv-today-number' : ''}${d === this.chosen ? ' kv-selected' : ''}`
                        : `day day_off${isToday ? ' kv-today-number' : ''}`,
                    current: d === this.chosen ? 'date' : null
                });
                // SETUP-89: a program's days in the month, one line for each day placed (a repeat's days on one line).
                for (const p of placed) {
                    const text = placedWords(p);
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
            // SETUP-40 (D264): each line opens its first day in the panel, its name said whole.
            const said = notes.map((n) => ({ ...n, date: `${this.noteDate(n)} `, open: `Open ${this.noteDate(n)}: ${n.text}` }));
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
        return 'Choose a day to see or change it.';
    }

    get yearProgramsTitle() {
        return `${Word('programs', this.words)}, ${this.yearSpan}`;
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
        return `Special days, ${this.yearSpan}`;
    }

    /** "Dec 7", "Dec 21 to 23", or for a repeat's days in the month, "Fridays, Dec 4 to 25". */
    noteDate(n: Note) {
        if (n.first === n.last) return monthDay(n.first);
        const span = `${monthDay(n.first)} to ${Number(n.last.slice(8))}`;
        return n.repeatOf ? `${WEEKDAYS[weekdayOf(n.first) - 1]}s, ${span}` : span;
    }

    /** The open day before `date` (over the days the center never opens), within a week. */
    previousOpenDay(date: DateText) {
        for (let d = plusDays(date, -1), n = 0; n < 7; d = plusDays(d, -1), n++) if (this.openDays.includes(weekdayOf(d))) return d;
        return null;
    }

    get letters() {
        return LETTERS.map((l, i) => ({ key: `w${i}`, letter: l, name: WEEKDAYS[i] }));
    }

    /** Arrow keys move a day (left and right) or a week (up and down) through the open days of the year; Home and End go to the month's first and last open day. */
    /**
     * @param event a key on a day of the year
     */
    moveInYear(event: KeyboardEvent & { target: { dataset?: { date?: DateText } } }) {
        const at = event.target.dataset?.date;
        if (!at) return;
        const programDates = this.programsByDate;
        const open: (d: DateText) => boolean = (d) => this.choosable(d, programDates);
        const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number | undefined>)[event.key];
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
        if (this.season && at.slice(0, 7) !== next.slice(0, 7)) this.notifyMonth();
        this.focusAfter = `.day[data-date="${next}"]`;
    }

    // ---------- the day's panel ----------

    /** Another day: whatever is open gives way without a word, what can be saved saved and the rest kept (SHOW-134). */
    /**
     * @param event a day of the year pressed
     */
    chooseDay(event: { currentTarget: { dataset: { date: DateText } } }) {
        if (this.season) {
            const date = event.currentTarget.dataset.date;
            if (this.season.dates.includes(date)) this.dispatchEvent(new CustomEvent('openday', { detail: { date } }));
            return;
        }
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

    /** U13, SHOW-156: with no day chosen, the year's special days and programs (D151: the Calendar's summary). */
    get yearNotesShown() {
        return !this.panelOpen;
    }

    /** SHOW-156, SHOW-158 (D155): the setup needs fixed on the Calendar (special programs), shown here once. */
    get needs() {
        // Drawn only with today (hasData).
        return calendarNeeds(this.data, this.today as DateText);
    }

    get needsShown() {
        return !this.panelOpen && this.needs.count > 0;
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
        // Null when no day is chosen: then nothing is found, and the list is empty.
        return (this.byDate.get(this.chosen as DateText) ?? []).map((d) => {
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
        // Drawn only with today (hasData).
        return Boolean(this.chosen && this.chosen < (this.today as DateText));
    }

    /** Whether the center opens on the chosen day: a weekday it opens, not closed all day by a special day for the whole center. */
    get chosenCenterOpen() {
        // Boolean(this.chosen) comes first, so a day is chosen from then on (Boolean doesn't narrow it for the checker).
        return Boolean(this.chosen) && isOpenOn(this.center, this.chosen as DateText);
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
        // SETUP-40 (D264): a day the center no longer opens, with no program, is a quiet number, so focus
        // goes back to the year list's link that opened it.
        const chooseable = !date || this.openDays.includes(weekdayOf(date)) || (this.programsByDate.get(date) ?? []).length > 0;
        this.focusAfter = chooseable ? `.day[data-date="${date}"]` : `.kv-side .note-date[data-date="${date}"]`;
    }

    /** Escape closes the placing open, or else the panel, returning focus to the day (the special-day editor closes itself on Escape). */
    /**
     * @param event a key in the panel
     */
    panelKey(event: KeyboardEvent) {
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

    /**
     * @param event a special day's Change
     */
    changeSpecial(event: { currentTarget: { dataset: { id: Id } } }) {
        const id = event.currentTarget.dataset.id;
        if (this.editor?.id === id) return;
        this.openEditor(this.specialDays.find((x) => x.id === id));
    }

    /**
     * The shared special-day editor (D109) opens on a day (or a new one on the chosen date), its name
     * taking focus; a draft kept from before comes back as it was, checked again (SHOW-134).
     */
    openEditor(held: SpecialDay | null | undefined) {
        this.closeSpecialEditor();
        this.closePlacing();
        this.removing = NOT_ASKING;
        this.editorFocus = 'first';
        // Its save still waiting from before it was closed comes back to it: never sent twice (SHOW-134).
        // Opened from the day's panel (Add special day, Change), drawn only with a day chosen.
        const fresh = specialDayDraft(held ?? null, this.chosen as DateText);
        // Opened from the day's panel (Add special day, Change), drawn only with a day chosen.
        const back = takeBack(this.saves, specialKey(fresh, this.chosen as DateText), fresh);
        if (back.st) {
            // takeBack gives back the saves it is given (this.saves), less the one taken.
            this.saves = back.saves as Saves;
            this.special = back.st;
            this.status = SAVING;
            return;
        }
        // A new day pressed before the admin left: the day made since, never a second Add (SHOW-134).
        // Opened from the day's panel (Add special day, Change), drawn only with a day chosen.
        const made = held ? { st: null, lost: false } : madeSpecial(this.chosen as DateText, this.source);
        if (made.st) {
            // madeSpecial's editor is on a special day's draft.
            this.special = followSpecial(made.st as SpecialEditor, this.source);
            this.status = '';
            this.finishSpecialNow(false);
            return;
        }
        // openSpecial's editor is on a special day's draft; opened from the day's panel, drawn only with a day chosen.
        this.special = followSpecial(openSpecial(held, this.chosen as DateText, this.chosen as DateText) as SpecialEditor, this.source);
        this.status = made.lost ? lostWords('special day') : '';
        // Just opened, above.
        if (hasChanges((this.special as SpecialEditor).ed) && heldReason(this.special) !== 'refused') this.finishSpecialNow(false);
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
        return sentDays([this.saves, this.fileDrop?.sent], this.source);
    }

    /**
     * @param event the special-day editor's draftchange
     */
    editDraft(event: { detail: { draft: Values, clears: string[] } }) {
        const { draft, clears } = event.detail;
        // The editor is drawn, so sends draftchange, only while it is open.
        let st = this.special as Editor;
        for (const field of Object.keys(draft)) {
            if (draft[field] !== st.ed.draft[field]) st = typed(st, field, draft[field], [clearsFor(field)]);
        }
        this.special = { ...st, errors: Object.fromEntries(Object.entries(st.errors).filter(([k]) => !clears.includes(k))) };
    }

    /**
     * @param event the special-day editor's finish
     */
    finishSpecialEvent(event: { detail: { focus: boolean, byHand: boolean } }) {
        this.finishSpecialNow(event.detail.focus, event.detail.byHand);
    }

    /**
     * The editor's change finished: sent when it can be saved (SETUP-6), its errors shown otherwise.
     * A new day is made only by its press, Add special day (`byHand`).
     */
    finishSpecialNow(focus: boolean, byHand: boolean = false) {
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
        // The special day's editor is open only with a day chosen (it opens from the day's panel, and closes before the day goes).
        const out = finishSpecial(this.special, { data: this.source, words: this.words, sent: this.sentDays, key: specialKey(this.special.ed.draft, this.chosen as DateText), byHand });
        this.special = out.st;
        if (out.change) {
            // The special day's editor is open only with a day chosen (it opens from the day's panel, and closes before the day goes).
            letGo(specialKey(out.st.ed.draft, this.chosen as DateText));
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
        // The special day's editor is open only with a day chosen (it opens from the day's panel, and closes before the day goes).
        const key = specialKey(st.ed.draft, this.chosen as DateText);
        if (notSaved(st)) keep(key, keptOf(st));
        else letGo(key);
        if (isWaiting(st)) this.saves = merge(this.saves, st.saves);
        this.special = null;
        if (notSaved(st)) this.refusedAway(st, key, st.ed.draft.label?.trim() || 'The special day');
    }

    /** Cancel drops what wasn't saved: a day back as saved, a new one never made closes. */
    cancelSpecial() {
        // Its Cancel is drawn only while the editor is open.
        const st = cancel(this.special as SpecialEditor);
        // The special day's editor is open only with a day chosen (it opens from the day's panel, and closes before the day goes).
        letGo(specialKey(st.ed.draft, this.chosen as DateText));
        this.status = 'Changes discarded.';
        // cancel gives back the special day's editor it was given.
        if ((st as SpecialEditor).ed.draft.id) {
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
    sendChange(change: object, about: ChangeAbout, saying: string = 'Saving…') {
        const out = send(this.saves, change, about, 'year');
        this.saves = out.saves;
        this.status = saying;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    /**
     * @param event a special day's Remove
     */
    askRemove(event: { currentTarget: { dataset: { id: Id } } }) {
        const { id } = event.currentTarget.dataset;
        this.removing = ask(id, 'Remove it?');
        this.focusAfter = `[data-confirm="${id}"]`;
    }

    keepSpecial() {
        const id = this.removing?.id;
        this.removing = NOT_ASKING;
        this.focusAfter = `[data-remove="${id}"]`;
    }

    /**
     * @param event a key while "Remove it?" is asked
     */
    removeKey(event: KeyboardEvent) {
        if (this.removing && escapeKeeps(event)) this.keepSpecial();
    }

    /**
     * @param event a special day's Yes, remove
     */
    removeSpecial(event: { currentTarget: { dataset: { id: Id } } }) {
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
                this.status = SAVED; // the frame's saved line says it was removed (SHOW-134)
            },
            failed: (why) => {
                this.status = failedWords(`${label} wasn't removed`, why);
            }
        });
    }

    /**
     * SETUP-72: one day taken off a repeat: kept on the special day as a day taken off, so the rest
     * of the repeat stays (R23).
     */
    /**
     * @param event a repeating special day's Only this day
     */
    removeOneDay(event: { currentTarget: { dataset: { id: Id } } }) {
        const { id } = event.currentTarget.dataset;
        // Its button is on a special day listed in the day's panel, so it is found.
        const d = this.specialDays.find((x) => x.id === id) as SpecialDay;
        // In the day's panel, drawn only with a day chosen.
        const date = this.chosen as DateText;
        const label = d.label?.trim() || 'Special day';
        const skippedDates = [...new Set([...(d.skippedDates ?? []), date])].sort();
        this.removing = NOT_ASKING;
        this.focusAfter = '.kv-panel-title';
        this.sendChange({ type: 'saveRecord', kind: 'specialDay', record: { id, skippedDates } }, {
            matches: (data) => (data.center?.specialDays ?? []).some((x) => x.id === id && (x.skippedDates ?? []).includes(date)),
            done: () => {
                this.status = SAVED; // the frame's saved line says it was removed (SHOW-134)
            },
            failed: (why) => {
                this.status = failedWords(`${label} wasn't removed from ${shortDate(date)}`, why);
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
        return programsEmpty(this.words);
    }

    /** SETUP-82: the center's special programs, active first, then by name (programs.ts). */
    get programRows() {
        // Drawn only with today (hasData).
        return programRows({ data: this.source, from: this.from, to: this.to, today: this.today as DateText, chosenId: this.programId, words: this.words });
    }

    get hasPrograms() {
        return this.programs.length > 0;
    }

    addProgram() {
        this.openProgram('new');
    }

    /**
     * @param event a program in the list
     */
    chooseProgram(event: { currentTarget: { dataset: { program: Id } } }) {
        const id = event.currentTarget.dataset.program;
        if (id === this.programId) return;
        this.openProgram(id);
    }

    /**
     * A program's editor opens; whatever was open gives way without a word, and a draft kept from before comes back (SHOW-134).
     * @param id the program's, or 'new' for one being added
     */
    openProgram(id: Id) {
        this.closeEditors();
        this.chosen = null;
        this.removing = NOT_ASKING;
        this.removingPlaced = null;
        this.programId = id;
        const held = this.programs.find((p) => p.id === id);
        // Its save still waiting from before it was closed comes back to it: never sent twice (SHOW-134).
        const taken = takeBack(this.saves, programKey(id), programDraft(held));
        if (taken.st) {
            // takeBack gives back the saves it is given (this.saves), less the one taken.
            this.saves = taken.saves as Saves;
            this.programEd = taken.st;
            this.removingProgram = false;
            this.status = SAVING;
            this.focusAfter = '.kv-panel-title';
            return;
        }
        // What closing the program's editor keeps under its key (keptOf).
        const back = kept(programKey(id)) as Kept | null | undefined;
        // A new program pressed before the admin left: the program made since, never a second Add (SHOW-134).
        // madeFrom asks this only of a kept draft with what finds it (its making).
        const made = id === 'new' && madeFrom(back, this.programs, (x) => (x.name ?? '').trim() === (back as { making: Making }).making.name);
        if (made) {
            letGo(programKey('new'));
            this.programId = made.id;
            // Made is found only from a kept draft (back).
            this.programEd = resume({ draft: { ...(back as Kept).draft, id: made.id }, baseline: programDraft(made) });
            this.removingProgram = false;
            this.status = '';
            this.focusAfter = '.kv-panel-title';
            this.finishProgram(false);
            return;
        }
        this.programEd = back ? resume(back) : start(programDraft(held));
        if (back && held) this.programEd = follow(this.programEd, programDraft(held), nameOf(held));
        this.removingProgram = false;
        this.status = id === 'new' && back?.making ? lostWords(word('program', this.words)) : '';
        this.focusAfter = '.kv-panel-title';
        if (back && heldReason(this.programEd) !== 'refused') this.finishProgram(false);
    }

    /** The program's editor goes: its change finished, a draft that can't be saved kept (SHOW-134). */
    closeProgram() {
        if (this.programEd) {
            if (!this.leaving && this.programHeld !== 'refused') this.finishProgram(false);
            const st = this.programEd;
            // The program's editor is open only with its id (openProgram).
            const key = programKey(this.programId as Id);
            if (notSaved(st)) keep(key, keptOf(st));
            else letGo(key);
            if (isWaiting(st)) this.saves = merge(this.saves, st.saves);
            this.programId = null;
            this.programEd = null;
            if (notSaved(st)) this.refusedAway(st, key, (st.ed.draft.name ?? '').trim() || `The ${word('program', this.words)}`);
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
        // Read only in the program's form, drawn while its editor is open.
        return (this.program as ProgramDraft).where === 'room';
    }

    get wherePlace() {
        // Read only in the program's form, drawn while its editor is open.
        return (this.program as ProgramDraft).where === 'place';
    }

    get whoGroup() {
        // Read only in the program's form, drawn while its editor is open.
        return (this.program as ProgramDraft).who === 'group';
    }

    get whoStaff() {
        // Read only in the program's form, drawn while its editor is open.
        return (this.program as ProgramDraft).who === 'staff';
    }

    get whoGroupLabel() {
        return AWord('ageGroup', this.words);
    }

    get groupLabel() {
        return `${Word('ageGroup', this.words)} (required)`;
    }

    get chooseGroupLabel() {
        return `Choose ${aWord('ageGroup', this.words)}`;
    }

    get childrenLabel() {
        return `${Word('children', this.words)} (required)`;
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
        // Read only in the program's form, drawn while its editor is open, and with data (hasData).
        return roomOptions(this.source as Records, (this.program as ProgramDraft).roomId);
    }

    get programGroupOptions() {
        // Read only in the program's form, drawn while its editor is open, and with data (hasData).
        return groupOptions(this.source as Records, (this.program as ProgramDraft).ageGroupId);
    }

    get noRoomChosen() {
        // Read only in the program's form, drawn while its editor is open.
        return !(this.program as ProgramDraft).roomId;
    }

    get noGroupChosen() {
        // Read only in the program's form, drawn while its editor is open.
        return !(this.program as ProgramDraft).ageGroupId;
    }

    get programInvalid() {
        return invalidOf(this.programErrors);
    }

    get programDescribed() {
        return programDescribed(this.programErrors);
    }

    get hasProgramErrors() {
        return hasErrors(this.programErrors);
    }

    get programErrorSummary() {
        return summaryWords(this.programErrors);
    }

    /** A key typed in a box: kept, not sent. */
    /**
     * @param event a key typed in one of the program's boxes
     */
    typeProgram(event: ProgramInput) {
        // Its form is drawn only while its editor is open.
        this.programEd = typed(this.programEd as ProgramEditor, event.target.dataset.program, event.target.value, groupOf(PROGRAM_RELATED, event.target.dataset.program));
    }

    /** A box left, a time read or a box ticked: the program's change is finished (SHOW-134). */
    /**
     * @param event a box left, a time read or a box ticked
     */
    editProgram(event: ProgramInput) {
        this.pickProgram(event);
        this.finishProgram(false);
    }

    /** A choice moved in a list or among radios: kept as it moves (arrow keys step through it), not finished yet. */
    /**
     * @param event a choice moved
     */
    pickProgram(event: ProgramInput) {
        const field = event.target.dataset.program;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        // Its form is drawn only while its editor is open; the field is read by its name.
        if (value !== (this.program as Values)[field]) this.programEd = typed(this.programEd as ProgramEditor, field, value, groupOf(PROGRAM_RELATED, field));
    }

    /** A list, or a group of radios, left: its choice is finished. */
    /**
     * @param event focus leaving a list or a group of radios
     */
    leaveProgramChoice(event: { currentTarget: Node, relatedTarget: Node | null }) {
        if (event.currentTarget.contains?.(event.relatedTarget)) return;
        this.finishProgram(false);
    }

    /** Enter in a box finishes the program's change at once, focus going to anything left to fix; a new one is made only by its press. */
    /**
     * @param event a key in one of the program's boxes
     */
    programKey(event: KeyboardEvent & { target: Element }) {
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
        // Its Cancel is in the program's form, drawn while its editor is open, with its id.
        const id = this.programId as Id;
        letGo(programKey(id));
        // Its Cancel is in the program's form, drawn while its editor is open.
        this.programEd = cancel(this.programEd as ProgramEditor);
        this.status = 'Changes discarded.';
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
    finishProgram(focus: boolean, byHand: boolean = false) {
        if (!this.programEd) return;
        // Asked for by hand (Enter) with nothing changed, it is still checked, so its problems are said.
        if (focus && !hasChanges(this.programEd.ed)) {
            // Its editor is open (checked above).
            const errors = programProblems(this.program as ProgramDraft, { data: this.source, words: this.words });
            if (hasErrors(errors)) {
                this.programEd = { ...this.programEd, errors };
                this.status = '';
                this.focusAfter = '.program-form [aria-invalid="true"], .program-form [data-invalid="true"]';
                return;
            }
        }
        const before = idsOf(this.programs);
        // Its editor is open (checked above), so is the panel, with its id (openProgram).
        const id = this.programId as Id;
        // What was last sent, so the records are checked for it (a change sent later, once this editor has
        // closed, is checked for itself: SHOW-134).
        let sent: SentProgram | null = null;
        const out = finish(this.programEd, {
            byHand,
            // Once its press has sent it, changes finished while it is being made go after it.
            explicit: id === 'new' && !isWaiting(this.programEd),
            check: (d) => {
                // finish checks its editor's draft: the program's.
                const errors = programProblems(d as ProgramDraft, { data: this.source, words: this.words });
                if (hasErrors(errors)) return { errors, record: null };
                // finish checks its editor's draft: the program's.
                sent = programRecord(d as ProgramDraft);
                return { errors: NO_ERRORS, record: sent };
            },
            change: (r) => ({ type: 'saveRecord', kind: 'program', record: r }),
            // What an editor's save carries, read back when it is answered (saved).
            about: {
                key: programKey(id),
                // A new one: found again once made, never made twice (SHOW-134).
                isNew: id === 'new',
                known: before,
                matches: (data) => Boolean(find(data)),
                settle: (settled, data) => {
                    const saved = find(data);
                    if (this.programId === id && settled.ok && id === 'new' && saved) {
                        // A new program stays open as itself, ready to be placed on days.
                        this.programId = saved.id;
                        // The panel is still on this program (checked), so its editor is open.
                        const draft = { ...(this.programEd as ProgramEditor).ed.draft, id: saved.id };
                        // The panel is still on this program (checked), so its editor is open.
                        this.programEd = { ...(this.programEd as ProgramEditor), ed: { draft, baseline: { ...(this.programEd as ProgramEditor).ed.baseline, id: saved.id } } };
                        this.focusAfter = '[data-action="place-day"]';
                    } else if (this.programId === id && id === 'new') {
                        // Made but not as sent: still the one to change from now on, never made twice.
                        // Set by check before anything is sent, so before any answer.
                        const made = madeBy(this.programs, before, (x) => (x.name ?? '').trim() === (sent as SentProgram).name);
                        if (made) {
                            this.programId = made.id;
                            // The panel is still on this program (checked), so its editor is open.
                            const draft = { ...(this.programEd as ProgramEditor).ed.draft, id: made.id };
                            // The panel is still on this program (checked), so its editor is open.
                            this.programEd = { ...(this.programEd as ProgramEditor), ed: { draft, baseline: { ...(this.programEd as ProgramEditor).ed.baseline, id: made.id } } };
                        }
                    }
                    // Saved: the frame's saved line says so (SHOW-134).
                    if (settled.ok) this.status = SAVED;
                    // Set by check before anything is sent, so before any answer.
                    else this.status = this.programEd?.status ?? `${(sent as SentProgram).name} wasn't saved.`;
                }
            } as EditorAbout,
            // Its editor is open (checked above).
            name: ((this.program as ProgramDraft).name ?? '').trim() || this.addProgramLabel,
            prefix: 'program'
        });
        // Set by check before anything is sent, so before any answer is checked.
        const find: (data: Records) => Program | undefined = (data) => programSaved(data, sent as SentProgram, before);
        this.programEd = out.st;
        if (out.change) {
            letGo(programKey(id));
            this.status = out.st.status;
            this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
        } else if (hasErrors(out.st.errors)) {
            this.status = '';
            if (focus) this.focusAfter = '.program-form [aria-invalid="true"], .program-form [data-invalid="true"]';
        }
    }

    /** SETUP-85: the covers placed for the program open in the panel (in the records held). */
    get programCovers() {
        // Drawn only in a program's panel, open with its id.
        return programCovers(this.source, this.programId as Id);
    }

    get canRemoveProgram() {
        return !this.isNewProgram && !this.programCovers.length;
    }

    get showRemoveProgram() {
        return this.canRemoveProgram && !this.removingProgram && !this.placing;
    }

    get programCoversNote() {
        return this.isNewProgram ? '' : programCoversNote(this.programCovers, this.words);
    }

    get removeProgramAsk() {
        // Drawn only in a program's panel, open with its id.
        return removeProgramAsk(this.source, this.programId as Id, this.programTitle);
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

    /**
     * @param event a key while "Remove it?" is asked
     */
    removeProgramKey(event: KeyboardEvent) {
        if (this.removingProgram && escapeKeeps(event)) this.keepProgram();
    }

    removeProgram() {
        // Its Remove is in the program's panel, open with its id.
        const id = this.programId as Id;
        const name = this.programTitle;
        this.removingProgram = false;
        this.sendChange({ type: 'removeRecord', kind: 'program', id }, {
            matches: (data) => !(data.programs ?? []).some((p) => p.id === id),
            done: () => {
                if (this.programId === id) {
                    letGo(programKey(id));
                    this.placingEd = null;
                    this.programEd = null;
                    this.programId = null;
                }
                this.status = SAVED; // the frame's saved line says it was removed (SHOW-134)
                this.focusAfter = '[data-action="add-program"]';
            },
            failed: (why) => {
                this.status = failedWords(`${name} wasn't removed`, why);
            }
        });
    }

    /** SETUP-85: the program's placed days, first date first: "Sat, Dec 12, every Saturday until Sat, Dec 19, 2026". */
    get programPlacedRows() {
        // Drawn only in a program's panel, open with its id.
        return this.isNewProgram ? [] : programPlacedRows(this.source, this.programId as Id, this.heldProgram);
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

    /** SETUP-90: the special programs running on the chosen day, each with where, its hours, what it needs and how it repeats (placing.ts). */
    get chosenPrograms() {
        if (!this.chosen) return [];
        return chosenProgramRows({
            data: this.source, words: this.words, chosen: this.chosen, placed: this.programsByDate.get(this.chosen) ?? [],
            removingPlaced: this.removingPlaced, placingId: this.placing?.id, placingOpen: Boolean(this.placing)
        });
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
        // Its button is in the day's panel, drawn with a day chosen.
        this.openPlacing(newPlacing('day', { date: this.chosen as DateText }));
    }

    /** SETUP-86: from a program's panel: the program is that one, and the date is the admin's to choose; the program's own change is finished first. */
    placeFromProgram() {
        this.finishProgram(false);
        // Its button is in the program's panel, open with its id.
        this.openPlacing(newPlacing('program', { programId: this.programId as Id }));
    }

    /**
     * @param event a placed day's Change
     */
    changePlaced(event: { currentTarget: { dataset: { id: Id } } }) {
        // Its button is on a placed day listed in the day's panel, so it is found.
        const day = this.programDays.find((d) => d.id === event.currentTarget.dataset.id) as ProgramDay;
        this.openPlacing(placedDraft(day, { fixedProgram: true, fixedDate: true, from: 'day' }));
    }

    /** The placing editor opens; one open gives way without a word, and a draft kept from before comes back (SHOW-134). */
    openPlacing(draft: PlacingDraft) {
        this.closeSpecialEditor();
        this.closePlacing();
        const key = placingKey(draft);
        this.removingPlaced = null;
        this.removing = NOT_ASKING;
        this.focusAfter = '.placing-title';
        // Its save still waiting from before it was closed comes back to it: never placed twice (SHOW-134).
        const taken = takeBack(this.saves, key, draft);
        if (taken.st) {
            // takeBack gives back the saves it is given (this.saves), less the one taken.
            this.saves = taken.saves as Saves;
            this.placingEd = taken.st;
            this.status = SAVING;
            return;
        }
        // What closing the placing's editor keeps under its key (keptOf).
        const back = kept(key) as KeptPlacing | null | undefined;
        // A new placing pressed before the admin left: the placed day made since, never placed twice (SHOW-134).
        // madeFrom asks this only of a kept draft (back).
        const made = !draft.id && madeFrom(back, this.programDays, (x) => x.programId === (back as KeptPlacing).draft.programId && x.date === (back as KeptPlacing).draft.date);
        if (made) {
            letGo(key);
            // Made is found only from a kept draft (back).
            this.placingEd = resume({ draft: { ...(back as KeptPlacing).draft, id: made.id }, baseline: placedDraft(made, (back as KeptPlacing).draft) });
            this.status = '';
            this.finishPlacing(false);
            return;
        }
        this.placingEd = back ? resume(back) : start(draft);
        this.status = !draft.id && back?.making ? "This may not have been placed. Please check before placing it again." : '';
        if (back && heldReason(this.placingEd) !== 'refused') this.finishPlacing(false);
    }

    /** The placing editor goes: its change finished, a draft that can't be saved kept (SHOW-134). */
    closePlacing() {
        if (!this.placingEd) return;
        if (!this.leaving && this.placingHeld !== 'refused') this.finishPlacing(false);
        const st = this.placingEd;
        const key = placingKey(st.ed.draft);
        if (notSaved(st)) keep(key, keptOf(st));
        else letGo(key);
        if (isWaiting(st)) this.saves = merge(this.saves, st.saves);
        this.placingEd = null;
        if (notSaved(st)) this.refusedAway(st, key, `${nameOf(this.programs.find((x) => x.id === st.ed.draft.programId)) || `The ${word('program', this.words)}`} on ${shortDate(st.ed.draft.date)}`);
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
        // Read only in the placing's form, drawn while a placing is open.
        return placingTitle(this.placing as PlacingDraft, this.placingProgram, this.placeProgramLabel);
    }

    /** D180: the placing's small Close, named with what it closes. */
    get placingCloseLabel() {
        return `Close ${this.placingTitle}`;
    }

    get placingProgramLabel() {
        return `${Word('program', this.words)} (required)`;
    }

    get choosePlacingLabel() {
        return `Choose ${aWord('program', this.words)}`;
    }

    /** The active programs, by name; nothing chosen at first (D102). */
    get placingOptions() {
        // Read only in the placing's form, drawn while a placing is open.
        return placingOptions(this.programs, (this.placing as PlacingDraft).programId);
    }

    get noPlacingProgram() {
        // Read only in the placing's form, drawn while a placing is open.
        return !(this.placing as PlacingDraft).programId;
    }

    /** While a program is being placed from its own panel, its editor steps aside for one line of what it is. */
    get showProgramForm() {
        return !this.placing;
    }

    get programSummary() {
        // Drawn only in a program's panel, open with its id.
        return programFacts(this.source, this.programId as Id);
    }

    get showPlacingSelect() {
        // Read only in the placing's form, drawn while a placing is open.
        return !(this.placing as PlacingDraft).fixedProgram && this.hasPlacingOptions;
    }

    get showNoPrograms() {
        // Read only in the placing's form, drawn while a placing is open.
        return !(this.placing as PlacingDraft).fixedProgram && !this.hasPlacingOptions;
    }

    get placingDateField() {
        // Read only in the placing's form, drawn while a placing is open.
        return !(this.placing as PlacingDraft).fixedDate;
    }

    /** The day's actions show while nothing is being placed. */
    get dayActions() {
        return !this.placing;
    }

    get hasPlacingOptions() {
        return this.placingOptions.length > 0;
    }

    get noProgramsToPlace() {
        return noProgramsToPlace(this.hasPrograms, this.words);
    }

    get placingStartUsual() {
        return usualTime(this.placingProgram?.start);
    }

    get placingEndUsual() {
        return usualTime(this.placingProgram?.end);
    }

    get placingRepeatLabel() {
        // Read only in the placing's form, drawn while a placing is open.
        return repeatChoice((this.placing as PlacingDraft).date);
    }

    get placingRepeatNote() {
        // Read only in the placing's form, drawn while a placing is open.
        return placingRepeatNote(this.source, this.placing as PlacingDraft);
    }

    get hasPlaceErrors() {
        return hasErrors(this.placeErrors);
    }

    get placeErrorSummary() {
        return summaryWords(this.placeErrors);
    }

    get placeInvalid() {
        return invalidOf(this.placeErrors);
    }

    get placeDescribed() {
        // A placing's errors are by its fields (placementProblems).
        return { programId: (this.placeErrors as PlacementErrors).programId ? 'place-program-error' : null };
    }

    /** A date or time read: the placing's change is finished (SHOW-134). */
    /**
     * @param event a date or time read
     */
    editPlacing(event: PlacingInput) {
        this.pickPlacing(event);
        this.finishPlacing(false);
    }

    /** A program picked in the list: kept as the list moves (arrow keys step through it); finished once the list is left. */
    /**
     * @param event a program picked, or a date or time read
     */
    pickPlacing(event: PlacingInput) {
        const field = event.target.dataset.place;
        // Its form is drawn only while a placing is open; the field is read by its name.
        if (event.target.value !== (this.placing as Values)[field]) this.placingEd = typed(this.placingEd as PlacingEditor, field, event.target.value, groupOf(PLACING_RELATED, field));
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

    /**
     * @param event the placing's Repeats tick
     */
    togglePlacingRepeat(event: { target: { checked: boolean } }) {
        // Its form is drawn only while a placing is open.
        this.placingEd = typed(this.placingEd as PlacingEditor, 'repeats', event.target.checked, groupOf(PLACING_RELATED, 'repeats'));
        this.finishPlacing(false);
    }

    /** Cancel drops what wasn't saved: a placed day back as saved, a new placing never made closes. */
    cancelPlacing() {
        // Its Cancel is drawn only while a placing is open.
        const st = this.placingEd as PlacingEditor;
        letGo(placingKey(st.ed.draft));
        this.placingEd = cancel(st);
        this.status = 'Changes discarded.';
        if (st.ed.draft.id) return;
        this.closePlacingByHand();
    }

    /** Enter in a box finishes the placing's change at once, focus going to anything left to fix. */
    /**
     * @param event a key in one of the placing's boxes
     */
    placingEnter(event: KeyboardEvent & { target: Element }) {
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
    finishPlacing(focus: boolean, byHand: boolean = false) {
        if (!this.placingEd) return;
        if (focus && !hasChanges(this.placingEd.ed)) {
            // Its editor is open (checked above).
            const errors = placementProblems(this.placing as PlacingDraft, { data: this.source, words: this.words });
            if (hasErrors(errors)) {
                this.placingEd = { ...this.placingEd, errors };
                this.status = '';
                this.focusAfter = '.placing [aria-invalid="true"], .placing [data-invalid="true"], .placing .focus-error';
                return;
            }
        }
        // Its editor is open (checked above).
        const d = this.placing as PlacingDraft;
        const held = this.programDays.find((x) => x.id === d.id);
        const before = idsOf(this.programDays);
        let sent: PlacedSent | null = null;
        const out = finish(this.placingEd, {
            byHand,
            // Once its press has sent it, changes finished while it is being placed go after it.
            explicit: !d.id && !isWaiting(this.placingEd),
            check: (draft) => {
                // finish checks its editor's draft: the placing's.
                const errors = placementProblems(draft as PlacingDraft, { data: this.source, words: this.words });
                if (hasErrors(errors)) return { errors, record: null };
                // finish checks its editor's draft: the placing's.
                const record = placingRecord(draft as PlacingDraft, held);
                // placingRecord's record holds the placing's fields (its start, end and days taken off), from its draft.
                sent = { record, draft } as PlacedSent;
                return { errors: NO_ERRORS, record };
            },
            change: (record) => ({ type: 'saveRecord', kind: 'programDay', record }),
            // What an editor's save carries, read back when it is answered (saved).
            about: {
                key: placingKey(d),
                isNew: !d.id,
                known: before,
                matches: (data) => Boolean(placed(data)),
                settle: (settled, data) => {
                    // Set by check before anything is sent, so before any answer.
                    const name = nameOf(this.programs.find((p) => p.id === (sent as PlacedSent).draft.programId));
                    // A new placing, once made (or made in part), is the one changed from then on: never placed twice.
                    // Set by check before anything is sent, so before any answer.
                    const made = !(sent as PlacedSent).draft.id && (placed(data) ?? madeBy(data.programDays, before, (x) => x.programId === (sent as PlacedSent).draft.programId && x.date === (sent as PlacedSent).draft.date));
                    // A placing is open (placingEd, checked just before), so it has its draft.
                    if (made && this.placingEd && !(this.placing as PlacingDraft).id) {
                        const { draft, baseline } = this.placingEd.ed;
                        this.placingEd = { ...this.placingEd, ed: { draft: { ...draft, id: made.id }, baseline: { ...baseline, id: made.id } } };
                    }
                    if (!settled.ok) {
                        // Set by check before anything is sent, so before any answer.
                        this.status = `${name} wasn't ${(sent as PlacedSent).draft.id ? 'saved' : 'placed'}.`;
                        return;
                    }
                    // Set by check before anything is sent, so before any answer.
                    // Saved or placed: the frame's saved line says so (SHOW-134); the covers it took off
                    // with it (ACT-75) are said here, the saved line only counting them.
                    if ((sent as PlacedSent).draft.id && coversWent) this.sayDone(coversWent);
                    else this.status = SAVED;
                }
            } as EditorAbout,
            name: nameOf(this.placingProgram),
            prefix: 'placing'
        });
        // ACT-75: a changed day that no longer runs on some dates takes their covers with it (the door removes them); said once saved.
        let coversWent = '';
        // Set by check before anything is sent, so before any answer is checked.
        const placed: (data: Records) => ProgramDay | undefined = (data) => placedSaved(data, sent as PlacedSent, before);
        if (out.change && held) {
            // A change goes only once check has passed, which sets it; the checker can't see check (called inside
            // finish) set it, so it takes it for still null until it is read back as what it was declared.
            const taken = coversDropped(this.source, held, d, (sent as PlacedSent | null as PlacedSent).record);
            coversWent = taken.length ? `${coversCount(taken, this.words)} taken off on dates it no longer runs: ${coversList(taken)}.` : '';
        }
        this.placingEd = out.st;
        if (out.change) {
            letGo(placingKey(d));
            this.status = out.st.status;
            this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
        } else if (hasErrors(out.st.errors)) {
            this.status = '';
            if (focus) this.focusAfter = '.placing [aria-invalid="true"], .placing [data-invalid="true"], .placing .focus-error';
        }
    }

    /**
     * @param event a placed day's Remove
     */
    askRemovePlaced(event: { currentTarget: { dataset: { id: Id } } }) {
        if (this.placingEd) return;
        this.removingPlaced = event.currentTarget.dataset.id;
        this.focusAfter = `[data-confirm-placed="${this.removingPlaced}"]`;
    }

    keepPlaced() {
        const id = this.removingPlaced;
        this.removingPlaced = null;
        this.focusAfter = `[data-remove-placed="${id}"]`;
    }

    /**
     * @param event a key while "Remove it?" is asked
     */
    removePlacedKey(event: KeyboardEvent) {
        if (this.removingPlaced && escapeKeeps(event)) this.keepPlaced();
    }

    /** SETUP-91: removing a placed day: every day it repeats, or the only one. */
    /**
     * @param event a placed day's Yes, remove
     */
    removePlaced(event: { currentTarget: { dataset: { id: Id } } }) {
        const { id } = event.currentTarget.dataset;
        // Its button is on a placed day listed in the day's panel, so it is found.
        const day = this.programDays.find((x) => x.id === id) as ProgramDay;
        const name = nameOf(this.programs.find((p) => p.id === day?.programId));
        // ACT-75: the covers on the dates taken off go in the same all-or-nothing save, so Undo brings them all back.
        const covers = coversTakenOff(this.source, day, placedDates(day));
        const change = withCovers({ type: 'removeRecord', kind: 'programDay', id }, covers);
        const said = covers.length ? `${coversCount(covers, this.words)} taken off with it: ${coversList(covers)}.` : '';
        this.removingPlaced = null;
        this.focusAfter = '.kv-panel-title';
        this.sendChange(change, {
            matches: (data) => !(data.programDays ?? []).some((x) => x.id === id) && coversGone(data, covers),
            done: () => {
                // Removed: the frame's saved line says so (SHOW-134); with covers taken off too (ACT-75) it is said here, the saved line only counting them.
                this.status = said || SAVED;
            },
            failed: (why) => {
                this.status = failedWords(`${name} wasn't removed`, why);
            }
        });
    }

    /** SETUP-91: one day taken off a repeat, kept on the placed day as a day taken off, so the rest of the repeat stays (R27, as R23). */
    /**
     * @param event a repeating placed day's Only this day
     */
    removePlacedOne(event: { currentTarget: { dataset: { id: Id } } }) {
        const { id } = event.currentTarget.dataset;
        // Its button is on a placed day listed in the day's panel, so it is found.
        const day = this.programDays.find((x) => x.id === id) as ProgramDay;
        const name = nameOf(this.programs.find((p) => p.id === day?.programId));
        // In the day's panel, drawn only with a day chosen.
        const date = this.chosen as DateText;
        const skippedDates = [...new Set([...(day.skippedDates ?? []), date])].sort();
        // ACT-75: that day's covers go with it, in the same all-or-nothing save.
        const covers = coversTakenOff(this.source, day, [date]);
        const change = withCovers({ type: 'saveRecord', kind: 'programDay', record: { id, skippedDates } }, covers);
        const said = covers.length ? `${coversCount(covers, this.words)} taken off with it: ${coversList(covers)}.` : '';
        this.removingPlaced = null;
        this.focusAfter = '.kv-panel-title';
        this.sendChange(change, {
            matches: (data) => (data.programDays ?? []).some((x) => x.id === id && (x.skippedDates ?? []).includes(date)) && coversGone(data, covers),
            done: () => {
                // Removed: the frame's saved line says so (SHOW-134); with covers taken off too (ACT-75) it is said here.
                if (said) this.sayDone(said);
                else this.status = SAVED;
            },
            failed: (why) => {
                this.status = failedWords(`${name} wasn't removed from ${shortDate(date)}`, why);
            }
        });
    }

    // ---------- the school's calendar, dropped in (its own part: c-kvell-calendar-file-drop) ----------

    get fileDrop() {
        // A screen with its own shadow root, which draws the file's part as c-kvell-calendar-file-drop.
        return ((this.template as NonNullable<typeof this.template>).querySelector('c-kvell-calendar-file-drop') as FileDropPart | null);
    }

    /** Its change goes on to the frame, as this screen's own do; its answer comes back to it through `saved`. */
    /**
     * @param event the file's part's save
     */
    passSave(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    /** Its words, in this screen's one status line; with `ifShowing`, only while that line still says it. */
    /**
     * @param event the file's part's words
     */
    showStatus(event: { detail: { status: string, ifShowing?: string } }) {
        const { status, ifShowing } = event.detail;
        if (ifShowing === undefined || this.status === ifShowing) this.status = status;
    }

    /** D217: the box in the right column's action card while no list is shown. */
    get fileInPanel() {
        return !this.fileListed;
    }

    /**
     * D217: a list read is shown, or gone: the part is drawn again where it goes (the list atop the
     * middle, the box in the right column), carrying on with what it held and where focus went.
     * @param event the file's part's `listed`
     */
    fileMoved(event: CustomEvent) {
        const listed = Boolean(event.detail.listed);
        if (listed === this.fileListed) return;
        this.fileCarried = (event.target as unknown as { handOver(): object }).handOver();
        this.fileListed = listed;
    }

    /** Its days added: focus goes to the year's title. */
    focusYear() {
        this.focusAfter = '.year-title';
    }

    // ---------- shared ----------

    private openedYear = false;

    renderedCallback() {
        if (this.hasData && !this.season && !this.openedYear) {
            this.openedYear = true;
            const months = this.template?.querySelectorAll<HTMLElement>('.month');
            if (months && months.length > 1 && months[1].offsetTop > months[0].offsetTop) {
                this.template?.querySelector('.day[tabindex="0"]')?.closest('.month')?.scrollIntoView?.({ block: 'center' });
            }
        }
        if (this.hasData && !this.season) tellBar(this, this.bar);
        if (this.editorFocus) {
            // A screen with its own shadow root; the special-day editor, once drawn, takes focus where it is told.
            ((this.template as NonNullable<typeof this.template>).querySelector('c-kvell-special-day-editor') as { focusOn(what: string): void } | null)?.focusOn(this.editorFocus);
            this.editorFocus = null;
        }
        if (this.focusAfter) {
            // A screen with its own shadow root (not light DOM), so it has a template.
            const target = (this.template as NonNullable<typeof this.template>).querySelector(this.focusAfter) as HTMLElement | null;
            this.focusAfter = null;
            if (target) target.focus();
        }
    }
}
