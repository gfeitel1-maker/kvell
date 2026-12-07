import { LightningElement, api } from 'lwc';
import { word, Word, aWord } from 'c/kvellWords';
import { emailProblem } from 'c/kvellMessages';
import { longDate } from 'c/kvellDateTime';

let tokens = 0; // each change's own token, so only the answer to it settles it
const NO_NAME = '(no name)';

/**
 * To send (R18, R19, D27, D29, D30; docs/protocol/messages.md): the messages Kvell drafted for
 * teachers whose day a change moved, for the admin to review, change and send. Nothing goes until
 * the admin presses Send (D30). Two tabs: To check (drafts, by date) and Sent and failed (the last
 * 30 days, with why a message failed and Retry). Choosing a message opens it in the right-hand
 * panel, as every list does (the skill's one rule): its channel, its text to change, Kvell's newer
 * text when the day changed since the admin edited it, and Send (or, for Copy, Copy the text and
 * Mark as sent), in a footer that stays in view. "Email 2 messages" sends every draft that can go
 * by email, and asks first. One noun throughout: messages (U8).
 *
 * Inputs: `data` (the rules input with `messages`), `today`, `saved` { token, ok, error }.
 * Events: `save` { change } with { type: 'sendMessages', ids, token } or { type: 'saveRecord',
 * kind: 'message', record, token }; `navigate` { screen, teacherId } (a teacher's details, to add an
 * email address). `messageId`: a message to open (Today's failed send, U3), on its own tab.
 */
export default class KvellToSend extends LightningElement {
    @api today;
    section = 'drafts';
    chosenId = null;
    draftText = null; // the text being changed in the panel, until saved
    asking = null; // 'all' (Send all?) or 'discard' (Don't send?)
    pending = null; // { token, ids?, what: 'send' | 'save' }
    status = '';
    copied = '';
    focusAfter = null;
    kvellTextOpen = false; // Kvell's newer text shown in full, not only its first lines (U9)
    source;
    _saved;
    wantedMessage = null; // a message asked for (messageId), opened once the records hold it

    /** U3: a message asked for by Today (one that failed to send) opens on its tab, chosen. */
    @api
    get messageId() {
        return this.wantedMessage;
    }
    set messageId(value) {
        this.wantedMessage = value || null;
        this.takeWantedMessage();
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
    set data(value) {
        this.source = value;
        this.takeWantedMessage();
        // A message no longer listed (sent from elsewhere, discarded) closes its panel.
        if (this.chosenId && !this.messages.some((m) => m.id === this.chosenId)) this.close();
    }

    /**
     * The answer to a change sent with a token, once it and its reload are done: what happened,
     * said in words, counted from the records now held (MSG-12, MSG-14).
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        const p = this.pending;
        if (!p || value?.token !== p.token) return;
        this.pending = null;
        if (!value.ok) {
            const why = (typeof value.error === 'string' ? value.error.trim() : '') || 'Salesforce said no.';
            this.status = p.what === 'send' ? `Nothing was sent: ${why}` : `Not saved: ${why}`;
            return;
        }
        if (p.what === 'save') {
            this.draftText = null;
            this.status = 'Saved.';
            return;
        }
        if (p.what === 'discard') {
            this.status = `The ${word('message', this.words)} won't be sent.`;
            this.close();
            return;
        }
        const now = this.messages.filter((m) => p.ids.includes(m.id));
        const sent = now.filter((m) => m.status === 'sent').length;
        const failed = now.filter((m) => m.status === 'failed').length;
        const parts = [];
        if (sent) parts.push(`${sent} sent.`);
        if (failed) parts.push(`${failed} didn't send; see Sent and failed for why.`);
        this.status = parts.join(' ') || 'Nothing was sent.';
        // Send and open next (MSG-30): the next draft opens, so a run of messages goes in one pass.
        const next = p.next ? this.drafts.find((m) => m.id === p.next) : null;
        if (next && this.chosen?.status === 'sent') {
            const said = this.status;
            this.openMessage(next.id);
            this.status = `${said} Now ${this.nameOf(next)}'s ${word('message', this.words)}.`;
            return;
        }
        if (this.chosen?.status === 'sent') this.close();
    }

    /**
     * Whose edit a newer change met (MSG-31): "you" for the signed-in admin's own, else the editor's
     * first name, so two admins (D93) can tell; "it was edited" when who edited isn't known. With no
     * signed-in admin at all (the preview, one admin only) every edit is the admin's own.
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

    teacherOf(m) {
        return (this.source?.teachers ?? []).find((t) => t.id === m.teacherId);
    }

    nameOf(m) {
        return this.teacherOf(m)?.name?.trim() || NO_NAME;
    }

    /** "1 message" or "5 messages", in the center's words. */
    count(n) {
        return `${n} ${n === 1 ? word('message', this.words) : word('messages', this.words)}`;
    }

    // ---------- tabs ----------

    /** "To check · 2": the count is part of the words shown, so it is read once, as shown (U8). */
    get draftsTab() {
        const n = this.drafts.length;
        return { ...this.tab('drafts'), label: n ? `To check · ${n}` : 'To check' };
    }

    get historyTab() {
        const n = this.history.filter((m) => m.status === 'failed').length;
        return { ...this.tab('history'), label: n ? `Sent and failed · ${n} failed` : 'Sent and failed' };
    }

    /** The shared segmented control's tab (kv-tab, U5): the chosen one is marked by aria-selected. */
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

    showSection(event) {
        this.section = event.currentTarget.dataset.section;
        this.asking = null;
        this.close();
    }

    /** Arrow keys, Home and End move between the tabs, as on the leave screen. */
    moveChoice(event) {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        const buttons = [...event.currentTarget.querySelectorAll('button')];
        const at = buttons.indexOf(event.target);
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + step + buttons.length) % buttons.length;
        buttons[index].click();
        buttons[index].focus();
    }

    // ---------- the list ----------

    /** What a message's line says about how it goes, and whether it can go by email. */
    route(m) {
        const teacher = this.teacherOf(m);
        const problem = emailProblem(m, teacher, this.source?.center, this.words);
        if (m.channel === 'email' && !problem) return { line: `By email to ${teacher.email.trim()}`, canEmail: true, problem };
        if (m.channel === 'email') return { line: 'Can\'t go by email', canEmail: false, problem };
        return { line: 'Copy it and send it yourself', canEmail: false, problem };
    }

    row(m) {
        const chosen = m.id === this.chosenId;
        const tag = m.changedSinceEdit ? `Changed since ${this.editedBy(m)}` : m.kind === 'update' ? 'Update' : '';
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
        const byDate = new Map();
        for (const m of [...this.drafts].sort((a, b) => a.date.localeCompare(b.date) || this.nameOf(a).localeCompare(this.nameOf(b)))) {
            if (!byDate.has(m.date)) byDate.set(m.date, []);
            byDate.get(m.date).push(m);
        }
        // The count beside the date, a quiet label ("2"), said in words in the heading's name.
        return [...byDate.entries()].map(([date, list]) => ({
            key: date,
            title: longDate(date),
            count: String(list.length),
            name: `${longDate(date)}, ${this.count(list.length)}`,
            rows: list.map((m) => this.row(m))
        }));
    }

    get hasDrafts() {
        return this.drafts.length > 0;
    }

    /** The card's title, with the count beside it: "To check · 2". */
    get listTitle() {
        const n = this.drafts.length;
        return n ? `To check · ${n}` : 'To check';
    }

    get emptyText() {
        return `Nothing to send. When a change moves ${aWord('teacher', this.words)} on a day, Kvell drafts a ${word('message', this.words)} here for you to check and send.`;
    }

    /** What the list is, and how many can't go by email, as one muted line under the card's head (U8). */
    get introText() {
        const intro = `Kvell drafts these when a change moves ${aWord('teacher', this.words)}. Nothing goes until you send it.`;
        const hint = this.sendAllHint;
        return hint ? `${intro} ${hint}` : intro;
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
                line: `For ${longDate(m.date)} · ${failed ? 'Tried' : how}${when ? ` ${when}` : ''}${who}`,
                result: failed ? m.result || 'It didn\'t send.' : '',
                failed,
                tag: failed ? 'Failed' : 'Sent',
                tagClass: failed ? 'kv-tag kv-tag_problem' : 'kv-tag',
                rowClass: `history-row${chosen ? ' kv-selected' : ''}`,
                retryLabel: `Retry the ${word('message', this.words)} to ${this.nameOf(m)}`,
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
    get ready() {
        return this.drafts.filter((m) => this.route(m).canEmail && !m.changedSinceEdit);
    }

    get chooseFirstText() {
        return "Choose Use Kvell's text or Keep mine first.";
    }

    /** U2: a message changed since it was edited waits for the admin to pick a text; said, and nothing goes. */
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
        return this.ready.length === 0 || Boolean(this.pending);
    }

    get sendAllHint() {
        if (!this.drafts.length) return '';
        const choosing = this.drafts.filter((m) => m.changedSinceEdit && this.route(m).canEmail).length;
        const copy = this.drafts.filter((m) => !this.route(m).canEmail).length;
        const parts = [];
        if (!this.ready.length && !choosing) parts.push('None of these can go by email. Open each one to copy it.');
        else if (copy) parts.push(`${copy} to copy yourself.`);
        if (choosing) parts.push(`${choosing} to choose a text for first.`);
        return parts.join(' ');
    }

    get showSendAll() {
        return this.hasDrafts && !this.askingAll;
    }

    get askingAll() {
        return this.asking === 'all';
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
        const ids = this.ready.map((m) => m.id);
        this.asking = null;
        this.focusAfter = '[data-action="send-all"]';
        this.send(ids, `Sending ${this.count(ids.length)}…`);
    }

    confirmKey(event) {
        if (event.key !== 'Escape') return;
        if (this.asking === 'all') this.keepAll();
        else this.keepMessage();
    }

    // ---------- the panel ----------

    get chosen() {
        return this.messages.find((m) => m.id === this.chosenId) ?? null;
    }

    choose(event) {
        this.openMessage(event.currentTarget.dataset.id);
    }

    openMessage(id) {
        this.chosenId = id;
        this.draftText = null;
        this.kvellTextOpen = false;
        this.asking = null;
        this.copied = '';
        this.status = '';
        this.focusAfter = '[data-panel-title]';
    }

    close() {
        const id = this.chosenId;
        this.chosenId = null;
        this.draftText = null;
        this.copied = '';
        if (this.asking === 'discard') this.asking = null;
        if (id) this.focusAfter = `.kv-row[data-id="${id}"]`;
    }

    closePanel() {
        this.close();
    }

    panelKey(event) {
        if (event.key === 'Escape' && this.chosenId && !this.asking) this.close();
    }

    get panelClass() {
        return `side kv-panel${this.chosen ? ' kv-panel-open' : ''}`;
    }

    /** With nothing chosen, the panel says what it is for, as every list screen's does (U8). */
    get showPlaceholder() {
        return !this.chosen && (this.isDrafts ? this.hasDrafts : this.hasHistory);
    }

    get placeholder() {
        return `Choose a ${word('message', this.words)} to read or change it.`;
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
        const text = this.draftText ?? m.body;
        const name = this.nameOf(m);
        return {
            title: name,
            kind: `${Word('message', words)} for ${longDate(m.date)}${m.kind === 'update' ? ', an update' : ''}`,
            closeLabel: `Close the ${word('message', words)} to ${name}`,
            open,
            sent: m.status === 'sent',
            failed: m.status === 'failed',
            result: m.result,
            text,
            subject: m.subject,
            changed: open && this.draftText !== null && this.draftText !== m.body,
            changedSinceEdit: open && m.changedSinceEdit,
            changedTag: `Changed since ${this.editedBy(m)}`,
            changedNote: 'Here is what Kvell would say now. The edited text is below.',
            // U2: nothing goes until the admin picks a text, so the old one is never sent by one click.
            chooseFirst: open && m.changedSinceEdit ? 'true' : null,
            chooseHintId: open && m.changedSinceEdit ? 'choose-text-hint' : null,
            // MSG-30: with another draft after this one, Send (or Mark as sent) can open it next.
            hasNext: m.status === 'draft' && Boolean(this.nextAfter(m.id)),
            nextLabel: m.channel === 'email' ? 'Send and open next' : 'Mark as sent and open next',
            kvellText: m.kvellText,
            kvellTextOpen: String(this.kvellTextOpen),
            kvellTextClass: `kv-box text-block${this.kvellTextOpen ? '' : ' text-block_short'}`,
            kvellTextToggle: this.kvellTextOpen ? 'Show less' : 'Show Kvell\'s text',
            channels: [
                { key: 'email', label: hasEmail ? `Email to ${teacher.email.trim()}` : 'Email', checked: m.channel === 'email', disabled: !emailSetUp || !hasEmail },
                { key: 'copy', label: 'Copy it and send it yourself', checked: m.channel !== 'email', disabled: false }
            ],
            channelHint: !emailSetUp
                ? 'Email isn\'t set up for the center (Setup, Messages), so this one can only be copied.'
                : !hasEmail
                    ? `${name} has no email address, so this one can only be copied.`
                    : 'Outlook, Vonage and Teams aren\'t set up yet.',
            showAddEmail: emailSetUp && !hasEmail,
            addEmailLabel: `Add an email address for ${name}`,
            problem: route.problem,
            isEmail: m.channel === 'email',
            isCopy: m.channel !== 'email',
            sendLabel: m.status === 'failed' ? 'Retry' : 'Send',
            sendName: `${m.status === 'failed' ? 'Retry' : 'Send'} the ${word('message', words)} to ${name}`,
            sendDisabled: !route.canEmail || Boolean(this.pending),
            busy: Boolean(this.pending),
            askingDiscard: this.asking === 'discard',
            discardQuestion: `Don't send this ${word('message', words)}? It stays in Salesforce, marked as not sent.`,
            textLabel: `What ${name} will read`,
            sentLine: m.status === 'sent' ? sentLine(m, center.timeZone) : ''
        };
    }

    editText(event) {
        this.draftText = event.target.value;
        this.status = '';
    }

    /** The admin's own text: Kvell no longer rewrites it (MSG-5). */
    saveText() {
        const m = this.chosen;
        const body = (this.draftText ?? m.body).trim();
        if (!body) {
            this.status = `A ${word('message', this.words)} can't be empty. Write something, or use Kvell's text.`;
            return;
        }
        // Who edited it, so a later change can name them (MSG-31); unknown outside Salesforce.
        const by = this.source?.me ? { editedBy: this.source.me } : {};
        this.save({ id: m.id, body, edited: true, changedSinceEdit: false, ...by }, 'Saving…');
    }

    cancelText() {
        this.draftText = null;
        this.status = 'Your changes to the text were dropped.';
    }

    /** MSG-5: the day changed since the admin edited; they choose Kvell's new text or keep theirs. */
    useKvellText() {
        const m = this.chosen;
        this.draftText = null;
        this.save({ id: m.id, body: m.kvellText, edited: false, changedSinceEdit: false, editedBy: null }, 'Saving…');
    }

    keepMine() {
        this.save({ id: this.chosen.id, changedSinceEdit: false }, 'Saving…');
    }

    chooseChannel(event) {
        const channel = event.target.value;
        if (channel === this.chosen.channel) return;
        this.save({ id: this.chosen.id, channel }, 'Saving…');
    }

    /** The draft listed after this one (by date, then name, as the list shows them), or null. */
    nextAfter(id) {
        const order = this.groups.flatMap((g) => g.rows.map((r) => r.id));
        return order[order.indexOf(id) + 1] ?? null;
    }

    /** Send or Retry one message by email: its text is saved first if it was changed. */
    sendOne() {
        this.sendChosen(false);
    }

    /** MSG-30: send this one, then open the next draft once it has gone. */
    sendAndNext() {
        if (this.chosen.channel === 'email') this.sendChosen(true);
        else this.markChosen(true);
    }

    sendChosen(andNext) {
        const m = this.chosen;
        if (this.waitsForText(m)) return;
        if (this.draftText !== null && this.draftText.trim() !== m.body) {
            this.status = 'Save the text first, or cancel your changes, so the teacher gets what you see.';
            return;
        }
        this.send([m.id], `Sending the ${word('message', this.words)} to ${this.nameOf(m)}…`, andNext ? this.nextAfter(m.id) : null);
    }

    retry(event) {
        const id = event.currentTarget.dataset.id;
        const m = this.messages.find((x) => x.id === id);
        if ((!this.route(m).canEmail && m.channel === 'email') || m.changedSinceEdit) {
            // It would fail the same way: open it, where it can be copied instead.
            this.chosenId = id;
            this.status = m.changedSinceEdit ? this.chooseFirstText : this.route(m).problem;
            this.focusAfter = '[data-panel-title]';
            return;
        }
        this.send([id], `Sending the ${word('message', this.words)} to ${this.nameOf(m)} again…`);
    }

    /** MSG-9: copy the text to send it some other way; the admin then marks it sent. */
    async copyText() {
        const text = this.draftText ?? this.chosen.body;
        try {
            await navigator.clipboard.writeText(text);
            this.copied = 'Copied. Send it your own way, then mark it as sent.';
        } catch {
            this.copied = "Couldn't copy here. Select the text above and copy it.";
        }
    }

    markSent() {
        this.markChosen(false);
    }

    markChosen(andNext) {
        const m = this.chosen;
        if (this.waitsForText(m)) return;
        if (this.draftText !== null && this.draftText.trim() !== m.body) {
            this.status = 'Save the text first, or cancel your changes, so the record matches what you sent.';
            return;
        }
        this.send([m.id], 'Marking it as sent…', andNext ? this.nextAfter(m.id) : null);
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
        this.save({ id: this.chosen.id, status: 'discarded' }, 'Saving…', 'discard');
    }

    addEmailLink(event) {
        event.preventDefault(); // a link to another screen, never to a page address
        this.addEmail();
    }

    addEmail() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers', teacherId: this.chosen.teacherId } }));
    }

    // ---------- sending changes ----------

    send(ids, said, next = null) {
        if (this.pending) return;
        const token = `message-${++tokens}`;
        this.pending = { token, ids, what: 'send', next };
        this.status = said;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'sendMessages', ids, token } } }));
    }

    save(record, said, what = 'save') {
        if (this.pending) return;
        const token = `message-${++tokens}`;
        this.pending = { token, what };
        this.status = said;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'message', record, token } } }));
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        target?.focus();
    }
}

/** "Sent Dec 6, 4:05 PM by Robin Admin, by email." */
function sentLine(m, timeZone) {
    const when = m.sentAt ? sentWhen(m.sentAt, timeZone) : '';
    return `Sent${when ? ` ${when}` : ''}${m.sentBy ? ` by ${m.sentBy}` : ''}${m.channel === 'copy' ? ', copied' : ', by email'}.`;
}

/** When a message went, in the center's time zone: "Dec 6, 4:05 PM". */
function sentWhen(iso, timeZone) {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at);
    } catch {
        return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at);
    }
}
