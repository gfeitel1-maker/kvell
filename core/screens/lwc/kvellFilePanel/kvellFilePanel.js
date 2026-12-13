import { LightningElement, api } from 'lwc';
import { word, count } from 'c/kvellWords';
import { readFile, FileError } from 'c/kvellFile';

// What a file holds, as the admin is told it: each of its lists, with the center's word where it has one.
const SAID = [
    ['rooms', 'room'],
    ['teachers', 'teacher'],
    ['ageGroups', 'ageGroup'],
    ['usualBlocks', null, 'schedule block'],
    ['absences', 'absence'],
    ['requests', null, 'time-off request'],
    ['covers', 'cover'],
    ['specialDays', null, 'special day'],
    ['programs', null, 'special program'],
    ['messages', 'message']
];
let asked = null; // the file being made, kept though the admin looks at another screen meanwhile; each is downloaded once
const LARGEST = 50000000; // bytes: a center of a hundred teachers, years on, is a tenth of this

/**
 * Back up or move (docs/protocol/file.md): everything at the location shown saved as one Kvell file,
 * and a Kvell file opened as a new location. The frame does the work (kvellFile.fileWork), so it goes on
 * whatever screen is shown.
 *
 * Inputs: `data`, `work` (what fileWork last showed), `openOnly` (before there is a center: nothing to save yet, FILE-9).
 * Event: `kvellfile` with { do: 'save', id }, { do: 'open', file, name } or { do: 'go', location }.
 */
export default class KvellFilePanel extends LightningElement {
    @api data;
    @api openOnly = false;
    chosen = null; // the file read, waiting to be opened
    name = ''; // what its location will be called
    nameError = '';
    readError = '';
    downloaded = '';
    seen = null; // an answer already told, for a file opened before the one chosen now
    _work;
    focusAfter = null;

    @api
    get work() {
        return this._work;
    }
    set work(value) {
        // What had focus goes when the answer comes: it moves to the answer, unless the admin is elsewhere.
        if (this._work?.doing === 'open' && value?.report && this.template.activeElement) this.focusAfter = '[data-note="report"] .kv-title';
        this._work = value;
        if (value?.did === 'save' && value.file && asked === value.file.id) {
            asked = null;
            this.download(value.file);
        }
    }

    get words() {
        return this.data?.words;
    }

    get showSave() {
        return !this.openOnly;
    }

    get absentWord() {
        return word('absent', this.words);
    }

    get busyNow() {
        return this._work?.doing ? 'true' : null;
    }

    // ---------- saving ----------

    get saveAbout() {
        return `Keep a backup, or move to another Kvell. It holds everything at ${this.data?.center?.name?.trim() || `this ${word('location', this.words)}`}.`;
    }

    get saveStatus() {
        const { doing, done, total } = this._work ?? {};
        if (doing === 'save') return total ? `Making the file… ${done + 1} of ${total}` : 'Making the file…';
        return this.downloaded;
    }

    get saveError() {
        return this._work?.did === 'save' ? this._work.error : '';
    }

    save() {
        if (this.busyNow) return;
        this.downloaded = '';
        asked = newId();
        this.dispatchEvent(new CustomEvent('kvellfile', { detail: { do: 'save', id: asked } }));
    }

    /** The browser's own download: nothing is kept anywhere else. */
    download(file) {
        const name = `${file.location.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Kvell'} ${localDay(file.savedAt)}.kvell`;
        const link = document.createElement('a');
        link.href = address(JSON.stringify(file));
        link.download = name;
        link.click();
        this.downloaded = `${name} is downloading.`;
    }

    // ---------- choosing a file ----------

    /** Opened only to look at, a copy of this place is in the way: its teachers are at both (LEAVE-76), and once changed it can't be removed (FILE-10). */
    get openWarning() {
        return this.openOnly ? '' : `Opening a backup just to look? Change nothing in it, then remove it from its Setup. Until then, forwarded time-off emails won't know which ${word('location', this.words)} they're for.`;
    }

    get openAbout() {
        if (this.openOnly) return 'Everything in the file comes into this Kvell.';
        return `It opens as a new ${word('location', this.words)}. Nothing already here changes.`;
    }

    choose() {
        if (!this.busyNow) this.template.querySelector('input[type="file"]').click();
    }

    async read(event) {
        const [file] = event.target.files ?? [];
        event.target.value = '';
        if (!file) return;
        this.readError = '';
        this.seen = this._work; // what an earlier file came to goes
        try {
            if (file.size > LARGEST) throw new FileError('That file is too big to be a Kvell file.');
            this.chosen = readFile(await textOf(file));
            this.name = this.chosen.location;
            this.nameError = '';
            this.focusAfter = 'input.kv-input';
        } catch (e) {
            this.chosen = null;
            this.readError = e instanceof FileError ? e.message : "That file couldn't be read. Please try again.";
        }
    }

    cancel() {
        this.chosen = null;
        this.nameError = '';
        this.seen = this._work;
        this.focusAfter = '[data-action="choose-file"]';
    }

    typeName(event) {
        this.name = event.target.value;
        this.nameError = '';
    }

    get chosenName() {
        return this.chosen.location;
    }

    get chosenDate() {
        return dayWords(this.chosen.savedAt);
    }

    get chosenCounts() {
        return this.said(this.chosen.counts, this.chosen.records.words).join(' · ');
    }

    /** "30 rooms", "95 teachers", …: each list that holds any. */
    said(counts, words) {
        return SAID.filter(([list]) => counts[list]).map(([list, key, name]) => (key ? count(counts[list], key, words) : `${counts[list]} ${name}${counts[list] === 1 ? '' : 's'}`));
    }

    get nameLabel() {
        return this.openOnly ? "The center's name" : `Name for the new ${word('location', this.words)}`;
    }

    get nameInvalid() {
        return this.nameError ? 'true' : null;
    }

    get nameDescribed() {
        return this.nameError ? 'file-name-error' : null;
    }

    // ---------- opening ----------

    get isOpening() {
        return this._work?.doing === 'open';
    }

    get canCancel() {
        return !this.isOpening;
    }

    /** What the last opening came to, unless another file has been chosen since. */
    get opened() {
        return this._work?.did === 'open' && this._work !== this.seen ? this._work : null;
    }

    get openLabel() {
        return this.opened?.error ? 'Try again' : 'Open it';
    }

    get openStatus() {
        const { doing, done, total } = this._work ?? {};
        if (doing !== 'open') return '';
        return total && done === total ? 'Checking that everything arrived…' : total ? `Opening the file… ${done + 1} of ${total}. Please keep this page open.` : 'Opening the file…';
    }

    get openError() {
        return this.readError || this.opened?.error || '';
    }

    open() {
        if (this.busyNow) return;
        const name = this.name.trim();
        this.nameError = name ? '' : 'Type a name.';
        if (this.nameError) {
            this.template.querySelector('input.kv-input')?.focus();
            return;
        }
        this.dispatchEvent(new CustomEvent('kvellfile', { detail: { do: 'open', file: this.chosen, name } }));
    }

    get showChosen() {
        return Boolean(this.chosen) && !this.report;
    }

    get report() {
        return this.opened?.report ?? null;
    }

    get unreadNote() {
        return this.report.unread ? 'New time-off requests now show today as the day they came. Check any that say "today" or "tomorrow".' : '';
    }

    get hasProblems() {
        return this.report.problems.length > 0;
    }

    get reportTitle() {
        return this.hasProblems ? "Some of it didn't arrive as it was" : 'Everything arrived';
    }

    get reportLines() {
        return this.said(this.report.counts, this.words).map((text, i) => ({ key: `r${i}`, text }));
    }

    get problemLines() {
        const { problems } = this.report;
        const shown = problems.slice(0, 20).map((text, i) => ({ key: `p${i}`, text }));
        return problems.length > 20 ? [...shown, { key: 'more', text: `And ${problems.length - 20} more.` }] : shown;
    }

    get goLabel() {
        return `Go to ${this._work.name}`;
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        target?.focus();
    }

    go() {
        this.dispatchEvent(new CustomEvent('kvellfile', { detail: { do: 'go', location: this._work.location } }));
    }
}

/** 32 letters and digits, different for every file. */
function newId() {
    return Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')).join('');
}

function localDay(iso) {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayWords(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? 'on a day it doesn\'t say' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Where the browser downloads the text from: its own memory, or, where the page may not use that, the address itself (shorter files only). */
function address(text) {
    try {
        return URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
    } catch {
        return `data:application/octet-stream;base64,${base64(text)}`;
    }
}

/** Text as base64, whatever characters it holds. */
function base64(text) {
    const bytes = new TextEncoder().encode(text);
    let out = '';
    for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(out);
}

function textOf(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
    });
}
