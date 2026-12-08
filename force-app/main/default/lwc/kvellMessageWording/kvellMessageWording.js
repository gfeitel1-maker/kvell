import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import { longDate } from 'c/kvellDateTime';
import {
    FIELDS, KIND_FIELDS, KVELL_WORDING, WORDING_KINDS, wordingFor, ownMessages, ownFields, checkWording, fill, fillLine, standardValues, MAX_OWN_FIELDS
} from 'c/kvellMessages';
import { readyMade } from 'c/kvellChangeWords';
import { SAVING, start, resume, keptOf, typed, finish, answer, answerAway, merge, follow, cancel as cancelEditing, isWaiting, notSaved, heldReason, handOff, takeOrphans } from 'c/kvellAutosave';
import { keep, kept, letGo, sameValues } from 'c/kvellDraft';
import { NO_SAVES, idsOf, madeBy, forget, waiting, waitingFor, send, settle } from 'c/kvellSaveTracker';
import { summaryWords, hasErrors } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked, escapeKeeps } from 'c/kvellAskFirst';

/** How each kind of Kvell's drafts is named in the list: what the message is about (MSG-44). */
const KIND_TITLES = {
    change: 'A change to a day',
    update: 'Another change, after one was sent',
    back: 'A day back to how it was'
};
/** The name a kind's wording is kept under in Salesforce (its Name), never shown as the center's. */
const KIND_NAMES = { change: 'A change', update: 'Another change', back: 'Back to how it was' };

/**
 * The center's message wording, with fill-in fields (D116; docs/protocol/messages.md MSG-44 to
 * MSG-47), in Setup's Messages section, under how messages go:
 *
 * - How Kvell's messages start: each kind of message Kvell drafts about a change (a change, another
 *   change after one was sent, a day back to how it was), Kvell's wording until the center changes
 *   it, tagged Changed once it has, with "Back to Kvell's wording" (asked first, MSG-45). It is a
 *   setting, always there, so changing it saves itself when a box is left, as the center's words do.
 * - Ready-made messages: the center's own, by name, each with a subject, a text and fill-in fields of
 *   its own (one per line), written to any teachers from To send (MSG-48). A new one is made only by
 *   its press (Add message); once made, it saves itself as the admin works; Remove asks first.
 *
 * One editor is open at a time, under the lists. Its fill-in fields are chips that put the field where
 * the cursor was in the subject or the text ({First name}), and a preview shows the text filled for
 * an example teacher as it is typed. Every change goes through the frame with a token of its own
 * (kvellAutosave, kvellSaveTracker), so it is one change through Kvell's door, in the history, and
 * Undo takes it back. Nothing asks before leaving (D108): a draft that can't be saved yet is kept
 * while the admin is away, marked "Not saved yet".
 *
 * Inputs: `data` (the rules input with `messageTemplates`), `today`, `saved` { token, ok, error }.
 * Events: `save` { change } with { type: 'saveRecord', kind: 'messageTemplate', record, token } or
 * { type: 'removeRecord', kind: 'messageTemplate', id, token }.
 */
export default class KvellMessageWording extends LightningElement {
    @api today;
    records;
    _saved;
    chosen = null; // { kind: 'change' | 'update' | 'back' | 'own', id } (id null: Kvell's wording, or a new message)
    editing = null; // the open editor (kvellAutosave)
    away = NO_SAVES; // saves of editors closed while they waited
    removals = NO_SAVES; // removals (and Back to Kvell's wording) sent and not yet answered
    asking = NOT_ASKING; // the removal asking first (kvellAskFirst)
    status = '';
    focusNext = null;
    opener = null;
    caret = null; // where the cursor last was in the subject or the text: { field, start, end }

    @api
    get data() {
        return this.records;
    }
    set data(value) {
        this.records = value;
        this.refresh();
    }

    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (this.answerRemoval(value)) return;
        const gone = answerAway(this.away, value);
        if (gone.settled) {
            this.away = gone.saves;
            this.status = gone.status;
            if (gone.kept) keep(gone.settled.key, gone.kept);
            if (gone.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: gone.change } }));
            return;
        }
        if (!this.editing) return;
        const { st, settled } = answer(this.editing, value, this.storedDraft());
        if (!settled) return;
        this.editing = st;
        this.status = st.status;
        if (settled.isNew && settled.ok) {
            // The one made: found by its kind (Kvell's wording) or its name (a ready-made message), so a
            // change typed meanwhile goes to it and never makes a second one.
            const made = madeBy(this.templates, settled.known, (t) => t.kind === settled.kind && (settled.kind !== 'own' || String(t.name ?? '').trim() === settled.name));
            if (made) {
                letGo(keyOf(this.chosen));
                const stored = draftOf(made);
                const typedSince = !sameValues(this.draft, settled.draft);
                this.chosen = { kind: settled.kind, id: made.id };
                this.editing = { ...this.editing, ed: { draft: typedSince ? this.draft : stored, baseline: stored } };
                this.opener = rowOf(this.chosen);
                if (settled.kind === 'own') this.focusNext = '[data-editor-title]';
            }
        }
        if (settled.again) this.autosave();
    }

    /** The open wording as the records now hold it: fields not typed follow (an Undo too); one gone closes or goes back to Kvell's. */
    refresh() {
        if (!this.chosen || !this.editing) return;
        const record = this.chosen.id ? this.find(this.chosen.id) : null;
        if (this.chosen.id && !record) {
            if (isWaiting(this.editing)) return;
            // Put back to Kvell's wording (here, by Undo, or by another admin): the editor shows Kvell's again.
            if (this.chosen.kind !== 'own') {
                this.chosen = { kind: this.chosen.kind, id: null };
                this.editing = start(kvellDraft(this.chosen.kind));
                return;
            }
            this.chosen = null;
            this.editing = null;
            return;
        }
        if (!record && this.chosen.kind !== 'own') {
            // Kvell's wording shown, and the center's made since (Undo of "Back", another admin): the editor follows it.
            const mine = wordingFor(this.records, this.chosen.kind);
            if (mine.own && !isWaiting(this.editing) && !notSaved(this.editing)) {
                this.chosen = { kind: this.chosen.kind, id: mine.id };
                this.editing = start(draftOf(this.find(mine.id)));
            }
            return;
        }
        if (!record) return;
        const before = this.editing;
        this.editing = follow(before, draftOf(record), this.editorTitle);
        if (this.editing !== before) this.status = this.editing.status;
    }

    /** The open wording as the records hold it now, in the editor's shape (undefined for one not made yet). */
    storedDraft() {
        const record = this.chosen?.id ? this.find(this.chosen.id) : null;
        return record ? draftOf(record) : undefined;
    }

    /** The answer to a removal, or to Back to Kvell's wording. Returns whether it was one. */
    answerRemoval(value) {
        const { saves, settled } = settle(this.removals, value);
        if (!settled) return false;
        this.removals = saves;
        if (!settled.ok) {
            this.status = `${settled.what} wasn't done: ${settled.why}.`;
            return true;
        }
        letGo(keyOf({ kind: settled.kind, id: settled.id }));
        if (settled.kind === 'own') {
            if (this.chosen?.id === settled.id) {
                this.chosen = null;
                this.editing = null;
                this.focusNext = '[data-action="add-own"]';
            }
            this.status = `Removed ${settled.name}.`;
        } else {
            if (this.chosen?.kind === settled.kind) {
                this.chosen = { kind: settled.kind, id: null };
                this.editing = start(kvellDraft(settled.kind));
                this.focusNext = '[data-field="body"]';
            }
            this.status = `Kvell's wording is back for ${KIND_TITLES[settled.kind].toLowerCase()}.`;
        }
        return true;
    }

    connectedCallback() {
        this.away = merge(this.away, takeOrphans((key) => key.startsWith('wording:')));
    }

    disconnectedCallback() {
        if (notSaved(this.editing)) keep(keyOf(this.chosen), keptOf(this.editing));
        handOff(merge(this.away, this.editing?.saves));
        this.away = NO_SAVES;
    }

    renderedCallback() {
        // A textarea's text can't be bound in the template: the boxes show the draft (Cancel, Undo, a chip put in).
        for (const field of ['body', 'fields']) {
            const box = this.template.querySelector(`textarea[data-field="${field}"]`);
            const value = this.draft?.[field];
            if (box && typeof value === 'string' && box.value !== value) box.value = value;
        }
        if (!this.focusNext) return;
        const target = this.template.querySelector(this.focusNext);
        this.focusNext = null;
        target?.focus();
    }

    // ---------- what is shown ----------

    get words() {
        return this.records?.words;
    }

    get hasData() {
        return Boolean(this.records);
    }

    get templates() {
        return this.records?.messageTemplates ?? [];
    }

    find(id) {
        return this.templates.find((t) => t.id === id);
    }

    get wordingTitle() {
        return `How Kvell's ${word('messages', this.words)} start`;
    }

    get wordingNote() {
        return `When a change moves ${aTeacher(this.words)}, Kvell drafts a ${word('message', this.words)} from this wording and fills in the fields. You still check each one before it goes.`;
    }

    /** Each kind of Kvell's drafts: what it is about, how its text starts, and Changed once the center's own (MSG-44). */
    get kindRows() {
        return WORDING_KINDS.map((kind) => {
            const wording = wordingFor(this.records, kind);
            const chosen = this.chosen?.kind === kind;
            return {
                key: kind,
                title: KIND_TITLES[kind],
                line: firstLine(wording.body),
                changed: wording.own,
                pressed: String(chosen),
                className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`
            };
        });
    }

    get ownTitle() {
        const t = readyMade(this.words);
        return t.charAt(0).toUpperCase() + t.slice(1);
    }

    get ownNote() {
        return `${Word('messages', this.words)} the center sends now and then, with fields to fill in when you write one in To send.`;
    }

    get ownRows() {
        return ownMessages(this.records).map((t) => {
            const chosen = this.chosen?.kind === 'own' && this.chosen.id === t.id;
            const fields = t.fields ?? [];
            return {
                id: t.id,
                name: String(t.name ?? '').trim() || '(no name)',
                line: [String(t.subject ?? '').trim() || firstLine(t.body), fields.length ? `Fill in: ${fields.join(', ')}` : ''].filter(Boolean).join(' · '),
                pressed: String(chosen),
                className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`
            };
        });
    }

    get hasOwn() {
        return this.ownRows.length > 0;
    }

    get ownEmpty() {
        return `None yet. Add one for a ${word('message', this.words)} you send often, such as a staff meeting reminder.`;
    }

    get addOwnLabel() {
        return `Add a ${readyMade(this.words, false)}`;
    }

    // ---------- the editor ----------

    get hasEditor() {
        return Boolean(this.editing);
    }

    get draft() {
        return this.editing?.ed.draft ?? null;
    }

    get errors() {
        return this.editing?.errors ?? {};
    }

    get isOwn() {
        return this.chosen?.kind === 'own';
    }

    get isNew() {
        return this.isOwn && !this.chosen.id;
    }

    get hasSubject() {
        return this.chosen?.kind !== 'back';
    }

    get editorTitle() {
        if (!this.chosen) return '';
        if (!this.isOwn) return KIND_TITLES[this.chosen.kind];
        if (!this.chosen.id) return `New ${readyMade(this.words, false)}`;
        return String(this.find(this.chosen.id)?.name ?? '').trim() || '(no name)';
    }

    get editorKind() {
        if (!this.chosen) return '';
        if (this.isOwn) return this.chosen.id ? Word('message', this.words) : '';
        return this.isChanged ? "The center's wording" : "Kvell's wording";
    }

    get closeLabel() {
        return `Close ${this.editorTitle}`;
    }

    /** The center has its own wording for the open kind: it can go back to Kvell's (MSG-45). */
    get isChanged() {
        return !this.isOwn && Boolean(this.chosen?.id);
    }

    get canGoBack() {
        return this.isChanged && !waiting(this.removals, { id: this.chosen.id });
    }

    get canRemove() {
        return this.isOwn && Boolean(this.chosen.id) && !waiting(this.removals, { id: this.chosen.id });
    }

    get isAsking() {
        return isAsked(this.asking, this.chosen?.id);
    }

    get askWords() {
        return this.asking?.question ?? '';
    }

    get askYes() {
        return this.isOwn ? 'Remove' : "Put Kvell's wording back";
    }

    get askKeep() {
        return this.isOwn ? 'Keep' : 'Keep ours';
    }

    get isHeld() {
        return Boolean(heldReason(this.editing));
    }

    get isRefused() {
        return heldReason(this.editing) === 'refused';
    }

    get errorSummary() {
        return summaryWords(this.errors);
    }

    get hasErrorSummary() {
        return hasErrors(this.errors) && Object.keys(this.errors).length > 1;
    }

    /** Each field's ids and error, tied together for screen readers. */
    field(key) {
        const error = this.errors[key] ?? '';
        return { error, invalid: error ? 'true' : 'false', describedBy: error ? `wording-${key}-error` : null, errorId: `wording-${key}-error` };
    }

    get nameField() {
        return this.field('name');
    }

    get subjectField() {
        return this.field('subject');
    }

    get bodyField() {
        const f = this.field('body');
        return { ...f, describedBy: ['wording-chips', f.describedBy].filter(Boolean).join(' ') };
    }

    get fieldsField() {
        const f = this.field('fields');
        return { ...f, describedBy: ['wording-fields-hint', f.describedBy].filter(Boolean).join(' ') };
    }

    get fieldsHint() {
        return `One per line, up to ${MAX_OWN_FIELDS}, such as Meeting time. Each becomes a box to fill when you write the ${word('message', this.words)}.`;
    }

    /** The fill-in fields as chips: Kvell's for the kind, then a ready-made message's own (MSG-44, MSG-46). */
    get chips() {
        const kind = this.chosen?.kind;
        if (!kind) return [];
        const own = kind === 'own' ? ownFields(this.draft?.fields) : [];
        return [...KIND_FIELDS[kind], ...own].map((label) => ({ key: label, label, token: `{${label}}`, aria: `Put in the fill-in field ${label}` }));
    }

    get chipsLabel() {
        return 'Fill-in fields: choose one to put it where the cursor is.';
    }

    /** The text filled for an example teacher, as typed (MSG-44): the first active teacher, today. */
    get preview() {
        const d = this.draft;
        if (!d) return { subject: '', body: '' };
        const data = this.records ?? {};
        const teacher = (data.teachers ?? []).filter((t) => t.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name)))[0] ?? { name: 'Ana Example' };
        const date = this.today || '2026-12-07';
        const rooms = (data.rooms ?? []).filter((r) => r.active !== false).map((r) => String(r.name ?? '').trim()).filter(Boolean);
        const [a = 'Toddlers 1', b = 'Pre-K 2'] = rooms;
        const values = {
            ...standardValues(data, teacher, date),
            [FIELDS.changes]: `What changed:\n- 9:00 AM to 12:00 PM: now covering ${a}, instead of in ${b}`,
            [FIELDS.where]: `Where you are that day:\n- 7:30 AM to 9:00 AM: in ${b}\n- 9:00 AM to 12:00 PM: covering ${a}\n- 12:00 PM to 4:00 PM: in ${b}`
        };
        return { subject: this.hasSubject ? fillLine(d.subject, values) : '', body: fill(d.body, values), who: `For ${String(teacher.name).trim()}, ${longDate(date)}` };
    }

    get previewLabel() {
        return `Preview: ${this.preview.who}`;
    }

    // ---------- choosing ----------

    chooseKind(event) {
        const kind = event.currentTarget.dataset.kind;
        const mine = wordingFor(this.records, kind);
        this.open({ kind, id: mine.own ? mine.id : null }, mine.own ? draftOf(this.find(mine.id)) : kvellDraft(kind), `[data-kind="${kind}"]`);
    }

    chooseOwn(event) {
        const id = event.currentTarget.dataset.id;
        this.open({ kind: 'own', id }, draftOf(this.find(id)), rowOf({ kind: 'own', id }));
    }

    addOwn() {
        this.open({ kind: 'own', id: null }, { name: '', subject: '', body: '', fields: '' }, '[data-action="add-own"]');
    }

    /** Open an editor: the one open before is finished and kept if it can't be saved; a kept draft comes back (SHOW-134). */
    open(chosen, draft, opener) {
        this.putAway();
        this.asking = NOT_ASKING;
        this.chosen = chosen;
        this.opener = opener;
        this.status = '';
        this.caret = null;
        this.focusNext = '[data-editor-title]';
        const key = keyOf(chosen);
        const keptEd = kept(key);
        const mine = forget(this.away, (about) => about.key !== key);
        if (waiting(mine)) {
            // Its save still waiting from before: taken back here, so nothing is sent twice.
            this.away = forget(this.away, { key });
            letGo(key);
            const last = waitingFor(mine).at(-1);
            this.editing = { ...start(draft), ed: { draft: keptEd?.draft ?? last.draft, baseline: last.draft }, saves: mine, again: true, status: SAVING };
            this.status = SAVING;
            return;
        }
        this.editing = keptEd ? resume(keptEd) : start(draft);
        if (keptEd) {
            this.autosave({ leaving: true });
            if (heldReason(this.editing) === 'refused') this.status = `${this.editorTitle} wasn't saved. What you typed is still here.`;
            else if (notSaved(this.editing) && hasErrors(this.errors)) this.status = 'Not saved yet: fix what is marked, and it saves.';
        }
    }

    /** The open editor goes: what can be saved is sent, a draft that can't be is kept. */
    putAway() {
        if (!this.editing) return '';
        this.autosave({ leaving: true });
        const key = keyOf(this.chosen);
        if (notSaved(this.editing)) keep(key, keptOf(this.editing));
        else letGo(key);
        if (isWaiting(this.editing)) {
            this.away = merge(this.away, this.editing.saves);
            this.editing = { ...this.editing, saves: NO_SAVES };
            return '';
        }
        if (!notSaved(this.editing)) return '';
        return this.isNew ? `The new ${readyMade(this.words, false)} isn't added yet; choose ${this.addOwnLabel} to finish it.` : `Your changes to ${this.editorTitle} aren't saved yet; choose it again to finish.`;
    }

    closeEditor() {
        const note = this.putAway();
        const opener = this.opener;
        this.chosen = null;
        this.editing = null;
        this.asking = NOT_ASKING;
        this.status = note;
        this.focusNext = opener;
    }

    editorKey(event) {
        if (event.key === 'Escape' && !this.asking) {
            event.stopPropagation();
            this.closeEditor();
        }
    }

    // ---------- typing and saving ----------

    edit(event) {
        this.editing = typed(this.editing, event.target.dataset.field, event.target.value);
    }

    finishField(event) {
        this.edit(event);
        this.autosave();
    }

    /** Where the cursor was when the box was left, so a chip goes there. */
    noteCaret(event) {
        const box = event.target;
        this.caret = { field: box.dataset.field, start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length };
    }

    /** A chip pressed: its field goes where the cursor was in the subject or the text (the text's end otherwise), and saves (MSG-44). */
    putField(event) {
        const token = event.currentTarget.dataset.token;
        const field = this.caret?.field === 'subject' && this.hasSubject ? 'subject' : 'body';
        const now = String(this.draft[field] ?? '');
        const at = this.caret?.field === field ? Math.min(this.caret.start, now.length) : now.length;
        const end = this.caret?.field === field ? Math.min(this.caret.end, now.length) : now.length;
        const value = `${now.slice(0, at)}${token}${now.slice(end)}`;
        this.editing = typed(this.editing, field, value);
        this.caret = { field, start: at + token.length, end: at + token.length };
        this.autosave();
        // Focus back in the box, the cursor after the field put in.
        this.focusNext = null;
        Promise.resolve().then(() => {
            const box = this.template.querySelector(`[data-field="${field}"]`);
            if (!box) return;
            box.value = value;
            box.focus();
            box.setSelectionRange?.(at + token.length, at + token.length);
        });
    }

    /** Send the draft if it changed and can be saved: one change with its own token (kvellAutosave). */
    autosave({ byHand = false, leaving = false } = {}) {
        if (!this.editing || !this.chosen) return;
        const { kind, id } = this.chosen;
        const others = ownMessages(this.records).filter((t) => t.id !== id).map((t) => t.name);
        const { st, change } = finish(this.editing, {
            check: (d) => {
                const errors = checkWording(d, { kind, words: this.words, others });
                if (hasErrors(errors)) return { errors, record: null };
                return { errors, record: recordOf(kind, id, d) };
            },
            change: (record) => ({ type: 'saveRecord', kind: 'messageTemplate', record }),
            about: { kind, isNew: !id, known: idsOf(this.templates), key: keyOf(this.chosen) },
            name: kind === 'own' ? String(this.draft.name ?? '').trim() : KIND_TITLES[kind],
            prefix: 'wording',
            byHand,
            // Kvell's wording is a setting, always there: it saves itself from the first edit. A ready-made
            // message is made only by its press (Add message); its edits after that save themselves.
            explicit: kind === 'own' && !id,
            touchedOnly: !byHand && !leaving
        });
        this.editing = st;
        if (change || st.held === 'invalid') this.status = st.status;
        if (change) this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }

    /** Add message: the new ready-made message is made now, once, or what needs fixing is said. */
    addNew() {
        this.autosave({ byHand: true });
        if (hasErrors(this.errors)) this.focusNext = '[aria-invalid="true"]';
    }

    tryAgain() {
        this.autosave({ byHand: true });
    }

    cancel() {
        letGo(keyOf(this.chosen));
        if (this.isNew) {
            this.closeEditor();
            return;
        }
        this.editing = cancelEditing(this.editing);
        this.status = '';
    }

    get showAdd() {
        return this.isNew;
    }

    get addNewLabel() {
        return `Add ${word('message', this.words)}`;
    }

    // ---------- removing, and Back to Kvell's wording (asked first) ----------

    askBack() {
        this.autosave({ leaving: true });
        this.asking = ask(this.chosen.id, `Put Kvell's wording back for ${KIND_TITLES[this.chosen.kind].toLowerCase()}? The center's wording goes; Undo brings it back.`);
        this.focusNext = '[data-action="ask-yes"]';
    }

    askRemove() {
        this.autosave({ leaving: true });
        this.asking = ask(this.chosen.id, `Remove ${this.editorTitle}?`);
        this.focusNext = '[data-action="ask-yes"]';
    }

    keepIt() {
        this.asking = NOT_ASKING;
        this.focusNext = this.isOwn ? '[data-action="remove-own"]' : '[data-action="back-to-kvell"]';
    }

    askKey(event) {
        if (escapeKeeps(event)) this.keepIt();
    }

    /** The removal, with its own token; a kind's wording removed is Kvell's back (MSG-45). */
    confirmAsk() {
        const { kind, id } = this.chosen;
        this.asking = NOT_ASKING;
        const name = this.editorTitle;
        const what = kind === 'own' ? `Removing ${name}` : "Putting Kvell's wording back";
        const out = send(this.removals, { type: 'removeRecord', kind: 'messageTemplate', id }, { id, kind, name, what }, 'wording');
        this.removals = out.saves;
        this.status = kind === 'own' ? 'Removing…' : "Putting Kvell's wording back…";
        this.focusNext = '[data-editor-title]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }
}

/** Where a wording's draft is kept while the admin is away: "wording:change:new", "wording:own:t1". */
const keyOf = (chosen) => `wording:${chosen?.kind}:${chosen?.id ?? 'new'}`;

const rowOf = ({ kind, id }) => (kind === 'own' ? `[data-list="own"] button.kv-row[data-id="${id}"]` : `[data-kind="${kind}"]`);

const aTeacher = (words) => `a ${word('teacher', words)}`;

/** The first line of a text with something to say, beyond its greeting: "There's a change to your day on {Day}." */
function firstLine(text) {
    const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    // A greeting ("Hi {First name},", "Good morning {First name},") says nothing about which message it is.
    const greeting = /^(hi|hello|dear|good (morning|afternoon|evening))\b/i.test(lines[0] ?? '') || /,$/.test(lines[0] ?? '');
    const line = (lines.length > 1 && greeting ? lines[1] : lines[0]) ?? '';
    return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

function kvellDraft(kind) {
    const w = KVELL_WORDING[kind];
    return { name: KIND_NAMES[kind], subject: w.subject, body: w.body, fields: '' };
}

function draftOf(t) {
    if (!t) return { name: '', subject: '', body: '', fields: '' };
    return { name: t.name ?? '', subject: t.subject ?? '', body: t.body ?? '', fields: (t.fields ?? []).join('\n') };
}

/** The record a wording saves as (kvellRecords' messageTemplate): a kind's wording keeps Kvell's name for it. */
function recordOf(kind, id, d) {
    const record = { kind, body: d.body };
    if (id) record.id = id;
    if (kind === 'own') Object.assign(record, { name: String(d.name).trim(), subject: String(d.subject ?? '').trim(), fields: ownFields(d.fields) });
    else Object.assign(record, { name: KIND_NAMES[kind], subject: kind === 'back' ? '' : String(d.subject ?? '').trim() });
    return record;
}
