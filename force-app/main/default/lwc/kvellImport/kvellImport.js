import { LightningElement, api } from 'lwc';
import { readSpreadsheet, fileBytes, writeWorkbook, toBase64, SheetError } from 'c/kvellSheets';
import { word, Word, aWord } from 'c/kvellWords';
import { hold, kept, letGo } from 'c/kvellDraft';
import { planImport, templateSheets, phaseChanges, phaseOutcome, phaseLabel, sortedSections, PHASES } from './importPlan';

let tokens = 0; // each phase's own token, so only the answer to it settles it
const SHOWN = 8; // rows listed before "Show all"
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * A file read and not saved yet, held while the admin is away (D108, IMPORT-14): when the import
 * goes (another screen, another Setup section) its review is kept with the location's drafts, for the
 * tab, and comes back when the import shows again in the same place (Setup, or the first setup), also
 * once a center being set up has its name. Never dropped silently.
 */
const PLACES = { firstSetup: 'import:firstSetup', setup: 'import:setup' };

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
 * It draws no card of its own, so it sits inside Setup's section or a step of the first setup.
 *
 * An import made while the center is being set up (from the first setup, or while the center has no
 * rooms or no teachers yet) is quiet: its changes carry `firstSetup`, so no message is drafted to
 * teachers about a center being set up (IMPORT-32); later imports draft as any change does (MSG-1).
 *
 * Inputs: `data` (the rules input), `today`, `saved` { token, ok, error }, `firstSetup` (shown in
 * the first setup).
 * Events: `save` { change: { type: 'saveRecords', changes, token, firstSetup? } }; `imported` once a save ends.
 */
export default class KvellImport extends LightningElement {
    @api today;
    @api firstSetup = false;
    quiet = false; // this import's changes draft no messages: decided when Save is pressed
    stage = 'choose'; // choose, reading, review, saving, done
    files = [];
    fileErrors = [];
    answers = {};
    plan = null;
    status = '';
    phase = null; // the phase being saved: { name, token, sent, skipped }
    results = []; // what each phase saved: { name, saved, notSaved, skipped, error }
    expanded = {}; // lists shown whole, by section and kind
    focusAfter = null;
    source;
    _saved;

    @api
    get data() {
        return this.source;
    }
    set data(value) {
        this.source = value;
        // What the file would do is worked out against the records as they now are (another admin may have changed them).
        if (this.stage === 'review') this.replan();
    }

    connectedCallback() {
        const held = kept(this.place);
        if (!held) return;
        letGo(this.place);
        this.files = held.files;
        this.answers = held.answers;
        this.expanded = held.expanded;
        this.stage = 'review';
        if (this.source) this.replan();
        this.status = `The list from ${this.fileNames} is still here; nothing from it is saved yet.`;
    }

    disconnectedCallback() {
        // A review not saved is held for when the import shows again; one saving or done is not.
        if (this.stage === 'review') hold(this.place, { files: this.files, answers: this.answers, expanded: this.expanded });
    }

    /** Where this import is shown: its review comes back there. */
    get place() {
        return this.firstSetup ? PLACES.firstSetup : PLACES.setup;
    }

    /** The answer to a phase's token: the records hold what that phase saved, so the next phase goes, or the import stops and says why. */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (!this.phase || value?.token !== this.phase.token) return;
        const { name, sent, skipped } = this.phase;
        const outcome = phaseOutcome(name, this.plan, this.source, sent);
        const error = value.ok ? null : (typeof value.error === 'string' && value.error.trim()) || 'Salesforce said no.';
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

    get intro() {
        const w = (k) => word(k, this.words);
        return `Fill in Kvell's template (or your own sheet with the same column names): ${w('ageGroups')}, each with its ${w('ratio')}; ${w('rooms')}; ${w('teachers')}; and each ${w('teacher')}'s usual week. Kvell matches each row to what it already holds by name: a name it doesn't know is added, one it knows is updated. Nothing is removed, and a blank cell never clears anything. You see everything it will do before it saves.`;
    }

    get sheetsHint() {
        return `The template has four sheets: ${templateSheets(this.words).map((s) => s.name).join(', ')}. Leave out any you don't need.`;
    }

    // ---------- the template ----------

    /** The template workbook, made here (no file is kept anywhere), saved by the browser as a download. */
    downloadTemplate() {
        const bytes = writeWorkbook(templateSheets(this.words));
        const link = document.createElement('a');
        link.href = `data:${XLSX};base64,${toBase64(bytes)}`;
        link.download = 'Kvell import template.xlsx';
        link.click();
        this.status = 'The template is downloading. Fill it in, then choose it here.';
    }

    // ---------- reading ----------

    chooseFile() {
        this.template.querySelector('input[type="file"]').click();
    }

    async readFiles(event) {
        const chosen = [...(event.target.files ?? [])];
        event.target.value = '';
        if (!chosen.length) return;
        this.stage = 'reading';
        this.status = `Reading ${chosen.map((f) => f.name).join(', ')}…`;
        const files = [];
        const fileErrors = [];
        for (const file of chosen) {
            try {
                 
                files.push(await readSpreadsheet(file.name, await fileBytes(file)));
            } catch (e) {
                fileErrors.push({ key: file.name, text: `Kvell couldn't read ${file.name}: ${e instanceof SheetError ? e.message : 'the file may be damaged. Open it in Excel, save it again, and choose it.'}` });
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
        this.status = this.plan.sections.length ? `Read ${files.map((f) => f.fileName).join(', ')}. Nothing is saved yet.` : '';
        this.focusAfter = '.review-title';
    }

    replan() {
        this.plan = planImport({ files: this.files, data: this.source, today: this.today, words: this.words, answers: this.answers });
    }

    // ---------- review ----------

    get fileNames() {
        return this.files.map((f) => f.fileName).join(', ');
    }

    get nothingFound() {
        return this.plan && !this.plan.sections.length;
    }

    get nothingFoundText() {
        return `Kvell found none of its sheets in ${this.fileNames}. Name the sheets and columns as the template does (${templateSheets(this.words).map((s) => s.name).join(', ')}), or download the template and copy your rows into it.`;
    }

    get ignored() {
        return (this.plan?.ignored ?? []).map((x) => ({ key: `${x.file}|${x.sheet}`, text: `Kvell didn't read the sheet "${x.sheet}"${this.files.length > 1 ? ` in ${x.file}` : ''}: it isn't one of its sheets.` }));
    }

    get summary() {
        const p = this.plan;
        if (!p) return '';
        const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
        const parts = [p.counts.adds && `add ${p.counts.adds}`, p.counts.changes && `change ${p.counts.changes}`].filter(Boolean);
        const will = parts.length ? `Kvell will ${parts.join(' and ')}.` : 'Kvell has nothing to add or change.';
        const same = p.counts.same ? ` ${p.counts.same} ${p.counts.same === 1 ? 'is' : 'are'} already the same or left out.` : '';
        const problems = p.counts.problems ? ` ${n(p.counts.problems, 'problem needs', 'problems need')} a look.` : '';
        return `${will}${same}${problems} Each sheet's list is below.`;
    }

    get questions() {
        return (this.plan?.questions ?? []).map((q) => ({
            id: q.id,
            text: q.text,
            legendId: `q-${q.id}`.replace(/[^\w-]/g, '_'),
            rows: `${q.section}, ${q.rows.length === 1 ? 'row' : 'rows'} ${q.rows.join(', ')}${q.answer !== undefined ? '. Kvell uses this answer for the rest of this import.' : ''}`,
            answered: q.answer !== undefined,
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

    answer(event) {
        const { question } = event.target.dataset;
        this.answers = { ...this.answers, [question]: event.target.value };
        this.replan();
    }

    get sections() {
        if (!this.plan) return [];
        return sortedSections(this.plan).map((s) => {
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

    showAll(event) {
        this.expanded = { ...this.expanded, [event.currentTarget.dataset.list]: true };
    }

    get saveDisabled() {
        return !this.plan || this.plan.unanswered > 0 || this.plan.toSave === 0 ? 'true' : null;
    }

    get saveHint() {
        if (!this.plan) return '';
        if (this.plan.unanswered) return `Answer the ${this.plan.unanswered === 1 ? 'question' : `${this.plan.unanswered} questions`} above first; Kvell doesn't guess.`;
        if (!this.plan.toSave) return 'There is nothing to add or change.';
        return 'Nothing is saved until you press Save the import.';
    }

    /** Whether saving now would be quiet: from the first setup, or while the center has no rooms or no teachers. */
    get settingUp() {
        const d = this.source ?? {};
        return Boolean(this.firstSetup) || !(d.rooms ?? []).length || !(d.teachers ?? []).length;
    }

    /** What the import tells teachers, said beside Save and in the report (IMPORT-32). */
    get messagesNote() {
        const w = (k) => word(k, this.words);
        const quiet = this.stage === 'review' ? this.settingUp : this.quiet;
        return quiet
            ? `No ${w('messages')} are drafted to ${w('teachers')} for this import: Kvell is being set up, so there is nothing to tell them.`
            : `${Word('teachers', this.words)} whose day this import changes get ${aWord('message', this.words)} drafted in To send, for you to check and send.`;
    }

    get removedNote() {
        const w = (k) => word(k, this.words);
        return `${w('rooms')}, ${w('teachers')} and ${w('usualSchedule')} blocks the file leaves out stay as they are, and so does every ${w('absence')} and ${w('cover')}.`;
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

    /** The next phase with anything to send, found against the records as they now are; none left: done. */
    nextPhase(from) {
        for (let i = from; i < PHASES.length; i++) {
            const name = PHASES[i];
            const { changes, skipped } = phaseChanges(name, this.plan, this.source);
            if (!changes.length) {
                if (skipped.length) this.results = [...this.results, { name, saved: [], notSaved: [], skipped, error: null }];
                continue;
            }
            const token = `import-${++tokens}`;
            this.phase = { name, token, sent: changes, skipped };
            this.status = `Saving ${phaseLabel(name, this.words).toLowerCase()} (${i + 1} of ${PHASES.length})…`;
            const sending = changes.map(({ row, ...change }) => change); // eslint-disable-line no-unused-vars
            this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: sending, token, ...(this.quiet ? { firstSetup: true } : {}) } } }));
            return;
        }
        this.finish();
    }

    finish() {
        this.stage = 'done';
        const refused = this.results.some((r) => r.error || r.notSaved.length || r.skipped.length);
        this.status = refused ? 'The import stopped part way. What was saved is listed below.' : 'Saved.';
        this.focusAfter = '.report-title';
        this.dispatchEvent(new CustomEvent('imported'));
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
            const rows = (list) => {
                const unique = [...new Set(list)].sort((a, b) => a - b);
                return `${unique.length === 1 ? 'row' : 'rows'} ${unique.join(', ')}`;
            };
            const lines = [];
            if (r.saved.length) lines.push({ key: 'saved', text: `Saved ${r.saved.length}, from ${rows(r.saved)}.` });
            if (r.error) lines.push({ key: 'error', warning: true, text: `Salesforce refused: ${r.error.replace(/[.!]*$/, '.')}` });
            if (r.notSaved.length) lines.push({ key: 'not', warning: true, text: `Not saved: ${rows(r.notSaved)}.` });
            if (r.skipped.length) lines.push({ key: 'skipped', warning: true, text: `Left out, since what they need wasn't saved: ${rows(r.skipped)}.` });
            return { key: r.name, label, lines: lines.map((l) => ({ ...l, className: l.warning ? 'kv-warning' : '' })) };
        });
    }

    get reportAgain() {
        return this.results.some((r) => r.error || r.notSaved.length || r.skipped.length)
            ? 'Fix what was refused and import the same file again: what was saved is matched by name, so nothing is added twice.'
            : `Kvell now holds what the file gave. Check ${Word('rooms', this.words)} and ${Word('teachers', this.words)} to see it.`;
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        if (target) target.focus();
    }
}
