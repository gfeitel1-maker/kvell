// @ts-check
import { LightningElement, api } from 'lwc';
import { readSpreadsheet, fileBytes, writeWorkbook, toBase64, SheetError } from 'c/kvellSheets';
import { word, Word } from 'c/kvellWords';
import { hold, kept, letGo } from 'c/kvellDraft';
import { failedWords, outcomeUnknown } from 'c/kvellSaveTracker';
import { longDate } from 'c/kvellDateTime';
import { planImport, templateSheets, phaseChanges, phaseOutcome, partSize, phaseLabel, sortedSections, PHASES } from './importPlan';
/** @import { Records, DateText } from 'kvell/types' */
/** @import { Spreadsheet } from 'c/kvellSheets' */
/** @import { Answer } from 'c/kvellSaveTracker' */
/** @import { Plan, Phase, Change, Line } from './importPlan' */

/**
 * @typedef {'choose' | 'reading' | 'review' | 'saving' | 'done'} Stage
 * @typedef {{ name: Phase, changes: Change[], skipped: number[], gone: number, token: string }} Saving
 *   the phase being saved (gone: how many of its changes have been sent; token: the part sent last)
 * @typedef {{ name: Phase, saved: number[], notSaved: number[], skipped: number[], error: string | null }} PhaseResult what a phase saved
 * @typedef {{ files: Spreadsheet[], answers: Record<string, unknown>, expanded: Record<string, boolean> }} HeldReview
 *   a review not saved, held while the admin is away
 */

/**
 * ["a", "b", "c"] as "a, b and c".
 * @type {(list: string[]) => string}
 */
const andList = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '');

let tokens = 0; // each save's own token, so only the answer to it settles it
// The most records one save holds: Salesforce takes about 150 saves of a record in one go, and a room
// may need three (itself, and its age groups added and taken off), so a big file goes in parts (IMPORT-11).
const MOST_AT_ONCE = 40;
const SHOWN = 8; // rows listed before "Show all"
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * A file read and not saved yet, held while the admin is away (D108, IMPORT-14): when the import
 * goes (another screen, another Setup section) its review is kept with the location's drafts, for the
 * tab, and comes back when the import shows again in Setup, also once a center being set up has its
 * name. Never dropped silently.
 */
const PLACES = { setup: 'import:setup' };

/**
 * The template workbook, made here (no file is kept anywhere), saved by the browser as a download
 * (IMPORT-4); the first setup's box offers it too (SETUP-170).
 * @param {Record<string, string> | undefined} words the center's words
 */
export function downloadTemplate(words) {
    const bytes = writeWorkbook(templateSheets(words));
    const link = document.createElement('a');
    link.href = `data:${XLSX};base64,${toBase64(bytes)}`;
    link.download = 'Kvell import template.xlsx';
    link.click();
}

/** Every held review gone (a test's fresh start). */
export function forgetHeldImports() {
    Object.values(PLACES).forEach(letGo);
}

/**
 * Import from a spreadsheet (docs/protocol/import.md; D24, D44, D94): the template to download, a
 * filled .xlsx or .csv read in the browser, then, before anything is saved, what Kvell will add and
 * change per sheet, the problems per row, and the questions it asks instead of guessing. Saving goes
 * in order (age groups, rooms with their age groups, teachers, usual blocks), each phase with its own
 * token, and the report says what was saved and what wasn't. Nothing is ever removed.
 *
 * It draws no card of its own, so it sits inside Setup's section.
 *
 * An import made while the center has no rooms or no teachers yet is quiet: its changes carry
 * `firstSetup`, so no message is drafted to teachers about a center being set up (IMPORT-32); later
 * imports draft as any change does (MSG-1).
 *
 * Inputs: `data` (the rules input), `today`, `saved` { token, ok, error }, and `from`: the first day of a
 * new school year, when one is being prepared (IMPORT-39, D153), from which every usual block it
 * changes takes effect instead of today; `waitForCenter` (the first setup's, SETUP-178): Save waits
 * while the location has no center yet.
 * Events: `save` { change: { type: 'saveRecords', changes, token, firstSetup? } }; `imported` once a save ends.
 */
export default class KvellImport extends LightningElement {
    /** @type {DateText | undefined} */
    @api today;
    @api waitForCenter = false;
    /** @type {DateText} */
    _from = '';
    quiet = false; // this import's changes draft no messages: decided when Save is pressed
    /** @type {Stage} */
    stage = 'choose'; // choose, reading, review, saving, done
    /** @type {Spreadsheet[]} */
    files = [];
    /** @type {{ key: string, text: string }[]} */
    fileErrors = [];
    /** @type {Record<string, unknown>} */
    answers = {};
    /** @type {Plan | null} */
    plan = null;
    status = '';
    /** @type {Saving | null} */
    phase = null; // the phase being saved: { name, token, changes, skipped, gone } (gone: how many of its changes have been sent)
    /** @type {PhaseResult[]} */
    results = []; // what each phase saved: { name, saved, notSaved, skipped, error }
    /** @type {Record<string, boolean>} */
    expanded = {}; // lists shown whole, by section and kind
    /** @type {string | null} */
    focusAfter = null;
    /** @type {Records | undefined} */
    source;
    /** @type {Answer | undefined} */
    _saved;

    @api
    get data() {
        return this.source;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.source = value;
        // What the file would do is worked out against the records as they now are (another admin may have changed them).
        if (this.stage === 'review') this.replan();
    }

    /** IMPORT-39: a new school year's first day; a file under review is worked out again from it. */
    @api
    get from() {
        return this._from;
    }
    /** @param {DateText | null | undefined} value */
    set from(value) {
        this._from = value || '';
        if (this.stage === 'review') this.replan();
    }

    /** IMPORT-39: said before anything else while a new school year is prepared: what waits for its first day, and what doesn't. */
    get newYearText() {
        const on = this._from;
        if (!on || !this.today || on <= this.today) return '';
        /** @type {(k: string) => string} */
        const w = (k) => word(k, this.words);
        return `For the new school year: who is in which ${w('room')}, and when, changes from ${longDate(on, this.today)}. Today's coverage stays as it is. Other details (a ${w('teacher')}'s role, a ${w('room')}'s children) change when you save.`;
    }

    connectedCallback() {
        // What disconnectedCallback holds there.
        const held = /** @type {HeldReview | null | undefined} */ (kept(this.place));
        if (!held) return;
        letGo(this.place);
        this.files = held.files;
        this.answers = held.answers;
        this.expanded = held.expanded;
        this.stage = 'review';
        if (this.source) this.replan();
        this.status = `${this.fileNames} ${this.files.length === 1 ? "hasn't" : "haven't"} been saved yet.`;
    }

    disconnectedCallback() {
        // A review not saved is held for when the import shows again; one saving or done is not.
        if (this.stage === 'review') hold(this.place, { files: this.files, answers: this.answers, expanded: this.expanded });
    }

    /** Where this import is shown: its review comes back there. */
    get place() {
        return PLACES.setup;
    }

    /** The answer to a phase's token: the records hold what that phase saved, so the next phase goes, or the import stops and says why. */
    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value */
    set saved(value) {
        this._saved = value;
        if (!this.phase || value?.token !== this.phase.token) return;
        const { name, changes, skipped, gone } = this.phase;
        const error = value.ok ? null : (typeof value.error === 'string' && value.error.trim()) || 'Salesforce said no.';
        if (!error && gone < changes.length) {
            this.sendPart();
            return;
        }
        // A phase is saved only from a plan (save, then nextPhase).
        const outcome = phaseOutcome(name, /** @type {Plan} */ (this.plan), this.source, changes);
        this.results = [...this.results, { name, ...outcome, skipped, error }];
        this.phase = null;
        if (error) this.finish();
        else this.nextPhase(PHASES.indexOf(name) + 1);
    }

    /**
     * An import still saving: leaving would stop it part way, so the frame asks first (SHOW-35,
     * IMPORT-14). A file read and not saved asks nothing (D108); it is read again when chosen again.
     */
    @api
    isStillSaving() {
        return this.stage === 'saving';
    }

    get words() {
        return this.source?.words;
    }

    get isChoosing() {
        return this.stage === 'choose' || this.stage === 'reading';
    }

    get isReview() {
        return this.stage === 'review';
    }

    get isSaving() {
        return this.stage === 'saving';
    }

    get isDone() {
        return this.stage === 'done';
    }

    get readingNow() {
        return this.stage === 'reading' ? 'true' : null;
    }

    // ---------- the template ----------

    /** The template workbook, made here (no file is kept anywhere), saved by the browser as a download. */
    downloadTemplate() {
        downloadTemplate(this.words);
        this.status = 'The template is downloading.';
    }

    // ---------- reading ----------

    chooseFile() {
        // A screen with its own shadow root, and the choosing step always has its file input.
        /** @type {HTMLInputElement} */ (/** @type {NonNullable<typeof this.template>} */ (this.template).querySelector('input[type="file"]')).click();
    }

    /** @param {{ target: HTMLInputElement }} event the file input's change */
    readFiles(event) {
        const chosen = [...(event.target.files ?? [])];
        event.target.value = '';
        return this.read(chosen);
    }

    /**
     * Files chosen elsewhere (the first setup's box, SETUP-178), read as if chosen here.
     * @param {File[]} chosen
     */
    @api
    async read(chosen) {
        if (!chosen.length) return;
        this.stage = 'reading';
        this.status = `Reading ${chosen.map((f) => f.name).join(', ')}…`;
        /** @type {Spreadsheet[]} */
        const files = [];
        /** @type {{ key: string, text: string }[]} */
        const fileErrors = [];
        for (const file of chosen) {
            try {
                 
                files.push(await readSpreadsheet(file.name, await fileBytes(file)));
            } catch (e) {
                fileErrors.push({ key: file.name, text: e instanceof SheetError ? `${file.name}: ${e.message}` : `${file.name} couldn't be read. Try saving it again in Excel.` });
            }
        }
        this.files = files;
        this.fileErrors = fileErrors;
        this.answers = {};
        this.expanded = {};
        if (!files.length) {
            this.stage = 'choose';
            this.status = '';
            this.focusAfter = '.file-error';
            return;
        }
        this.stage = 'review';
        this.replan();
        // replan has just made it.
        this.status = /** @type {Plan} */ (this.plan).sections.length ? `Read ${files.map((f) => f.fileName).join(', ')}. Nothing is saved yet.` : '';
        this.focusAfter = '.review-title';
    }

    replan() {
        // The frame gives today.
        this.plan = planImport({ files: this.files, data: this.source, today: /** @type {DateText} */ (this.today), from: this._from, words: this.words, answers: this.answers });
    }

    // ---------- review ----------

    get fileNames() {
        return this.files.map((f) => f.fileName).join(', ');
    }

    get nothingFound() {
        return this.plan && !this.plan.sections.length;
    }

    get nothingFoundText() {
        return `Nothing to import in ${this.fileNames}. Please copy your rows into the template.`;
    }

    /** A one-sheet roster is read too (D153, IMPORT-33), so a center's own list needs no template. */
    get rosterIntro() {
        /** @type {(k: string) => string} */
        const w = (k) => word(k, this.words);
        return `Or choose a roster: one sheet with each ${w('teacher')}'s name, role and ${w('room')} (days and times if you have them).`;
    }

    /** The columns of a sheet read that Kvell didn't read, named (IMPORT-36). */
    get unread() {
        return (this.plan?.unread ?? []).map((x) => ({
            key: `${x.file}|${x.sheet}`,
            text: `Not read on the sheet "${x.sheet}"${this.files.length > 1 ? ` in ${x.file}` : ''}: ${andList(x.columns)}.`
        }));
    }

    get ignored() {
        return (this.plan?.ignored ?? []).map((x) => ({ key: `${x.file}|${x.sheet}`, text: `Skipped the sheet "${x.sheet}" in ${x.file}.` }));
    }

    get summary() {
        const p = this.plan;
        if (!p) return '';
        const { adds, changes, same, problems } = p.counts;
        const doing = [adds && `${adds} to add`, changes && `${changes} to change`].filter(Boolean);
        const rest = [same && `${same} unchanged`, problems && `${problems} ${problems === 1 ? 'problem' : 'problems'}`].filter(Boolean);
        if (!doing.length) return `Nothing to add or change.${rest.length ? ` ${rest.join(', ')}.` : ''}`;
        return `${[...doing, ...rest].join(', ')}.`;
    }

    get questions() {
        return (this.plan?.questions ?? []).map((q) => ({
            id: q.id,
            text: q.text,
            legendId: `q-${q.id}`.replace(/[^\w-]/g, '_'),
            textId: `t-${q.id}`.replace(/[^\w-]/g, '_'),
            rows: `${q.section}, ${q.rows.length === 1 ? 'row' : 'rows'} ${q.rows.join(', ')}`,
            answered: q.answer !== undefined,
            // A question answered by typing a number (a new room's children, IMPORT-35).
            number: Boolean(q.number),
            value: q.given ?? '',
            errorId: `e-${q.id}`.replace(/[^\w-]/g, '_'),
            error: q.number && q.given && q.answer === undefined ? `"${q.given}" isn't a number of children. Write a whole number from 0 to 9999.` : '',
            invalid: q.number && q.given && q.answer === undefined ? 'true' : null,
            // The box names the error only while there is one; the error is announced as it appears.
            describedBy: q.number && q.given && q.answer === undefined ? `e-${q.id}`.replace(/[^\w-]/g, '_') : null,
            choices: q.choices.map((c) => ({ key: `${q.id}|${c.value}`, value: c.value, label: c.label, checked: q.answer === c.value, name: q.id }))
        }));
    }

    get hasQuestions() {
        return this.questions.length > 0;
    }

    get questionsTitle() {
        const open = this.plan?.unanswered ?? 0;
        return open ? `Questions · ${open} to answer` : 'Questions · all answered';
    }

    /** @param {{ target: { dataset: { question: string }, value: string } }} event a question's answer, chosen or typed */
    answer(event) {
        const { question } = event.target.dataset;
        this.answers = { ...this.answers, [question]: event.target.value };
        this.replan();
    }

    get sections() {
        if (!this.plan) return [];
        return sortedSections(this.plan).map((s) => {
            /** @type {(kind: string, items: Line[], open: boolean) => { key: string, items: { key: string, text: string }[], more: string, has: boolean }} */
            const list = (kind, items, open) => {
                const key = `${s.key}|${kind}`;
                const all = this.expanded[key];
                return {
                    key,
                    items: (all || open ? items : items.slice(0, SHOWN)).map((x, i) => ({ key: `${key}|${i}`, text: x.text })),
                    more: !all && !open && items.length > SHOWN ? `Show all ${items.length}` : '',
                    has: items.length > 0
                };
            };
            const waiting = s.waiting.length ? `${s.waiting.length === 1 ? 'Row' : 'Rows'} ${[...s.waiting].sort((a, b) => a - b).join(', ')} ${s.waiting.length === 1 ? 'waits' : 'wait'} for an answer above.` : '';
            return {
                key: s.key,
                titleId: `sheet-${s.key}`.replace(/[^\w-]/g, '_'),
                title: s.title,
                from: this.files.length > 1 || s.sheet !== s.title ? `From the sheet "${s.sheet}"${this.files.length > 1 ? ` in ${s.file}` : ''}` : '',
                counts: [`${s.adds.length} to add`, `${s.changes.length} to change`, `${s.same.length} already the same`, `${s.problems.length} ${s.problems.length === 1 ? 'problem' : 'problems'}`].join(' · '),
                problems: list('problems', s.problems, true),
                changes: list('changes', s.changes, false),
                adds: list('adds', s.adds, false),
                same: list('same', s.same, false),
                waiting
            };
        });
    }

    /** @param {{ currentTarget: { dataset: { list: string } } }} event a list's Show all */
    showAll(event) {
        this.expanded = { ...this.expanded, [event.currentTarget.dataset.list]: true };
    }

    get saveDisabled() {
        return !this.plan || this.plan.unanswered > 0 || this.plan.toSave === 0 || this.centerMissing ? 'true' : null;
    }

    get saveHint() {
        if (!this.plan) return '';
        if (this.plan.unanswered) return `Answer the ${this.plan.unanswered === 1 ? 'question' : `${this.plan.unanswered} questions`} above first.`;
        if (!this.plan.toSave) return 'There is nothing to add or change.';
        // HIST-22: nothing saves before the center does, so the import says so before, never at the end (SETUP-178).
        if (this.centerMissing) return `Save your ${word('center', this.words)} first.`;
        return 'Not saved yet';
    }

    /** SETUP-178: in the first setup, nothing saves before the center does (HIST-22). */
    get centerMissing() {
        return this.waitForCenter && !this.source?.center?.id;
    }

    /** Whether saving now would be quiet: while the center has no rooms or no teachers (IMPORT-32). */
    get settingUp() {
        const d = this.source ?? {};
        return !(d.rooms ?? []).length || !(d.teachers ?? []).length;
    }

    /** What the import tells teachers, said beside Save and in the report (IMPORT-32). */
    get messagesNote() {
        /** @type {(k: string) => string} */
        const w = (k) => word(k, this.words);
        const quiet = this.stage === 'review' ? this.settingUp : this.quiet;
        return quiet
            ? `${Word('teachers', this.words)} won't be messaged about this import.`
            : `You can review ${w('messages')} to ${w('teachers')} in To send.`;
    }

    startOver() {
        this.status = this.stage === 'review' ? 'Nothing was saved.' : '';
        this.stage = 'choose';
        this.plan = null;
        this.files = [];
        this.fileErrors = [];
        this.results = [];
        this.focusAfter = '[data-action="choose"]';
    }

    // ---------- saving ----------

    save() {
        if (this.saveDisabled) {
            this.status = this.saveHint;
            return;
        }
        this.quiet = this.settingUp;
        this.stage = 'saving';
        this.results = [];
        this.nextPhase(0);
    }

    /**
     * The next phase with anything to send, found against the records as they now are; none left: done.
     * @param {number} from
     */
    nextPhase(from) {
        for (let i = from; i < PHASES.length; i++) {
            const name = PHASES[i];
            // Saving starts only from a plan (save is offered only once there is one).
            const { changes, skipped } = phaseChanges(name, /** @type {Plan} */ (this.plan), this.source);
            if (!changes.length) {
                if (skipped.length) this.results = [...this.results, { name, saved: [], notSaved: [], skipped, error: null }];
                continue;
            }
            // Its token is given by sendPart, just below, before any answer can come.
            this.phase = /** @type {Saving} */ ({ name, changes, skipped, gone: 0 });
            this.status = `Saving ${phaseLabel(name, this.words).toLowerCase()} (${i + 1} of ${PHASES.length})…`;
            this.sendPart();
            return;
        }
        this.finish();
    }

    /** The next part of the phase being saved, in its order. */
    sendPart() {
        // Sent only while a phase is being saved (nextPhase, or its answer).
        const { changes, gone } = /** @type {Saving} */ (this.phase);
        const token = `import-${++tokens}`;
        const part = changes.slice(gone, gone + partSize(changes, gone, MOST_AT_ONCE));
        // Sent only while a phase is being saved (nextPhase, or its answer).
        this.phase = { .../** @type {Saving} */ (this.phase), token, gone: gone + part.length };
        const sending = part.map(({ row, together, ...change }) => change); // eslint-disable-line no-unused-vars
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: sending, token, ...(this.quiet ? { firstSetup: true } : {}) } } }));
    }

    finish() {
        this.stage = 'done';
        const refused = this.results.some((r) => r.error || r.notSaved.length || r.skipped.length);
        const unknown = this.results.some((r) => outcomeUnknown(r.error));
        this.status = unknown ? 'Some of the import may not have saved.' : refused ? "Some of the import wasn't saved." : 'Saved.';
        this.focusAfter = '.report-title';
        // saved: every row saved, nothing to read in the report (the first setup then closes it, SETUP-178).
        this.dispatchEvent(new CustomEvent('imported', { detail: { saved: !refused && !unknown } }));
    }

    get progress() {
        const done = new Set(this.results.map((r) => r.name));
        return PHASES.map((name) => {
            const state = done.has(name) ? 'Done' : this.phase?.name === name ? 'Saving…' : 'Waiting';
            return { key: name, text: `${phaseLabel(name, this.words)}: ${state}`, className: state === 'Saving…' ? 'step-now' : 'kv-muted' };
        });
    }

    get report() {
        return this.results.map((r) => {
            const label = phaseLabel(r.name, this.words);
            /** @type {(list: number[]) => string} */
            const rows = (list) => {
                const unique = [...new Set(list)].sort((a, b) => a - b);
                return `${unique.length === 1 ? 'row' : 'rows'} ${unique.join(', ')}`;
            };
            const lines = [];
            if (r.saved.length) lines.push({ key: 'saved', text: `Saved ${r.saved.length}, from ${rows(r.saved)}.` });
            if (r.error) lines.push({ key: 'error', warning: true, text: failedWords("Couldn't save", r.error) });
            if (r.notSaved.length) lines.push({ key: 'not', warning: true, text: `Not saved: ${rows(r.notSaved)}.` });
            if (r.skipped.length) lines.push({ key: 'skipped', warning: true, text: `Left out, since what they need wasn't saved: ${rows(r.skipped)}.` });
            return { key: r.name, label, lines: lines.map((l) => ({ ...l, className: l.warning ? 'kv-warning' : '' })) };
        });
    }

    get reportAgain() {
        return this.results.some((r) => r.error || r.notSaved.length || r.skipped.length)
            ? 'Please check those rows and import the file again. Nothing will be added twice.'
            : '';
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        // A screen with its own shadow root (not light DOM), so it has a template.
        const target = /** @type {HTMLElement | null} */ (/** @type {NonNullable<typeof this.template>} */ (this.template).querySelector(this.focusAfter));
        this.focusAfter = null;
        if (target) target.focus();
    }
}
