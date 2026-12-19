// @ts-check
/** @import { Records, Id, DateText, Message, Teacher } from 'kvell/types' */
/** @import { Saves, Answer, Settled } from 'c/kvellSaveTracker' */
/** @import { Session } from 'c/kvellEditorSession' */
/** @import { Editor, Answered, Checked } from 'c/kvellAutosave' */
import { LightningElement, api } from 'lwc';
import { word, Word, aWord, count } from 'c/kvellWords';
import { emailProblem, TEXT_MAX } from 'c/kvellMessages';
import { longDate } from 'c/kvellDateTime';
import { start, isWaiting, notSaved, heldReason, tellFrame, NOT_SAVED_YET, SAVED } from 'c/kvellAutosave';
import { NO_SESSION, arrive, leave, open as openEditor, putAway as putTextAway, close as closeEditor, rekey, type, save as saveEditor, hear as hearSave, follow, cancel as cancelEditor, say } from 'c/kvellEditorSession';
import { letGo, keptKeys } from 'c/kvellDraft';
import { NO_SAVES, send as sendTracked, settle, waiting, outcomeUnknown } from 'c/kvellSaveTracker';
import { fieldAria } from 'c/kvellFieldErrors';
import { escapeKeeps } from 'c/kvellAskFirst';
import { moveChoice as moveAlong } from 'c/kvellChoiceKeys';

const NO_NAME = '(no name)';
/** MSG-50: the group of messages the admin wrote about no day. */
const NO_DAY = 'No date';
/** How Apex begins a refusal to send (KvellController.sendMessages), so it isn't said twice. */
const NOTHING_SENT = 'Nothing was sent';
/** A failed message's reason that already says it didn't go. */
/** @type {(why: string | null | undefined) => boolean} */
const startsItself = (why) => /^(Nothing was sent|This email couldn't be sent)/.test(why ?? '');

/**
 * To send (R18, R19, D27, D29, D30; docs/protocol/messages.md): the messages Kvell drafted for
 * teachers whose day a change moved, for the admin to review, change and send. Nothing goes until
 * the admin presses Send (D30). Two tabs: Waiting (drafts, by date) and Sent and failed (the last
 * 30 days, with why a message failed and Try again). Choosing a message opens it in the right-hand
 * panel, as every list does (the skill's one rule): its channel, its text to change, Kvell's newer
 * text when the day changed since the admin edited it, and Send (or, for Copy, Copy the text and
 * Mark as sent), in a footer that stays in view. "Email 2 messages" sends every draft that can go
 * by email, and asks first. One noun throughout: messages (U8).
 *
 * The text saves itself as the admin works (D108, SHOW-134): changed and left, it is saved as the
 * admin's own (kvellAutosave); an empty one is held, marked "Not saved yet", and kept while the admin
 * is away. Send and Mark as sent always send what is saved: a text still saving goes first, and the
 * message after it. Choosing the channel or a text, Don't send and sending are the admin's decisions,
 * each sent with its own token (kvellSaveTracker) and said once answered.
 *
 * Inputs: `data` (the rules input with `messages`), `today`, `saved` { token, ok, error }.
 * Events: `save` { change } with { type: 'sendMessages', ids, token } or { type: 'saveRecord',
 * kind: 'message', record, token }; `navigate` { screen, teacherId } (a teacher's details, to add an
 * email address). `messageId`: a message to open (Today's failed send, U3), on its own tab.
 *
 * `single` (D113, MSG-43): one message's id, for Today. The screen is then that message's card alone,
 * with no tabs, list or drawer, and everything in it as here (the same code: its text saving itself,
 * its channel, Send or Copy the text and Mark as sent, Don't send), with no "open next". When it closes
 * (Close, Escape, sent, not to be sent) it says so with `close` { status }, what happened in words.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {Records & { me?: Id | null }} ToSendData the records, with the signed-in admin's id (`me`, the frame's: none
 *   in the preview)
 * @typedef {{ what: 'send', ids: Id[], next: Id | null } | { what: 'save' | 'discard', id?: Id, channel?: string }} Action
 *   a decision sent: Send (with the next draft to open), a saved choice (a channel, a text, Keep mine), or Don't send
 * @typedef {{ id: Id, ids: Id[], said: string, next: Id | null }} SendAfter a Send waiting for its message's own text to save
 * @typedef {Answered & { id: Id, again?: boolean }} TextAnswer a text's save answered, sent by finishText with its message's id
 * @typedef {Editor & { ed: { draft: { body: string } } }} TextEditor the chosen message's text editor, its draft the text
 * @typedef {{ line: string, canEmail: boolean, problem: string }} Route how a message goes
 */
export default class KvellToSend extends LightningElement {
    /** @type {DateText | undefined} */
    @api today;
    /** @type {'drafts' | 'history'} */
    section = 'drafts';

    /**
     * The chosen message's text editor (kvellAutosave), or null with none chosen.
     * @returns {TextEditor | null}
     */
    get text() {
        // This screen's one editor is the text's, opened with { body } (openText) (the cast).
        return /** @type {TextEditor | null} */ (this.session.editing);
    }

    get status() {
        return this.session.status;
    }
    /** @param {string} value */
    set status(value) {
        this.session = say(this.session, value);
    }

    failedText = ''; // the last status that said a failure; the line is a failure while it still says it (SHOW-190)

    /** Say a failure: in the warning's look, never the status line's small grey words (SHOW-190). @param {string} text */
    fail(text) {
        this.status = text;
        this.failedText = text;
    }

    get statusFailed() {
        return Boolean(this.failedText) && this.status === this.failedText;
    }

    get statusClass() {
        return `${this.statusFailed ? 'kv-status kv-warning' : 'kv-label kv-status'} status`;
    }

    /** @type {Id | null} */
    chosenId = null;
    /** @type {Session} */
    session = NO_SESSION; // the chosen message's text editor, text saves of messages left while they waited, and the status line (kvellEditorSession)
    /** @type {SendAfter | null} */
    sendAfter = null; // a Send or Mark as sent waiting for this message's own text to save first: { id, ids, said, next }
    /** @type {string | null} */
    pendingChannel = null; // a channel picked in the radio group, saved once focus leaves the group
    /** @type {'all' | 'discard' | null} */
    asking = null; // 'all' (Send all?) or 'discard' (Don't send?)
    /** @type {Saves} */
    actions = NO_SAVES; // the decisions sent and waiting: { what: 'send' | 'save' | 'discard', ids?, next? }
    copied = '';
    /** @type {string | null} */
    focusAfter = null;
    kvellTextOpen = false; // Kvell's newer text shown in full, not only its first lines (U9)
    /** @type {ToSendData | undefined} */
    source;
    /** @type {Answer | undefined} */
    _saved;
    /** @type {Id | null} */
    wantedMessage = null; // a message asked for (messageId), opened once the records hold it

    /** U3: a message asked for by Today (one that failed to send) opens on its tab, chosen. */
    @api
    get messageId() {
        return this.wantedMessage;
    }
    /** @param {Id | null | undefined} value */
    set messageId(value) {
        this.wantedMessage = value || null;
        this.takeWantedMessage();
    }

    writing = false; // Write a message open in the panel (MSG-48)

    /** MSG-48: Write a message asked for (Today's Messages group): it opens in the panel, on Waiting. */
    @api
    get write() {
        return this.writing;
    }
    /** @param {unknown} value */
    set write(value) {
        if (value && !this.onlyId) this.openWrite();
    }

    /** @type {Id | null} */
    onlyId = null;
    onlyClosed = false; // Today's one message was closed here: it never opens again by itself

    /** D113: Today's one message, its card alone (see the class comment). */
    @api
    get single() {
        return this.onlyId;
    }
    /** @param {Id | null | undefined} value */
    set single(value) {
        if ((value || null) !== this.onlyId) this.onlyClosed = false;
        this.onlyId = value || null;
        this.takeOnly();
    }

    /** The one message opens once the records hold it, and only once. */
    takeOnly() {
        if (!this.onlyId || this.onlyClosed || this.chosenId === this.onlyId) return;
        if (this.messages.some((m) => m.id === this.onlyId)) this.openMessage(this.onlyId);
    }

    /** The list, the tabs and the drawer show only on To send itself, not on Today's one message. */
    get listShown() {
        return !this.onlyId;
    }

    get draftsShown() {
        return this.listShown && this.isDrafts;
    }

    get historyShown() {
        return this.listShown && this.isHistory;
    }

    get rootClass() {
        return this.onlyId ? 'tosend tosend_only' : 'tosend kv-enter';
    }

    get splitClass() {
        return this.onlyId ? 'single' : 'kv-split';
    }

    /** D151: the right column (the frame's heading card, Write a message, the message open; no summary, D155); on Today only the card. */
    get sideClass() {
        return this.onlyId ? 'single-side' : 'kv-side';
    }

    get splitRole() {
        return this.onlyId ? null : 'tabpanel';
    }

    get splitLabelledBy() {
        return this.onlyId ? null : this.tabLabelledBy;
    }

    /** On Today the panel is no landmark of its own: the card is the one region, inside Today's actions. */
    get panelRole() {
        return this.onlyId ? 'presentation' : null;
    }

    get panelLabel() {
        return this.onlyId ? null : 'The chosen message';
    }

    takeWantedMessage() {
        const m = this.messages.find((x) => x.id === this.wantedMessage);
        if (!m || m.status === 'discarded') return;
        this.wantedMessage = null;
        this.section = m.status === 'draft' ? 'drafts' : 'history';
        this.openMessage(m.id);
    }

    @api
    get data() {
        return this.source;
    }
    /** @param {ToSendData | undefined} value */
    set data(value) {
        this.source = value;
        this.takeWantedMessage();
        this.takeOnly();
        // A message no longer listed (sent from elsewhere, discarded) closes its panel.
        if (this.chosenId && !this.messages.some((m) => m.id === this.chosenId)) this.close('gone');
        // The text not typed in follows the records (Undo, Kvell's redraft, another admin); typed text stays.
        const m = this.chosen;
        // An Undo reaching the box clears "Saved."; a change made elsewhere too is said.
        if (m && this.text) this.session = follow(this.session, { body: m.body }, `The ${word('message', this.words)} to ${this.nameOf(m)}`);
    }

    /**
     * The answer to a change sent with a token, once it and its reload are done: what happened,
     * said in words, counted from the records now held (MSG-12, MSG-14).
     */
    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value nothing until a save is answered */
    set saved(value) {
        this._saved = value;
        const before = this.actions;
        this.hear(value);
        // D113: Today's card says each answer to a decision (Send, Mark as sent, Don't send, a
        // channel), so Today can say it even once the admin has put the card away (MSG-43).
        if (this.onlyId && this.actions !== before) {
            this.dispatchEvent(new CustomEvent('answer', { detail: { status: this.status, failed: this.statusFailed, waiting: waiting(this.actions) } }));
        }
    }

    /** @param {Answer | undefined} value */
    hear(value) {
        // The text of a message left while it was saving: "Saved.", the change made after it sent
        // now, or the refusal with what was typed kept to open again (SHOW-134).
        // An Undo makes "Saved." stale (SHOW-134).
        const heard = hearSave(this.session, value, () => (this.chosen ? { body: this.chosen.body } : undefined));
        this.session = heard.session;
        // A text save refused (or not known to have saved): its words are a failure (SHOW-190).
        if ((heard.away || heard.settled) && value && !value.ok && this.status) this.failedText = this.status;
        if (heard.away) {
            if (heard.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: heard.change } }));
            return;
        }
        if (heard.settled) {
            // The text's saves are sent by finishText with their message's id (the cast).
            this.textAnswered(/** @type {TextAnswer} */ (heard.settled));
            return;
        }
        // Every decision is sent by track with an Action (the cast).
        const done = /** @type {{ saves: Saves, settled: (Settled & Action) | null }} */ (settle(this.actions, value));
        if (!done.settled) return;
        this.actions = done.saves;
        const p = done.settled;
        // Settled only by an answer to its token, so there is one (the casts).
        if (!/** @type {Answer} */ (value).ok) {
            const why = (typeof /** @type {Answer} */ (value).error === 'string' ? /** @type {string} */ (/** @type {Answer} */ (value).error).trim() : '') || 'Salesforce said no.';
            // Whether it went can't be told (the call failed on its own): said in the host's words,
            // never as "Nothing was sent", and nothing is sent again by itself (MSG-42, SHOW-134).
            if (outcomeUnknown(why)) this.fail(why);
            else this.fail(p.what === 'send' && !why.startsWith(NOTHING_SENT) ? `Nothing was sent: ${why}` : p.what === 'send' ? why : `Not saved: ${why}`);
            return;
        }
        if (p.what === 'save') {
            this.status = SAVED;
            return;
        }
        if (p.what === 'discard') {
            this.status = `The ${word('message', this.words)} won't be sent.`;
            this.close('discarded');
            return;
        }
        // The others returned above: a Send carries its ids (the cast).
        const now = this.messages.filter((m) => /** @type {Id[]} */ (p.ids).includes(m.id));
        const sent = now.filter((m) => m.status === 'sent').length;
        const failed = now.filter((m) => m.status === 'failed').length;
        /** @type {string[]} */
        const parts = [];
        if (sent) parts.push(`${sent} sent.`);
        if (failed) parts.push(`${failed} didn't send; see Sent and failed for why.`);
        if (failed || !sent) this.fail(parts.join(' ') || 'Nothing was sent.');
        else this.status = parts.join(' ');
        // Send and open next (MSG-30): the next draft opens, so a run of messages goes in one pass.
        const next = p.next ? this.drafts.find((m) => m.id === p.next) : null;
        if (next && this.chosen?.status === 'sent') {
            const said = this.status;
            this.openMessage(next.id);
            this.status = said;
            return;
        }
        if (this.chosen?.status === 'sent') this.close('sent');
    }

    /**
     * Whose edit a newer change met (MSG-31): "you" for the signed-in admin's own, else the editor's
     * first name, so two admins (D93) can tell; "it was edited" when who edited isn't known. With no
     * signed-in admin at all (the preview, one admin only) every edit is the admin's own.
     * @param {Message} m
     * @returns {string}
     */
    editedBy(m) {
        const me = this.source?.me;
        if (!me || (m.editedBy && m.editedBy === me)) return 'you edited it';
        if (m.editedBy) return `${m.editedByName?.trim() || 'another admin'} edited it`;
        return 'it was edited';
    }

    get words() {
        return this.source?.words;
    }

    get hasData() {
        return Boolean(this.source);
    }

    get messages() {
        return this.source?.messages ?? [];
    }

    get drafts() {
        return this.messages.filter((m) => m.status === 'draft');
    }

    get history() {
        return this.messages
            .filter((m) => m.status === 'sent' || m.status === 'failed')
            .sort((a, b) => String(b.sentAt ?? '').localeCompare(String(a.sentAt ?? '')) || a.id.localeCompare(b.id));
    }

    /**
     * @param {Message} m
     * @returns {Teacher | undefined}
     */
    teacherOf(m) {
        return (this.source?.teachers ?? []).find((t) => t.id === m.teacherId);
    }

    /**
     * @param {Message} m
     * @returns {string}
     */
    nameOf(m) {
        return this.teacherOf(m)?.name?.trim() || NO_NAME;
    }

    /**
     * "1 message" or "5 messages", in the center's words.
     * @param {number} n
     * @returns {string}
     */
    count(n) {
        return count(n, 'message', this.words);
    }

    // ---------- tabs ----------

    /** "Waiting · 2": the count is part of the words shown, so it is read once, as shown (U8). */
    get draftsTab() {
        const n = this.drafts.length;
        return { ...this.tab('drafts'), label: n ? `Waiting · ${n}` : 'Waiting' };
    }

    get historyTab() {
        const n = this.history.filter((m) => m.status === 'failed').length;
        return { ...this.tab('history'), label: n ? `Sent and failed · ${n} failed` : 'Sent and failed' };
    }

    /**
     * The shared segmented control's tab (kv-tab, U5): the chosen one is marked by aria-selected.
     * @param {'drafts' | 'history'} key
     */
    tab(key) {
        const on = this.section === key;
        return { selected: String(on), tabIndex: on ? '0' : '-1', className: 'kv-tab' };
    }

    get tabLabelledBy() {
        return this.section === 'drafts' ? 'tab-drafts' : 'tab-history';
    }

    get isDrafts() {
        return this.section === 'drafts';
    }

    get isHistory() {
        return this.section === 'history';
    }

    /** @param {{ currentTarget: { dataset: { section: 'drafts' | 'history' } } }} event a tab (data-section) */
    showSection(event) {
        this.section = event.currentTarget.dataset.section;
        this.asking = null;
        this.writing = false;
        this.close();
    }

    /**
     * Arrow keys, Home and End move between the tabs, as on the leave screen.
     * @param {KeyboardEvent & { currentTarget: HTMLElement }} event
     */
    moveChoice(event) {
        moveAlong(event);
    }

    // ---------- the list ----------

    /**
     * What a message's line says about how it goes, and whether it can go by email.
     * @param {Message} m
     * @returns {Route}
     */
    route(m) {
        const teacher = this.teacherOf(m);
        const problem = emailProblem(m, teacher, this.source?.center, this.words);
        // No problem by email means the teacher has an email address (emailProblem) (the cast).
        if (m.channel === 'email' && !problem) return { line: `By email to ${/** @type {string} */ (/** @type {Teacher} */ (teacher).email).trim()}`, canEmail: true, problem };
        if (m.channel === 'email') return { line: 'Can\'t go by email', canEmail: false, problem };
        return { line: 'Copy it and send it yourself', canEmail: false, problem };
    }

    /** @param {Message} m */
    row(m) {
        const chosen = m.id === this.chosenId;
        // MSG-501: a room message is told apart from the one about the teacher's own day.
        const tag = m.changedSinceEdit ? `Changed since ${this.editedBy(m)}` : m.kind === 'update' ? 'Update' : m.kind === 'room' ? `Their ${word('room', this.words)}` : '';
        return {
            id: m.id,
            name: this.nameOf(m),
            line: this.route(m).line,
            tag,
            problemTag: m.changedSinceEdit,
            tagClass: m.changedSinceEdit ? 'kv-tag kv-tag_problem' : 'kv-tag',
            pressed: String(chosen),
            className: `kv-row kv-focus message${chosen ? ' kv-selected' : ''}`
        };
    }

    get groups() {
        /** @type {Map<string, Message[]>} */
        const byDate = new Map();
        // MSG-50: a message the admin wrote about no day comes after the dated ones, in a group of its own.
        /** @type {(m: Message) => string} */
        const dateKey = (m) => m.date || '~';
        /** @type {(m: Message) => number} */
        const dayless = (m) => (m.date ? 0 : 1);
        for (const m of [...this.drafts].sort((a, b) => dayless(a) - dayless(b) || dateKey(a).localeCompare(dateKey(b)) || this.nameOf(a).localeCompare(this.nameOf(b)))) {
            if (!byDate.has(dateKey(m))) byDate.set(dateKey(m), []);
            // Set just above when it wasn't there (the cast).
            /** @type {Message[]} */ (byDate.get(dateKey(m))).push(m);
        }
        // The count beside the date, a quiet label ("2"), said in words in the heading's name.
        return [...byDate.entries()].map(([date, list]) => {
            const title = date === '~' ? NO_DAY : longDate(date);
            return {
                key: date,
                title,
                count: String(list.length),
                name: `${title}, ${this.count(list.length)}`,
                rows: list.map((m) => this.row(m))
            };
        });
    }

    get hasDrafts() {
        return this.drafts.length > 0;
    }

    /** The list's name ("Waiting · 4"), as its head shows it (the section's label). */
    get listTitle() {
        const n = this.drafts.length;
        return n ? `Waiting · ${n}` : 'Waiting';
    }

    /** How many wait, beside "Waiting" in the shared count look (SHOW-189); none, no count. */
    get draftCount() {
        return this.drafts.length;
    }

    get emptyText() {
        return `No ${word('messages', this.words)} to send.`;
    }

    /** How many can't go by email, as one muted line under the card's head (U8); none when all can. */
    get introText() {
        return this.sendAllHint;
    }

    get introId() {
        // The line is under the Waiting list's head, drawn only while that list is.
        return this.introText && this.draftsShown ? 'send-all-hint' : null;
    }

    get historyRows() {
        return this.history.map((m) => {
            const chosen = m.id === this.chosenId;
            const failed = m.status === 'failed';
            const how = m.channel === 'copy' ? 'Copied' : 'By email';
            const when = m.sentAt ? sentWhen(m.sentAt, this.source?.center?.timeZone) : '';
            const who = m.sentBy ? ` by ${m.sentBy}` : '';
            return {
                id: m.id,
                name: this.nameOf(m),
                line: `${m.date ? `For ${longDate(m.date)} · ` : ''}${failed ? 'Tried' : how}${when ? ` ${when}` : ''}${who}`,
                result: failed ? m.result || 'It didn\'t send.' : '',
                failed,
                tag: failed ? 'Failed' : 'Sent',
                tagClass: failed ? 'kv-tag kv-tag_problem' : 'kv-tag',
                rowClass: `history-row${chosen ? ' kv-selected' : ''}`,
                retryLabel: `Try again: the ${word('message', this.words)} to ${this.nameOf(m)}`,
                pressed: String(chosen),
                className: 'kv-row kv-focus message'
            };
        });
    }

    get hasHistory() {
        return this.history.length > 0;
    }

    get historyEmpty() {
        return `No ${word('messages', this.words)} sent in the last 30 days.`;
    }

    // ---------- Send all ----------

    /** What "Email 2 messages" sends: drafts that can go by email, never one waiting for its text to be chosen (U2). */
    /** The drafts "Email N" sends: never one whose text the admin changed and isn't saved yet (MSG-42). */
    get ready() {
        const unsaved = new Set(keptKeys('tosend:'));
        const chosenHeld = this.text && notSaved(this.text) ? this.chosenId : null;
        return this.drafts.filter((m) => this.route(m).canEmail && !m.changedSinceEdit && !unsaved.has(this.textKey(m.id)) && m.id !== chosenHeld);
    }

    get chooseFirstText() {
        return 'Please choose which text to send.';
    }

    /**
     * U2: a message changed since it was edited waits for the admin to pick a text; said, and nothing goes.
     * @param {Message} m
     * @returns {boolean}
     */
    waitsForText(m) {
        if (!m.changedSinceEdit) return false;
        this.status = this.chooseFirstText;
        return true;
    }

    /** "Email 2 messages": what pressing it does, with how many (U8). */
    get sendAllLabel() {
        const n = this.ready.length;
        return n ? `Email ${this.count(n)}` : `Email ${word('messages', this.words)}`;
    }

    get sendAllDisabled() {
        return this.ready.length === 0 || this.busy;
    }

    get sendAllHint() {
        if (!this.drafts.length) return '';
        const choosing = this.drafts.filter((m) => m.changedSinceEdit && this.route(m).canEmail).length;
        const copy = this.drafts.filter((m) => !this.route(m).canEmail).length;
        /** @type {string[]} */
        const parts = [];
        if (!this.ready.length && !choosing) parts.push('None of these can go by email.');
        else if (copy) parts.push(`${copy} to copy yourself.`);
        if (choosing) parts.push(`${choosing} to review first.`);
        return parts.join(' ');
    }

    // MSG-15: Email N belongs to the Waiting tab only, as it did in its list head.
    get showSendAll() {
        return this.hasDrafts && this.draftsShown && !this.askingAll;
    }

    get askingAll() {
        return this.asking === 'all' && this.draftsShown;
    }

    get askAllText() {
        return `Send ${this.count(this.ready.length)}?`;
    }

    get confirmAllLabel() {
        return `Send ${this.count(this.ready.length)}`;
    }

    askAll() {
        this.asking = 'all';
        this.status = '';
        this.focusAfter = '[data-action="send-all-yes"]';
    }

    keepAll() {
        this.asking = null;
        this.focusAfter = '[data-action="send-all"]';
    }

    sendAll() {
        // The text being typed is finished first; while it saves, nothing goes (MSG-42).
        this.finishText();
        if (isWaiting(this.text)) {
            this.asking = null;
            this.status = 'Still saving. Please try again in a moment.';
            return;
        }
        const ids = this.ready.map((m) => m.id);
        this.asking = null;
        this.focusAfter = '[data-action="send-all"]';
        this.send(ids, `Sending ${this.count(ids.length)}…`);
    }

    /** @param {KeyboardEvent} event */
    confirmKey(event) {
        if (!escapeKeeps(event)) return;
        if (this.asking === 'all') this.keepAll();
        else this.keepMessage();
    }

    // ---------- the panel ----------

    get chosen() {
        return this.messages.find((m) => m.id === this.chosenId) ?? null;
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a message's row (data-id) */
    choose(event) {
        this.openMessage(event.currentTarget.dataset.id);
    }

    /** @param {Id} id */
    openMessage(id) {
        const note = this.leaveText();
        // Write a message goes from the panel; what was written is kept for when it is opened again.
        this.writing = false;
        this.chosenId = id;
        this.kvellTextOpen = false;
        this.openText();
        this.asking = null;
        this.copied = '';
        if (note) this.fail(note);
        else this.status = note;
        this.focusAfter = '[data-panel-title]';
    }

    /**
     * `reason` (Today's card, D113): 'closed' (Close or Escape), 'sent', 'discarded' (Don't send),
     * 'gone' (no longer in the records) or 'away' (Today put it away: `putAway`, no event).
     * @param {'closed' | 'sent' | 'discarded' | 'gone' | 'away'} [reason]
     */
    close(reason = 'closed') {
        const id = this.chosenId;
        const note = this.leaveText();
        if (note) this.fail(note);
        this.chosenId = null;
        this.session = closeEditor(this.session);
        this.sendAfter = null;
        this.copied = '';
        if (this.asking === 'discard') this.asking = null;
        if (id) this.focusAfter = `.kv-row[data-id="${id}"]`;
        // D113: Today's one message closed: Today puts it back and says what happened, keeping the
        // card (out of sight) while a decision sent from it still waits for its answer.
        if (this.onlyId && id) {
            this.onlyClosed = true;
            if (reason !== 'away') this.dispatchEvent(new CustomEvent('close', { detail: { status: this.status, failed: this.statusFailed, reason, waiting: waiting(this.actions) } }));
        }
    }

    /**
     * D113, MSG-43: Today puts its card away (another item chosen, the same one again, Escape on
     * Today): the text is saved or kept as on leaving To send; a Send waiting for that text never goes
     * and says so. Returns what Today says now ("Not sent: …", or "Sending…" while a decision waits)
     * and whether a decision still waits, so Today keeps the card until its answer comes.
     */
    @api
    putAway() {
        const before = this.status;
        const had = Boolean(this.chosenId);
        this.close('away');
        const decided = waiting(this.actions);
        const said = had && this.status !== before ? this.status : decided ? this.status : '';
        return { status: said, failed: Boolean(said) && said === this.failedText, waiting: decided };
    }

    closePanel() {
        this.close();
    }

    /** @param {KeyboardEvent} event */
    panelKey(event) {
        if (event.key === 'Escape' && this.chosenId && !this.asking) this.close();
    }

    // ---------- the text, saved as the admin works (SHOW-134) ----------

    /**
     * @param {Id} id
     * @returns {string}
     */
    textKey(id) {
        return `tosend:${id}`;
    }

    /** The chosen message's text as saved, or as the admin left it when it couldn't be saved (then tried again). */
    openText() {
        const m = this.chosen;
        if (!m) {
            this.session = { ...this.session, key: '', editing: null };
            return;
        }
        const key = this.textKey(m.id);
        // Its text still saving (left before the answer, or handed to the frame when the screen
        // went): the box takes that save back, so it is answered here and never sent twice (SHOW-134).
        const status = this.status;
        const opened = openEditor(this.session, key, { body: m.body });
        this.session = opened.waiting ? opened.session : say(opened.session, status);
        if (opened.waiting) return;
        letGo(key);
        // One kept refused comes back refused: only a new edit or Try again sends it (SHOW-134).
        if (opened.kept) this.finishText();
    }

    /**
     * Leaving a message: its text is saved when it can be, and kept when it can't yet (or while a
     * change finished after a save in flight waits); a save still waiting is answered here once it
     * comes. A Send waiting for that text never goes: it is said not sent (MSG-42).
     */
    leaveText() {
        this.commitChannel();
        if (!this.text || !this.chosenId) return '';
        this.finishText();
        const note = this.dropSendAfter();
        this.session = putTextAway(this.session).session;
        return note;
    }

    /** A Send waiting for its text: not sent, and said so, since the admin moved on. */
    dropSendAfter() {
        const after = this.sendAfter;
        if (!after) return '';
        this.sendAfter = null;
        const m = this.messages.find((x) => x.id === after.id);
        return `The ${word('message', this.words)} to ${m ? this.nameOf(m) : `the ${word('teacher', this.words)}`} wasn't sent because it was still saving. Please send it again.`;
    }

    /** The screen goes: a text not saved is kept for when the admin comes back (D108); a Send waiting for it never goes. */
    disconnectedCallback() {
        // A Send waiting for its text never goes once the screen has gone; the frame says so.
        tellFrame(this.dropSendAfter());
        // A text not saved is kept; text saves still waiting go to the frame, which answers them
        // (SHOW-134); a Send never goes with them.
        this.session = leave(this.session);
    }

    /** Text saves handed to the frame when this screen last went, still waiting: back here, so a message opened again takes its save back. */
    connectedCallback() {
        this.session = arrive(this.session, 'tosend:');
    }

    /**
     * The text finished (left): saved as the admin's own, so Kvell no longer rewrites it (MSG-5). `byHand`: Try again.
     * @param {boolean} [byHand]
     */
    finishText(byHand = false) {
        const m = this.chosen;
        if (!this.text || !m) return;
        // Who edited it, so a later change can name them (MSG-31); unknown outside Salesforce.
        const by = this.source?.me ? { editedBy: this.source.me } : {};
        const before = this.status;
        const out = saveEditor(this.session, {
            /**
             * @param {{ body?: unknown }} draft the text's draft (openText)
             * @returns {Checked}
             */
            check: (draft) => {
                const body = String(draft.body ?? '').trim();
                // MSG-42
                if (!body) return { errors: { body: `A ${word('message', this.words)} can't be empty.` }, record: null };
                // MSG-42, FILE-4: never longer than Salesforce keeps, so a moved location takes it whole.
                if (body.length > TEXT_MAX) return { errors: { body: 'Keep the text shorter.' }, record: null };
                return { errors: {}, record: { id: m.id, body, edited: true, changedSinceEdit: false, ...by } };
            },
            change: (record) => ({ type: 'saveRecord', kind: 'message', record }),
            about: { id: m.id, key: this.textKey(m.id) },
            prefix: 'message',
            name: `The ${word('message', this.words)} to ${this.nameOf(m)}`,
            byHand
        });
        // "Saving…" once sent; a text that can't be saved no longer says "Saved.", while what the
        // line says as a save waits stays.
        this.session = out.change || !isWaiting(out.session.editing) ? out.session : say(out.session, before);
        if (out.change) {
            this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
        }
    }

    /**
     * The text's save answered. A Send waits for its own message's text, tied by the message: it goes
     * only once that text is saved with nothing more to save; refused, it never goes (MSG-42).
     * @param {TextAnswer} settled
     */
    textAnswered(settled) {
        if (settled.again) this.finishText();
        const after = this.sendAfter;
        if (!after || after.id !== settled.id) return;
        if (!settled.ok) {
            this.sendAfter = null;
            this.fail(`${this.status} Nothing was sent.`);
            return;
        }
        // A change finished meanwhile is saving now: the Send waits for it too.
        if (isWaiting(this.text)) return;
        this.sendAfter = null;
        if (heldReason(this.text)) {
            this.fail(`${this.status} Nothing was sent: fix the text first.`);
            return;
        }
        this.send(after.ids, after.said, after.next);
    }

    /** On Today (D113) the one message is a card in Today's own column, never the side panel or drawer. */
    get panelClass() {
        if (this.onlyId) return 'side single-panel';
        return `side kv-panel${this.chosen || this.writeShown ? ' kv-panel-open' : ''}`;
    }

    // ---------- Write a message (MSG-48, MSG-49) ----------

    get writeShown() {
        return this.writing && this.draftsShown;
    }

    get writeLabel() {
        return `Write ${aWord('message', this.words)}`;
    }

    /** Write a message opens in the panel, where a chosen message would; the one open is put away first. */
    openWrite() {
        if (this.chosenId) this.close();
        this.section = 'drafts';
        this.asking = null;
        this.writing = true;
    }

    /**
     * Its save (the drafts, one per teacher) goes to the frame as every To send change does; the answer comes back through `saved`.
     * @param {CustomEvent<{ change: object }>} event Write a message's `save`
     */
    passWriteSave(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    /**
     * The drafts are made: the panel goes, the list shows them, and what happened is said.
     * @param {CustomEvent<{ status?: string } | null>} event Write a message's `done`
     */
    writeDone(event) {
        this.writing = false;
        this.status = event.detail?.status ?? '';
        this.focusAfter = '[data-action="write"]';
    }

    writeClosed() {
        this.writing = false;
        this.focusAfter = '[data-action="write"]';
    }

    /** Kvell's newer text shows its first lines until the admin asks for all of it (U9). */
    toggleKvellText() {
        this.kvellTextOpen = !this.kvellTextOpen;
    }

    get panel() {
        const m = this.chosen;
        if (!m) return null;
        const words = this.words;
        const teacher = this.teacherOf(m);
        const route = this.route(m);
        const center = this.source?.center ?? {};
        const emailSetUp = (center.channels ?? []).includes('email');
        const hasEmail = Boolean(teacher?.email?.trim());
        const open = m.status === 'draft' || m.status === 'failed';
        const text = this.text?.ed.draft.body ?? m.body;
        const name = this.nameOf(m);
        const held = heldReason(this.text);
        const aria = fieldAria(this.text?.errors, 'body');
        return {
            title: name,
            // MSG-50: one the admin wrote says so, with its day when it has one.
            kind: m.kind === 'written'
                ? `${Word('message', words)} you wrote${m.date ? `, for ${longDate(m.date)}` : ''}`
                // MSG-66: one about a time-off request, for its first day.
                : m.kind === 'timeOff'
                    ? `${Word('message', words)} about ${word('timeOff', words)} from ${longDate(m.date)}`
                    : `${Word('message', words)} for ${longDate(m.date)}${m.kind === 'update' ? ', an update' : m.kind === 'room' ? `, about a ${word('cover', words)} in their ${word('room', words)}` : ''}`,
            closeLabel: `Close the ${word('message', words)} to ${name}`,
            open,
            sent: m.status === 'sent',
            failed: m.status === 'failed',
            failedLine: startsItself(m.result) ? m.result : `It didn't send: ${m.result}`,
            text,
            subject: m.subject,
            // Not saved yet: a text that can't be saved (its error tied to the box), or a refused save, with Cancel and Try again.
            held: open && Boolean(held),
            heldText: NOT_SAVED_YET,
            refused: held === 'refused',
            textError: aria.error,
            textInvalid: aria.invalid,
            changedSinceEdit: open && m.changedSinceEdit,
            changedTag: `Changed since ${this.editedBy(m)}`,
            // U2: nothing goes until the admin picks a text, so the old one is never sent by one click.
            chooseFirst: open && m.changedSinceEdit ? 'true' : null,
            chooseHintId: open && m.changedSinceEdit ? 'choose-text-hint' : null,
            // MSG-30: with another draft after this one, Send (or Mark as sent) can open it next.
            // Today's one message (D113) has no next: the admin goes back to Today's list.
            hasNext: !this.onlyId && m.status === 'draft' && Boolean(this.nextAfter(m.id)),
            nextLabel: m.channel === 'email' ? 'Send and open next' : 'Mark as sent and open next',
            kvellText: m.kvellText,
            kvellTextOpen: String(this.kvellTextOpen),
            kvellTextClass: `kv-box text-block${this.kvellTextOpen ? '' : ' text-block_short'}`,
            kvellTextToggle: this.kvellTextOpen ? 'Show less' : 'Show Kvell\'s text',
            channels: [
                // hasEmail says the teacher has an email address (the cast).
                { key: 'email', label: hasEmail ? `Email to ${/** @type {string} */ (/** @type {Teacher} */ (teacher).email).trim()}` : 'Email', checked: (this.pendingChannel ?? m.channel) === 'email', disabled: !emailSetUp || !hasEmail },
                { key: 'copy', label: 'Copy it and send it yourself', checked: (this.pendingChannel ?? m.channel) !== 'email', disabled: false }
            ],
            channelHint: !emailSetUp ? "Email isn't set up yet." : !hasEmail ? `${name} has no email address.` : '',
            channelHintId: emailSetUp && hasEmail ? null : 'channel-hint',
            showAddEmail: emailSetUp && !hasEmail,
            addEmailLabel: `Add an email address for ${name}`,
            // Said once: the ways above already say why there's no email.
            problem: !emailSetUp || !hasEmail ? '' : route.problem,
            isEmail: m.channel === 'email',
            isCopy: m.channel !== 'email',
            sendLabel: m.status === 'failed' ? 'Try again' : 'Send',
            sendName: `${m.status === 'failed' ? 'Try again: the' : 'Send the'} ${word('message', words)} to ${name}`,
            // Send stays usable while only this message's own text or channel save waits: the box left
            // just before the click starts one, and the button must not grey out under the click (MSG-42).
            sendDisabled: !route.canEmail || this.sendBusy,
            sendBusy: this.sendBusy,
            busy: this.busy,
            askingDiscard: this.asking === 'discard',
            discardQuestion: `Don't send this ${word('message', words)}?`,
            textLabel: `What ${name} will read`,
            sentLine: m.status === 'sent' ? sentLine(m, center.timeZone) : ''
        };
    }

    /** A decision waits other than the chosen message's own channel save (its text save never blocks a Send: the Send waits for it). */
    get sendBusy() {
        return waiting(this.actions, (about) => !this.isOwnChannelSave(about));
    }

    /** @param {{ what?: unknown, channel?: unknown, id?: unknown } | null | undefined} about a decision waiting */
    isOwnChannelSave(about) {
        return about?.what === 'save' && Boolean(about.channel) && about.id === this.chosenId;
    }

    /** A save of this screen's waits: a decision, or the text. */
    get busy() {
        return waiting(this.actions) || isWaiting(this.text) || waiting(this.session.away);
    }

    /** @param {{ target: { value: string } }} event the text's box */
    editText(event) {
        // The box is shown only with a message chosen, and a message is chosen only through openMessage,
        // which opens its text's editor (Retry too, since follow-up 40) (the cast).
        this.session = say(type(/** @type {Session & { editing: Editor }} */ (this.session), 'body', event.target.value), '');
    }

    /** The text left: saved when it can be (SHOW-134). */
    textDone() {
        this.finishText();
    }

    /** Cancel: what can't be saved yet is dropped, and the text is as saved again; nothing is sent. */
    cancelText() {
        // Cancel is shown only with the text's editor open (the cast).
        this.session = cancelEditor(/** @type {Session & { editing: Editor }} */ (this.session));
        this.sendAfter = null;
        this.status = 'Changes discarded.';
    }

    tryTextAgain() {
        this.finishText(true);
    }

    /** MSG-5: the day changed since the admin edited; they choose Kvell's new text or keep theirs. */
    useKvellText() {
        // Offered only in the chosen message's panel (the cast).
        const m = /** @type {Message} */ (this.chosen);
        this.session = rekey(this.session, this.session.key, start({ body: m.body }), { keepDraft: true });
        this.save({ id: m.id, body: m.kvellText, edited: false, changedSinceEdit: false, editedBy: null }, 'Saving…');
    }

    keepMine() {
        // Offered only in the chosen message's panel (the cast).
        this.save({ id: /** @type {Message} */ (this.chosen).id, changedSinceEdit: false }, 'Saving…');
    }

    /** A channel picked: held while focus is in the group (arrow keys step through it), saved once it leaves. */
    /** @param {{ target: { value: string } }} event a channel's radio */
    chooseChannel(event) {
        this.pendingChannel = event.target.value;
    }

    /** Focus left the channel group: the channel picked is saved, if it changed. */
    /** @param {FocusEvent & { currentTarget: HTMLElement }} event focus leaving the channel group */
    channelLeft(event) {
        // Focus moving to another element of the page: a node (the cast).
        if (event.relatedTarget && event.currentTarget.contains(/** @type {Node} */ (event.relatedTarget))) return;
        this.commitChannel();
    }

    commitChannel() {
        const channel = this.pendingChannel;
        this.pendingChannel = null;
        const m = this.chosen;
        if (!channel || !m || channel === m.channel) return;
        this.save({ id: m.id, channel }, 'Saving…', 'save', { id: m.id, channel });
    }

    /**
     * The draft listed after this one (by date, then name, as the list shows them), or null.
     * @param {Id} id
     * @returns {Id | null}
     */
    nextAfter(id) {
        const order = this.groups.flatMap((g) => g.rows.map((r) => r.id));
        return order[order.indexOf(id) + 1] ?? null;
    }

    /** Send or try again one message by email: its text is saved first if it was changed. */
    sendOne() {
        this.sendChosen(false);
    }

    /** MSG-30: send this one, then open the next draft once it has gone. */
    sendAndNext() {
        // Offered only in the chosen message's panel (the cast).
        if (/** @type {Message} */ (this.chosen).channel === 'email') this.sendChosen(true);
        else this.markChosen(true);
    }

    /** @param {boolean} andNext */
    sendChosen(andNext) {
        // Send is offered only in the chosen message's panel (the cast).
        const m = /** @type {Message} */ (this.chosen);
        if (this.waitsForText(m)) return;
        this.sendSaved([m.id], `Sending the ${word('message', this.words)} to ${this.nameOf(m)}…`, andNext ? this.nextAfter(m.id) : null);
    }

    /**
     * Send (or Mark as sent) what is saved, never a text half-typed: the text is finished first; one
     * still saving goes first and the message after it, once saved; one that can't be saved holds it.
     * @param {Id[]} ids
     * @param {string} said
     * @param {Id | null} next
     */
    sendSaved(ids, said, next) {
        // The way to send it changed just before the click (the group left as Send was pressed): the
        // button pressed was for the old way, so nothing goes; it is said, never silent (MSG-42).
        if (waiting(this.actions, (about) => this.isOwnChannelSave(about))) {
            this.fail("Not sent yet. Please check whether it's email or copy, then send again.");
            return;
        }
        if (waiting(this.actions)) return;
        this.finishText();
        if (heldReason(this.text)) {
            this.fail('Please fix the text first, or cancel your changes.');
            return;
        }
        if (isWaiting(this.text)) {
            // Sent from the chosen message's panel (the cast).
            this.sendAfter = { id: /** @type {Id} */ (this.chosenId), ids, said, next };
            this.status = said;
            return;
        }
        this.send(ids, said, next);
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a failed message's Try again (data-id) */
    retry(event) {
        const id = event.currentTarget.dataset.id;
        // A row is drawn only for a message in the records (the cast).
        const m = /** @type {Message} */ (this.messages.find((x) => x.id === id));
        if ((!this.route(m).canEmail && m.channel === 'email') || m.changedSinceEdit) {
            // It would fail the same way: open it, where it can be copied instead, as choosing it does, so
            // its own text is in the box and the one open before is left as on choosing another (MSG-14).
            this.openMessage(id);
            // What leaving the one open said (a Send that never went, MSG-42) stays, before why this can't go.
            const note = this.status;
            // Not sent again, and why: a failure, in the warning's look (SHOW-190).
            this.fail([note, m.changedSinceEdit ? this.chooseFirstText : this.route(m).problem].filter(Boolean).join(' '));
            return;
        }
        this.send([id], `Sending the ${word('message', this.words)} to ${this.nameOf(m)} again…`);
    }

    /** MSG-9: copy the text to send it some other way; the admin then marks it sent. */
    async copyText() {
        // Copy is offered only in the chosen message's panel, and a message's text is always text
        // (kvellRecords reads none as '') (the casts).
        const text = /** @type {string} */ (this.text?.ed.draft.body ?? /** @type {Message} */ (this.chosen).body);
        try {
            await navigator.clipboard.writeText(text);
            this.copied = 'Copied.';
        } catch {
            this.copied = "Couldn't copy here. Select the text above and copy it.";
        }
    }

    markSent() {
        this.markChosen(false);
    }

    /** @param {boolean} andNext */
    markChosen(andNext) {
        // Mark as sent is offered only in the chosen message's panel (the cast).
        const m = /** @type {Message} */ (this.chosen);
        if (this.waitsForText(m)) return;
        this.sendSaved([m.id], 'Marking it as sent…', andNext ? this.nextAfter(m.id) : null);
    }

    askDiscard() {
        this.asking = 'discard';
        this.focusAfter = '[data-action="discard-yes"]';
    }

    keepMessage() {
        this.asking = null;
        this.focusAfter = '[data-action="discard"]';
    }

    /** "Don't send": kept in Salesforce as discarded, never deleted (ACCESS-9). */
    discard() {
        this.asking = null;
        // Don't send is offered only in the chosen message's panel (the cast).
        this.save({ id: /** @type {Message} */ (this.chosen).id, status: 'discarded' }, 'Saving…', 'discard');
    }

    /** @param {Event} event */
    addEmailLink(event) {
        event.preventDefault(); // a link to another screen, never to a page address
        this.addEmail();
    }

    addEmail() {
        // Offered only in the chosen message's panel (the cast).
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers', teacherId: /** @type {Message} */ (this.chosen).teacherId } }));
    }

    // ---------- sending changes ----------

    /**
     * @param {Id[]} ids
     * @param {string} said
     * @param {Id | null} [next]
     */
    send(ids, said, next = null) {
        if (waiting(this.actions)) return;
        this.track({ type: 'sendMessages', ids }, { what: 'send', ids, next }, said);
    }

    /**
     * @param {Partial<Message> & { id: Id }} record
     * @param {string} said
     * @param {'save' | 'discard'} [what]
     * @param {{ id?: Id, channel?: string }} [more]
     */
    save(record, said, what = 'save', more = {}) {
        if (waiting(this.actions)) return;
        this.track({ type: 'saveRecord', kind: 'message', record }, { what, ...more }, said);
    }

    /**
     * One decision sent with its own token, settled only by its own answer (SHOW-135).
     * @param {object} change
     * @param {Action} about
     * @param {string} said
     */
    track(change, about, said) {
        const out = sendTracked(this.actions, change, about, 'message');
        this.actions = out.saves;
        this.status = said;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    renderedCallback() {
        // A textarea's text can't be bound in the template: keep the box showing the draft (Cancel, Undo, a kept draft).
        // The template is this component's shadow root, and the selector names a textarea (the casts).
        const box = /** @type {HTMLTextAreaElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('textarea[data-field="body"]'));
        const body = this.text?.ed.draft.body;
        if (box && typeof body === 'string' && box.value !== body) box.value = body;
        if (!this.focusAfter) return;
        // The template is this component's shadow root, and focusAfter names a title, a row or a button,
        // each focusable (the casts).
        const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(this.focusAfter));
        this.focusAfter = null;
        target?.focus();
    }
}

/**
 * "Sent Dec 6, 4:05 PM by Robin Admin, by email."
 * @param {Message} m
 * @param {string | undefined} timeZone
 * @returns {string}
 */
function sentLine(m, timeZone) {
    const when = m.sentAt ? sentWhen(m.sentAt, timeZone) : '';
    return `Sent${when ? ` ${when}` : ''}${m.sentBy ? ` by ${m.sentBy}` : ''}${m.channel === 'copy' ? ', copied' : ', by email'}.`;
}

/**
 * When a message went, in the center's time zone: "Dec 6, 4:05 PM".
 * @param {string} iso
 * @param {string | undefined} timeZone
 * @returns {string}
 */
function sentWhen(iso, timeZone) {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at);
    } catch {
        return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at);
    }
}
