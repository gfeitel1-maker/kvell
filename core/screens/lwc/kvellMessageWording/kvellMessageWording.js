// @ts-check
/** @import { Records, Id, DateText, MessageTemplate } from 'kvell/types' */
/** @import { Saves, Answer, Settled } from 'c/kvellSaveTracker' */
/** @import { Session } from 'c/kvellEditorSession' */
/** @import { Editor, Answered } from 'c/kvellAutosave' */
/** @import { Asking } from 'c/kvellAskFirst' */
import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import { longDate, shortDate } from 'c/kvellDateTime';
import {
    FIELDS, KIND_FIELDS, KVELL_WORDING, WORDING_KINDS, wordingFor, ownMessages, ownFields, checkWording, fill, fillLine, standardValues
} from 'c/kvellMessages';
import { readyMade } from 'c/kvellChangeWords';
import { start, isWaiting, notSaved, heldReason, lineWords, SAVED } from 'c/kvellAutosave';
import { NO_SESSION, arrive, leave, open as openEditor, putAway, close, discard, rekey, type, save as saveEditor, hear, follow, cancel as cancelEditor, say } from 'c/kvellEditorSession';
import { letGo, sameValues } from 'c/kvellDraft';
import { NO_SAVES, idsOf, madeBy, waiting, send, settle, failedWords } from 'c/kvellSaveTracker';
import { summaryWords, hasErrors } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked, escapeKeeps } from 'c/kvellAskFirst';
import { activeOn } from 'c/kvellRules';

/**
 * How each kind of Kvell's drafts is named in the list: what the message is about (MSG-44). Looked up
 * only by a kind of Kvell's drafts (WORDING_KINDS, or the open one once it isn't own).
 * @type {Readonly<Record<string, string>>}
 */
const KIND_TITLES = {
    change: 'A change to a day',
    update: 'Another change, after one was sent',
    back: 'A day back to how it was',
    room: 'A cover in their room',
    approved: 'Time off approved',
    notApproved: 'Time off not approved'
};
/**
 * The name a kind's wording is kept under in Salesforce (its Name), never shown as the center's.
 * Looked up only by a kind of Kvell's drafts, as KIND_TITLES is.
 * @type {Readonly<Record<string, string>>}
 */
const KIND_NAMES = { change: 'A change', update: 'Another change', back: 'Back to how it was', room: 'A cover in their room', approved: 'Time off approved', notApproved: 'Time off not approved' };

/**
 * The center's message wording, with fill-in fields (D116; docs/protocol/messages.md MSG-44 to
 * MSG-47), in Setup's Messages section, under how messages go:
 *
 * - How Kvell's messages start: each kind of message Kvell drafts about a change (a change, another
 *   change after one was sent, a day back to how it was), Kvell's wording until the center changes
 *   it, tagged Changed once it has, with "Use Kvell's wording" (asked first, MSG-45). It is a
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
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {'change' | 'update' | 'back' | 'room' | 'approved' | 'notApproved' | 'own'} Kind a kind of Kvell's drafts (WORDING_KINDS), or a ready-made message (own)
 * @typedef {{ kind: Kind, id: Id | null }} Chosen the wording open: id null for Kvell's wording, or a new message
 * @typedef {{ name: string, subject: string, body: string, fields: string }} Draft
 *   a wording in the editor's shape (draftOf), its own fill-in fields one per line
 * @typedef {{ field: string, start: number, end: number }} Caret where the cursor last was in the subject or the text
 * @typedef {{ id: Id, kind: Kind, name: string }} Removal what a removal (or Use Kvell's wording) is sent with
 */
export default class KvellMessageWording extends LightningElement {
    /** @type {DateText | undefined} */
    @api today;
    /** Setup's own status (its message settings saving), said in this one status line with the wording's. */
    @api outerStatus = '';
    /** The name of the card the lists sit in (Setup's section title). */
    @api label = '';
    /** @type {Records | undefined} */
    records;
    /** @type {Answer | undefined} */
    _saved;
    /** @type {Chosen | null} */
    chosen = null; // { kind: 'change' | 'update' | 'back' | 'own', id } (id null: Kvell's wording, or a new message)
    /** @type {Session} */
    session = NO_SESSION; // the open editor, saves of editors closed while they waited, and the status line (kvellEditorSession)
    /** @type {Saves} */
    removals = NO_SAVES; // removals (and Use Kvell's wording) sent and not yet answered
    /** @type {Asking | null} */
    asking = NOT_ASKING; // the removal asking first (kvellAskFirst)
    /** @type {string | null} */
    focusNext = null;
    /** @type {string | null} */
    opener = null;
    /** @type {Caret | null} */
    caret = null; // where the cursor last was in the subject or the text: { field, start, end }

    get editing() {
        return this.session.editing;
    }

    get status() {
        return this.session.status;
    }

    /**
     * One status line in Messages: Setup's settings and the wording's saves, each said once; the answer to
     * a save is the frame's to say, once (SHOW-134, D200), Setup's words coming so already.
     */
    get statusShown() {
        return [...new Set([this.outerStatus, lineWords(this.status, this.answerSaid)].filter(Boolean))].join(' ');
    }

    /** What a refusal just answered put on the status line (SHOW-134), or null. */
    answerSaid = /** @type {string | null} */ (null);
    /** @param {string} value */
    set status(value) {
        this.session = say(this.session, value);
    }

    @api
    get data() {
        return this.records;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.records = value;
        this.refresh();
    }

    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value nothing until a save is answered */
    set saved(value) {
        this.hearSaved(value);
        // What a refusal just put on the line, which the frame says too (kvellAutosave's lineWords).
        this.answerSaid = value?.ok === false ? this.status : null;
    }

    /** @param {Answer | undefined} value */
    hearSaved(value) {
        this._saved = value;
        if (this.answerRemoval(value)) return;
        // An Undo makes "Saved." stale; a closed editor's save is said, the open one's settled (SHOW-134).
        const heard = hear(this.session, value, () => this.storedDraft());
        this.session = heard.session;
        // Every save in this session is an editor's, sent by autosave with its kind in its about; again
        // comes only with the open editor's answer (the cast).
        const { settled } = /** @type {{ settled: (Answered & { kind: Kind, again?: boolean }) | null }} */ (heard);
        if (!settled) return;
        if (heard.away) {
            if (heard.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: heard.change } }));
            return;
        }
        if (settled.isNew && settled.ok) {
            // The one made: found by its kind (Kvell's wording) or its name (a ready-made message), so a
            // change typed meanwhile goes to it and never makes a second one.
            const made = madeBy(this.templates, settled.known, (t) => t.kind === settled.kind && (settled.kind !== 'own' || String(t.name ?? '').trim() === settled.name));
            if (made) {
                const stored = draftOf(made);
                const typedSince = !sameValues(this.draft, settled.draft);
                this.chosen = { kind: settled.kind, id: made.id };
                // Answered by the open editor (one away returned above), so it is open, with its draft (the casts).
                this.session = rekey(this.session, keyOf(this.chosen), { .../** @type {Editor} */ (this.editing), ed: { draft: typedSince ? /** @type {Draft} */ (this.draft) : stored, baseline: stored } });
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
                this.session = rekey(this.session, keyOf(this.chosen), start(kvellDraft(this.chosen.kind)), { keepDraft: true });
                return;
            }
            this.chosen = null;
            this.session = discard(this.session);
            return;
        }
        if (!record && this.chosen.kind !== 'own') {
            // Kvell's wording shown, and the center's made since (Undo of "Back", another admin): the editor follows it.
            const mine = wordingFor(this.records, this.chosen.kind);
            if (mine.own && !isWaiting(this.editing) && !notSaved(this.editing)) {
                // The center's own wording always has its id (wordingFor), so it is found (the casts).
                this.chosen = { kind: this.chosen.kind, id: /** @type {Id} */ (mine.id) };
                this.session = rekey(this.session, keyOf(this.chosen), start(draftOf(this.find(/** @type {Id} */ (mine.id)))), { keepDraft: true });
            }
            return;
        }
        if (!record) return;
        this.session = follow(this.session, draftOf(record), this.editorTitle);
    }

    /**
     * The open wording as the records hold it now, in the editor's shape (undefined for one not made yet).
     * @returns {Draft | undefined}
     */
    storedDraft() {
        const record = this.chosen?.id ? this.find(this.chosen.id) : null;
        return record ? draftOf(record) : undefined;
    }

    /**
     * The answer to a removal, or to Use Kvell's wording. Returns whether it was one.
     * @param {Answer | undefined} value
     * @returns {boolean}
     */
    answerRemoval(value) {
        // Every removal is sent by confirmAsk with its id, kind and name (the cast).
        const { saves, settled } = /** @type {{ saves: Saves, settled: (Settled & Removal) | null }} */ (settle(this.removals, value));
        if (!settled) return false;
        this.removals = saves;
        if (!settled.ok) {
            this.status = failedWords(settled.kind === 'own' ? `${settled.name} wasn't removed` : "Kvell's wording wasn't put back", settled.why);
            return true;
        }
        letGo(keyOf({ kind: settled.kind, id: settled.id }));
        if (settled.kind === 'own') {
            if (this.chosen?.id === settled.id) {
                this.chosen = null;
                this.session = discard(this.session);
                this.focusNext = '[data-action="add-own"]';
            }
            this.status = SAVED; // removed: the frame's saved line says so (SHOW-134)
        } else {
            if (this.chosen?.kind === settled.kind) {
                this.chosen = { kind: settled.kind, id: null };
                this.session = rekey(this.session, keyOf(this.chosen), start(kvellDraft(settled.kind)), { keepDraft: true });
                this.focusNext = '[data-field="body"]';
            }
            this.status = SAVED; // put back: the frame's saved line says so (SHOW-134)
        }
        return true;
    }

    connectedCallback() {
        this.session = arrive(this.session, 'wording:');
    }

    disconnectedCallback() {
        this.session = leave(this.session);
    }

    renderedCallback() {
        // A textarea's text can't be bound in the template: the boxes show the draft (Cancel, Undo, a chip put in).
        // The two textareas' fields (the cast).
        for (const field of /** @type {('body' | 'fields')[]} */ (['body', 'fields'])) {
            // The template is this component's shadow root, and the selector names a textarea (the casts).
            const box = /** @type {HTMLTextAreaElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`textarea[data-field="${field}"]`));
            const value = this.draft?.[field];
            if (box && typeof value === 'string' && box.value !== value) box.value = value;
        }
        if (!this.focusNext) return;
        // The template is this component's shadow root, and focusNext names a title, a box, a row or a
        // button, each focusable (the casts).
        const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(this.focusNext));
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

    /**
     * @param {Id} id
     * @returns {MessageTemplate | undefined}
     */
    find(id) {
        return this.templates.find((t) => t.id === id);
    }

    /** D226: the side panel beside the card only while a wording is open (SHOW-761). */
    get rootClass() {
        return `wording${this.hasEditor ? ' kv-split' : ''}`;
    }

    /**
     * The values the preview fills a text with for an example teacher (the first active teacher, today;
     * every other name made up).
     * @returns {Record<string, string>}
     */
    get sampleValues() {
        const data = this.records ?? {};
        const teacher = (data.teachers ?? []).filter((t) => activeOn(t, this.today)).sort((a, b) => String(a.name).localeCompare(String(b.name)))[0] ?? { name: 'Ana Example' };
        const date = this.today || '2026-12-07';
        const rooms = (data.rooms ?? []).filter((r) => r.active !== false).map((r) => String(r.name ?? '').trim()).filter(Boolean);
        const [a = 'Toddlers 1', b = 'Pre-K 2'] = rooms;
        return {
            ...standardValues(data, teacher, date),
            [FIELDS.changes]: `What changed:\n- 9:00 AM to 12:00 PM: now covering ${a}, instead of in ${b}`,
            [FIELDS.where]: `Where you are that day:\n- 7:30 AM to 9:00 AM: in ${b}\n- 9:00 AM to 12:00 PM: covering ${a}\n- 12:00 PM to 4:00 PM: in ${b}`,
            // MSG-66: a request for the day, and the center's contact as the message says it.
            [FIELDS.dates]: shortDate(date),
            [FIELDS.contact]: String(data.center?.centerContact ?? '').trim() || 'the office',
            // MSG-502: a room message's people, made up (every name invented).
            [FIELDS.company]: `Sam Example will be in ${a} from 9:00 to 11:00 AM.`
        };
    }

    /** Who and when the preview is for. */
    get sampleFor() {
        const teacher = (this.records?.teachers ?? []).filter((t) => activeOn(t, this.today)).sort((a, b) => String(a.name).localeCompare(String(b.name)))[0] ?? { name: 'Ana Example' };
        return `For ${String(teacher.name).trim()}, ${longDate(this.today || '2026-12-07')}`;
    }

    get wordingTitle() {
        return `How Kvell's ${word('messages', this.words)} start`;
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
        return `${Word('messages', this.words)} you send often, ready to use.`;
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

    get addOwnClass() {
        return 'kv-button kv-focus'; // SHOW-742: Add stays the main button, whatever the list holds
    }

    get hasOwn() {
        return this.ownRows.length > 0;
    }

    get ownEmpty() {
        // Said as every empty list says it: "No … yet."
        return `No ${readyMade(this.words)} yet.`;
    }

    get addOwnLabel() {
        return `Add a ${readyMade(this.words, false)}`;
    }

    // ---------- the editor ----------

    get hasEditor() {
        return Boolean(this.editing);
    }

    /** @returns {Draft | null} */
    get draft() {
        // Every draft opened here is in the editor's shape (draftOf, kvellDraft, addOwn), and typing puts
        // a box's text in its field (the cast).
        return /** @type {Draft | null} */ (this.editing?.ed.draft ?? null);
    }

    get errors() {
        return this.editing?.errors ?? {};
    }

    get isOwn() {
        return this.chosen?.kind === 'own';
    }

    get isNew() {
        // isOwn is true only with one chosen (the cast).
        return this.isOwn && !(/** @type {Chosen} */ (this.chosen).id);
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
        return this.isChanged ? `The ${word('center', this.words)}'s wording` : "Kvell's wording";
    }

    get closeLabel() {
        return `Close ${this.editorTitle}`;
    }

    /** The center has its own wording for the open kind: it can go back to Kvell's (MSG-45). */
    get isChanged() {
        return !this.isOwn && Boolean(this.chosen?.id);
    }

    get canGoBack() {
        // isChanged is true only with one chosen (the cast).
        return this.isChanged && !waiting(this.removals, { id: /** @type {Chosen} */ (this.chosen).id });
    }

    get canRemove() {
        // isOwn is true only with one chosen (the casts).
        return this.isOwn && Boolean(/** @type {Chosen} */ (this.chosen).id) && !waiting(this.removals, { id: /** @type {Chosen} */ (this.chosen).id });
    }

    get isAsking() {
        // With nothing chosen, or a wording not made yet, there is no id: no question is asked about
        // one (each is asked by an id), so isAsked says false (the cast).
        return isAsked(this.asking, /** @type {Id} */ (this.chosen?.id));
    }

    get askWords() {
        return this.asking?.question ?? '';
    }

    get askYes() {
        return this.isOwn ? 'Remove' : "Put Kvell's wording back";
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

    /**
     * Each field's ids and error, tied together for screen readers.
     * @param {string} key
     */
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
        return 'One per line, such as Meeting time.';
    }

    /** The fill-in fields as chips: Kvell's for the kind, then a ready-made message's own (MSG-44, MSG-46). */
    get chips() {
        const kind = this.chosen?.kind;
        if (!kind) return [];
        const own = kind === 'own' ? ownFields(this.draft?.fields) : [];
        return [...KIND_FIELDS[kind], ...own].map((label) => ({ key: label, label, token: `{${label}}`, aria: `Put in the fill-in field ${label}` }));
    }

    get chipsLabel() {
        return 'Fill-in fields';
    }

    /** The text filled for an example teacher, as typed (MSG-44): the first active teacher, today. */
    get preview() {
        const d = this.draft;
        if (!d) return { subject: '', body: '' };
        const values = this.sampleValues;
        return { subject: this.hasSubject ? fillLine(d.subject, values) : '', body: fill(d.body, values), who: this.sampleFor };
    }

    get previewLabel() {
        return `Preview: ${this.preview.who}`;
    }

    // ---------- choosing ----------

    /** @param {{ currentTarget: { dataset: { kind: Kind } } }} event a kind's row (data-kind, one of WORDING_KINDS) */
    chooseKind(event) {
        const kind = event.currentTarget.dataset.kind;
        const mine = wordingFor(this.records, kind);
        // The center's own wording always has its id (wordingFor), so it is found (the casts).
        this.open({ kind, id: mine.own ? /** @type {Id} */ (mine.id) : null }, mine.own ? draftOf(this.find(/** @type {Id} */ (mine.id))) : kvellDraft(kind), `[data-kind="${kind}"]`);
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a ready-made message's row (data-id) */
    chooseOwn(event) {
        const id = event.currentTarget.dataset.id;
        this.open({ kind: 'own', id }, draftOf(this.find(id)), rowOf({ kind: 'own', id }));
    }

    addOwn() {
        this.open({ kind: 'own', id: null }, { name: '', subject: '', body: '', fields: '' }, '[data-action="add-own"]');
    }

    /**
     * Open an editor: the one open before is finished and kept if it can't be saved; a kept draft comes back (SHOW-134).
     * @param {Chosen} chosen
     * @param {Draft} draft
     * @param {string} opener
     */
    open(chosen, draft, opener) {
        this.putAway();
        this.asking = NOT_ASKING;
        this.chosen = chosen;
        this.opener = opener;
        this.caret = null;
        this.focusNext = '[data-editor-title]';
        // Its save still waiting from before is taken back here, so nothing is sent twice.
        const opened = openEditor(this.session, keyOf(chosen), draft);
        this.session = opened.session;
        if (opened.kept) {
            this.autosave({ leaving: true });
            if (heldReason(this.editing) === 'refused') this.status = `${this.editorTitle} wasn't saved.`;
            else if (notSaved(this.editing) && hasErrors(this.errors)) this.status = "Not saved yet. Please check what's marked.";
        }
    }

    /**
     * The open editor goes: what can be saved is sent, a draft that can't be is kept.
     * @returns {string}
     */
    putAway() {
        if (!this.editing) return '';
        this.autosave({ leaving: true });
        const out = putAway(this.session);
        this.session = out.session;
        if (!out.kept) return '';
        return this.isNew ? `The new ${readyMade(this.words, false)} isn't added yet.` : `Your changes to ${this.editorTitle} aren't saved yet.`;
    }

    closeEditor() {
        const note = this.putAway();
        const opener = this.opener;
        this.chosen = null;
        this.session = say(close(this.session), note);
        this.asking = NOT_ASKING;
        this.focusNext = opener;
    }

    /** @param {KeyboardEvent} event */
    editorKey(event) {
        if (event.key === 'Escape' && !this.asking) {
            event.stopPropagation();
            this.closeEditor();
        }
    }

    // ---------- typing and saving ----------

    /** @param {{ target: { dataset: { field: string }, value: string } }} event a box of the editor (data-field) */
    edit(event) {
        // The boxes are shown only with an editor open (hasEditor) (the cast).
        this.session = type(/** @type {Session & { editing: Editor }} */ (this.session), event.target.dataset.field, event.target.value);
    }

    /** @param {{ target: { dataset: { field: string }, value: string } }} event a box of the editor (data-field) */
    finishField(event) {
        this.edit(event);
        this.autosave();
    }

    /**
     * Where the cursor was when the box was left, so a chip goes there.
     * @param {{ target: { dataset: { field: string }, value: string, selectionStart: number | null, selectionEnd: number | null } }} event
     *   the subject or the text (data-field)
     */
    noteCaret(event) {
        const box = event.target;
        this.caret = { field: box.dataset.field, start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length };
    }

    /**
     * A chip pressed: its field goes where the cursor was in the subject or the text (the text's end otherwise), and saves (MSG-44).
     * @param {{ currentTarget: { dataset: { token: string } } }} event a chip (data-token)
     */
    putField(event) {
        const token = event.currentTarget.dataset.token;
        const field = this.caret?.field === 'subject' && this.hasSubject ? 'subject' : 'body';
        // The chips are shown only in the open editor, so there is a draft (the cast).
        const now = String(/** @type {Draft} */ (this.draft)[field] ?? '');
        const at = this.caret?.field === field ? Math.min(this.caret.start, now.length) : now.length;
        const end = this.caret?.field === field ? Math.min(this.caret.end, now.length) : now.length;
        const value = `${now.slice(0, at)}${token}${now.slice(end)}`;
        // The chips are shown only with an editor open (the cast).
        this.session = type(/** @type {Session & { editing: Editor }} */ (this.session), field, value);
        this.caret = { field, start: at + token.length, end: at + token.length };
        this.autosave();
        // Focus back in the box, the cursor after the field put in.
        this.focusNext = null;
        Promise.resolve().then(() => {
            // The template is this component's shadow root, and the selector names the subject or the
            // text, a box (the casts).
            const box = /** @type {HTMLInputElement | HTMLTextAreaElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`[data-field="${field}"]`));
            if (!box) return;
            box.value = value;
            box.focus();
            box.setSelectionRange?.(at + token.length, at + token.length);
        });
    }

    /**
     * Send the draft if it changed and can be saved: one change with its own token (kvellAutosave).
     * @param {{ byHand?: boolean, leaving?: boolean }} [options]
     */
    autosave({ byHand = false, leaving = false } = {}) {
        if (!this.editing || !this.chosen) return;
        const { kind, id } = this.chosen;
        // A message with no name gives none, which the check reads as blank, never the name given (the cast).
        const others = /** @type {string[]} */ (ownMessages(this.records).filter((t) => t.id !== id).map((t) => t.name));
        const { session, change } = saveEditor(this.session, {
            // The draft checked is the editor's, in its shape (Draft), with fields taken back from what is saved.
            check: /** @param {Draft} d */ (d) => {
                const errors = checkWording(d, { kind, words: this.words, others });
                if (hasErrors(errors)) return { errors, record: null };
                return { errors, record: recordOf(kind, id, d) };
            },
            change: (record) => ({ type: 'saveRecord', kind: 'messageTemplate', record }),
            about: { kind, isNew: !id, known: idsOf(this.templates), key: keyOf(this.chosen) },
            // An editor is open (checked at the top), so there is a draft (the cast).
            name: kind === 'own' ? String(/** @type {Draft} */ (this.draft).name ?? '').trim() : KIND_TITLES[kind],
            prefix: 'wording',
            byHand,
            // Kvell's wording is a setting, always there: it saves itself from the first edit. A ready-made
            // message is made only by its press (Add message); its edits after that save themselves.
            explicit: kind === 'own' && !id,
            touchedOnly: !byHand && !leaving
        });
        this.session = session;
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
        if (this.isNew) {
            letGo(keyOf(this.chosen));
            this.closeEditor();
            return;
        }
        // Cancel is shown only in the open editor (the cast).
        this.session = cancelEditor(/** @type {Session & { editing: Editor }} */ (this.session));
    }

    get showAdd() {
        return this.isNew;
    }

    get addNewLabel() {
        return `Add ${word('message', this.words)}`;
    }

    // ---------- removing, and Use Kvell's wording (asked first) ----------

    askBack() {
        this.autosave({ leaving: true });
        // Offered only for the center's own wording (canGoBack), which has its id (the cast).
        this.asking = ask(/** @type {Id} */ (/** @type {Chosen} */ (this.chosen).id), "Replace your wording with Kvell's?");
        this.focusNext = '[data-action="ask-yes"]';
    }

    askRemove() {
        this.autosave({ leaving: true });
        // Offered only for a ready-made message made (canRemove), which has its id (the cast).
        this.asking = ask(/** @type {Id} */ (/** @type {Chosen} */ (this.chosen).id), `Remove ${this.editorTitle}?`);
        this.focusNext = '[data-action="ask-yes"]';
    }

    keepIt() {
        this.asking = NOT_ASKING;
        this.focusNext = this.isOwn ? '[data-action="remove-own"]' : '[data-action="back-to-kvell"]';
    }

    /** @param {KeyboardEvent} event */
    askKey(event) {
        if (escapeKeeps(event)) this.keepIt();
    }

    /** The removal, with its own token; a kind's wording removed is Kvell's back (MSG-45). */
    confirmAsk() {
        // Asked only about a wording open and made (askBack, askRemove) (the cast).
        const { kind, id } = /** @type {Chosen} */ (this.chosen);
        this.asking = NOT_ASKING;
        const name = this.editorTitle;
        const out = send(this.removals, { type: 'removeRecord', kind: 'messageTemplate', id }, { id, kind, name }, 'wording');
        this.removals = out.saves;
        this.status = kind === 'own' ? 'Removing…' : "Putting Kvell's wording back…";
        this.focusNext = '[data-editor-title]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }
}

/**
 * Where a wording's draft is kept while the admin is away: "wording:change:new", "wording:own:t1".
 * @type {(chosen: Chosen | null) => string}
 */
const keyOf = (chosen) => `wording:${chosen?.kind}:${chosen?.id ?? 'new'}`;

/** @type {(chosen: Chosen) => string} */
const rowOf = ({ kind, id }) => (kind === 'own' ? `[data-list="own"] button.kv-row[data-id="${id}"]` : `[data-kind="${kind}"]`);

/**
 * The first line of a text with something to say, beyond its greeting: "There's a change to your day on {Day}."
 * @param {unknown} text
 * @returns {string}
 */
function firstLine(text) {
    const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    // A greeting ("Hi {First name},", "Good morning {First name},") says nothing about which message it is.
    const greeting = /^(hi|hello|dear|good (morning|afternoon|evening))\b/i.test(lines[0] ?? '') || /,$/.test(lines[0] ?? '');
    const line = (lines.length > 1 && greeting ? lines[1] : lines[0]) ?? '';
    return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

/**
 * @param {Kind} kind a kind of Kvell's drafts, never own (its callers check)
 * @returns {Draft}
 */
function kvellDraft(kind) {
    // Asked only for a kind of Kvell's drafts: change, update or back (the cast).
    const w = /** @type {Record<string, { subject: string, body: string }>} */ (KVELL_WORDING)[kind];
    return { name: KIND_NAMES[kind], subject: w.subject, body: w.body, fields: '' };
}

/**
 * @param {MessageTemplate | undefined} t
 * @returns {Draft}
 */
function draftOf(t) {
    if (!t) return { name: '', subject: '', body: '', fields: '' };
    return { name: t.name ?? '', subject: t.subject ?? '', body: t.body ?? '', fields: (t.fields ?? []).join('\n') };
}

/**
 * The record a wording saves as (kvellRecords' messageTemplate): a kind's wording keeps Kvell's name for it.
 * @param {Kind} kind
 * @param {Id | null} id
 * @param {Draft} d
 * @returns {Partial<MessageTemplate>}
 */
function recordOf(kind, id, d) {
    /** @type {Partial<MessageTemplate>} */
    const record = { kind, body: d.body };
    if (id) record.id = id;
    if (kind === 'own') Object.assign(record, { name: String(d.name).trim(), subject: String(d.subject ?? '').trim(), fields: ownFields(d.fields) });
    else Object.assign(record, { name: KIND_NAMES[kind], subject: kind === 'back' ? '' : String(d.subject ?? '').trim() });
    return record;
}
