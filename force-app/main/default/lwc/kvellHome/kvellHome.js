import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';
import { aWord } from 'c/kvellWords';
import { planText } from 'c/kvellPrintDay';

/** SETUP-94: mail and messages apps cut a link off at about this many characters, so a longer plan is copied instead. */
export const LINK_LIMIT = 2000;

/**
 * The home (D64, D71, D72): where the admin enters to know things and start; the grid is the crown
 * jewel. Beside the app's list of screens, two columns like an inbox: what needs attention today,
 * grouped (coverage, time-off requests, messages, setup), with quiet updates; and the chosen item's
 * actions with today's plan. Nothing is chosen until the admin chooses an item (D102); the chosen item
 * is shaded with a full outline (D73), and choosing it again or Escape puts it back. No time grid here
 * (D71). The round-up itself is worked out in kvellRoundUp.
 *
 * The box for finding a teacher who's out heads the actions column (U8, D110); messages waiting and
 * those that failed to send are a group in the middle like the others (U3, U8). A message waiting,
 * chosen, is reviewed and sent here in To send's own card for it (D113, `c-kvell-to-send single`); more
 * than a few are one row for To send. Today's plan is All rooms or Daily summary, to print, email or
 * text (D111): Email and Text open the admin's own apps with the plan filled in; Kvell sends nothing.
 *
 * On a phone (`phone`, SHOW-69) it is one column of what needs the admin now: the box for finding a
 * teacher, the rooms under today, the messages, the time-off requests, setup needs and updates, each
 * item with its actions right under it, a thumb's height.
 *
 * Inputs: `data` (the rules input with its `range`), `today`, `phone`, `saved` (the answer to a change
 * sent with a token, for the message being sent here).
 * Events: `openday` { date, roomId?, start?, end? }; with a start and end, the day opens with
 * Assign cover for that stretch. `navigate` { screen, requestId?, roomId?, ageGroupId?, messageId?, recordAbsence?, teacherId? }:
 * a time-off request opens on the Time off screen, a setup need on the screen where it is fixed
 * (Rooms, with `roomId` or `ageGroupId` for the one to fix, or Teachers); "Review and send in To send"
 * opens To send, and a failed message opens there with its `messageId`; a teacher found in the box
 * opens Time off's Record absence with `recordAbsence` { date, reason, teacherId }. `save` { change }:
 * the message card's changes (its text, channel, Send, Don't send), passed on as To send sends them.
 */
export default class KvellHome extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined, chosen: null };
    @api phone = false;
    @api saved;
    planStatus = '';
    fallback = '';
    messageOpen = null; // the message chosen to review and send here (D113), until its card closes
    messageStatus = '';
    printing = false; // the daily plan is drawn, to print once it has rendered
    planChoice = null; // which plan, as chosen (SETUP-94); null is the default: All rooms
    planKept = { last: null }; // the plan's text, kept while the records, the day and the choice stay the same
    toPrint = false;
    focusRow = null; // the row to focus once drawn, after Escape puts its item back (D102)
    afterPrint = () => {
        this.printing = false;
    };

    @api
    get data() {
        return this.input.data;
    }
    set data(value) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value) {
        this.change({ today: value });
    }

    change(changes) {
        this.input = { ...this.input, ...changes };
        this.view = homeView(roundUp(this.input));
    }

    get words() {
        return this.input.data?.words;
    }

    get teachers() {
        return this.input.data?.teachers ?? [];
    }

    /** D110: the box's name, said to a screen reader and shown in it as what to type. */
    get findLabel() {
        return `Find ${aWord('teacher', this.words)} who's out`;
    }

    /** Not a phone: the box for finding a teacher sits in the actions column (U8); on a phone it heads the one column. */
    get wide() {
        return !this.phone;
    }

    /**
     * On a phone each item's actions sit under it, so the chosen item's card is not shown; a message
     * chosen shows its own card instead (D113).
     */
    get chosenShown() {
        return Boolean(this.view.chosen) && !this.view.chosen.messageId && !this.phone;
    }

    /** Today's plan (SETUP-94): its two choices, the one chosen checked, and the hint saying what it holds. */
    get plan() {
        const p = this.view.plan;
        const choices = p.choices.map((c) => ({ ...c, checked: c.value === this.chosenPlan }));
        return { ...p, choices, note: choices.find((c) => c.checked)?.note ?? '' };
    }

    /** Which plan: the choice made, while it is still offered, else All rooms. */
    get chosenPlan() {
        const p = this.view.plan;
        return p.choices.some((c) => c.value === this.planChoice) ? this.planChoice : p.defaultChoice;
    }

    choosePlan(event) {
        this.planChoice = event.currentTarget.value;
        this.planStatus = '';
        this.fallback = '';
    }

    /** The chosen plan as plain text (kvellPrintDay), worked out again only when its records, day or choice change. */
    get planWords() {
        const { data, today } = this.input;
        const which = this.chosenPlan;
        const kept = this.planKept.last;
        if (kept && kept.data === data && kept.today === today && kept.which === which) return kept.words;
        const words = planText(data, today, which);
        // Kept inside the holder, so keeping it never asks for another render.
        this.planKept.last = { data, today, which, words };
        return words;
    }

    /**
     * SETUP-94: Email and Text as links to the admin's own apps: a mailto: link with the plan's title as
     * its subject and the plan as its body, and an sms: link with the plan as its body, each encoded.
     * A link longer than LINK_LIMIT would be cut off, so its body is then one line saying the plan is
     * copied, ready to paste, and pressing it copies the whole plan (`long`). Not offered (no link) while
     * the plan can't be given.
     */
    get share() {
        const words = this.view.plan.disabled ? null : this.planWords;
        if (!words) return { email: null, text: null, off: 'true', emailLong: false, textLong: false };
        const short = `Kvell copied the ${words.subject}. Paste it here.`;
        const email = mailtoLink(words.subject, words.text);
        const text = smsLink(words.text);
        const emailLong = email.length > LINK_LIMIT;
        const textLong = text.length > LINK_LIMIT;
        return {
            email: emailLong ? mailtoLink(words.subject, short) : email,
            text: textLong ? smsLink(short) : text,
            off: null,
            emailLong,
            textLong
        };
    }

    /**
     * Email or Text pressed: the link opens the app. Too long for a link, the whole plan is copied
     * first and the status says to paste it; when it can't be copied, it is shown to select and copy.
     */
    async sharePlan(event) {
        const how = event.currentTarget.dataset.action;
        const share = this.share;
        if (share.off) {
            event.preventDefault();
            return;
        }
        this.fallback = '';
        const long = how === 'email' ? share.emailLong : share.textLong;
        if (!long) {
            this.planStatus = '';
            return;
        }
        const where = how === 'email' ? 'the email' : 'the message';
        const text = this.planWords.text;
        try {
            await navigator.clipboard.writeText(text);
            this.planStatus = `The plan is too long to fill in, so Kvell copied it. Paste it into ${where}.`;
        } catch {
            this.planStatus = `The plan is too long to fill in and couldn't be copied here. It is below: select it, copy it and paste it into ${where}.`;
            this.fallback = text;
        }
    }

    /**
     * A teacher found in the box (SHOW-69, SHOW-90, D110): Time off's Record absence with them chosen,
     * dated today, the center's own "Sick" reason handed on when its list has one (never shown here, D25).
     */
    recordAbsence(event) {
        const recordAbsence = { date: this.input.today, reason: this.view.absenceReason, teacherId: event.detail.id };
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', recordAbsence } }));
    }

    /**
     * Focus on a room's Assign cover (after a phone's Assign cover sheet closes, SHOW-70), or its row;
     * false when the room is no longer listed (covered now).
     */
    @api
    focusAssign(roomId) {
        const target = this.template.querySelector(`[data-action="assign"][data-room-id="${roomId}"]`) ?? this.template.querySelector(`.kv-row[data-id="under-${roomId}"]`);
        target?.focus();
        return Boolean(target);
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    /**
     * D102: choosing an item shows its actions; choosing it again puts it back, nothing chosen. A
     * message waiting, chosen, opens its own card to review and send it (D113).
     */
    choose(event) {
        const id = event.currentTarget.dataset.id;
        this.chooseItem(this.view.chosen?.id === id ? null : id);
    }

    chooseItem(id) {
        this.planStatus = '';
        this.fallback = '';
        this.messageStatus = '';
        this.change({ chosen: id });
        this.messageOpen = this.view.chosen?.messageId ?? null;
    }

    /** D102: Escape puts the chosen item back, nothing chosen, and focus returns to its row. */
    homeKey(event) {
        if (event.key !== 'Escape' || !this.view.chosen) return;
        const id = this.view.chosen.id;
        this.change({ chosen: null });
        this.messageOpen = null;
        this.focusRow = id;
    }

    /**
     * D113: the message's card closed (Close, Escape, sent, or not to be sent): nothing is chosen, what
     * happened is said in the column's status line, and focus goes back to its row while it is listed.
     */
    messageClosed(event) {
        const id = this.messageOpen ? `message-${this.messageOpen}` : null;
        this.messageOpen = null;
        this.messageStatus = event.detail?.status ?? '';
        if (this.view.chosen?.id === id) this.change({ chosen: null });
        this.focusRow = id;
    }

    /** The message card's changes go to the frame, as To send's do (D113). */
    passSave(event) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    passNavigate(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: event.detail }));
    }

    /** D104: on a closed day, the next day the center opens, said as the link's words promise. */
    get nextOpenDay() {
        return this.view.nextOpenDay;
    }

    /** D104: the next open day opens in Coverage. */
    openNextDay() {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.view.nextOpenDay } }));
    }

    /** D104: a closed day has nothing to print, email or text, so Today's plan says that instead of its choices. */
    get planOffered() {
        return !this.view.nothingToPrint;
    }

    /**
     * An action on the chosen item: go to the screen where it is dealt with (a request on the leave
     * screen, a setup need on Rooms or Teachers), open the day (with Assign cover for a stretch), or,
     * on a phone, open a message waiting to review and send it here (D113).
     */
    act(event) {
        const { action, screen, requestId, roomId, ageGroupId, messageId, start, end } = event.currentTarget.dataset;
        if (action === 'review') {
            this.chooseItem(`message-${messageId}`);
            return;
        }
        if (screen) {
            const detail = { screen };
            if (requestId) detail.requestId = requestId;
            if (messageId) detail.messageId = messageId;
            if (roomId) detail.roomId = roomId;
            if (ageGroupId) detail.ageGroupId = ageGroupId;
            this.dispatchEvent(new CustomEvent('navigate', { detail }));
            return;
        }
        const detail = { date: this.input.today };
        if (roomId) detail.roomId = roomId;
        if (start) Object.assign(detail, { start, end });
        this.dispatchEvent(new CustomEvent('openday', { detail }));
    }

    connectedCallback() {
        window.addEventListener('afterprint', this.afterPrint);
    }

    disconnectedCallback() {
        window.removeEventListener('afterprint', this.afterPrint);
    }

    /**
     * Print the plan chosen (D43, SETUP-9, SETUP-76): draw it (hidden on screen), then open the
     * browser's print once it has rendered. The home's own columns are hidden on paper; the plan is
     * taken down after printing.
     */
    printPlan() {
        this.planStatus = '';
        this.fallback = '';
        // Already drawn (a browser that never said printing ended): print it again straight away.
        if (this.printing) {
            window.print();
            return;
        }
        this.printing = true;
        this.toPrint = true;
    }

    renderedCallback() {
        if (this.focusRow) {
            const id = this.focusRow;
            this.focusRow = null;
            this.template.querySelector(`.kv-row[data-id="${id}"]`)?.focus();
        }
        if (!this.toPrint) return;
        this.toPrint = false;
        window.print();
    }
}

/** A mailto: link with no address (the admin chooses who it goes to), its subject and body encoded, lines ending CRLF (RFC 6068). */
export function mailtoLink(subject, body) {
    return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(String(body).replace(/\n/g, '\r\n'))}`;
}

/** An sms: link with no number (the admin chooses who it goes to) and its body encoded; "?&body=" opens on both iPhone and Android. */
export function smsLink(body) {
    return `sms:?&body=${encodeURIComponent(body)}`;
}

/**
 * The round-up as the home draws it: a mark only on Coverage rows, where it means under or covered
 * (D55, D62), never an empty square on a request or setup line; and an action that only goes to
 * another screen or the grid is a link, the main action staying a button (buttons do things, links
 * go places).
 */
function homeView(view) {
    const link = (a) => !a.primary && Boolean(a.screen || a.key === 'grid');
    // In a narrow window the chosen item's actions sit under its row; a message's card is in the actions column instead (D113).
    const groups = view.groups.map((g) => ({
        ...g,
        rows: g.rows.map((r) => ({ ...r, hasMark: g.key === 'coverage', inlineShown: r.isChosen && !r.messageId, phoneActions: phoneActions(r, link) }))
    }));
    return {
        ...view,
        phoneBlocks: phoneBlocks(groups),
        groups,
        chosen: view.chosen && {
            ...view.chosen,
            actions: view.chosen.actions.map((a) => (link(a) ? { ...a, className: 'kv-link kv-link_forward kv-focus' } : a))
        }
    };
}

/**
 * A row's actions on a phone (SHOW-69), each named with its item: what is done here (Assign cover) a
 * full-width outlined button, so a card of several rooms never holds several solid buttons (D45);
 * anything that goes to another screen (Open in Time off, Open in Coverage) a link.
 */
function phoneActions(row, link) {
    return row.actions.map((a) => ({
        ...a,
        className: link(a) || a.screen ? 'kv-link kv-link_forward kv-focus' : 'kv-button kv-button_secondary kv-focus full-width',
        ariaLabel: `${a.label}, ${row.title}`
    }));
}

/**
 * The phone's order (SHOW-69): today's coverage, then the messages (only while one waits to be
 * checked or failed to send, R18, R19), then time-off requests and setup needs.
 */
function phoneBlocks(groups) {
    const coverage = groups.filter((g) => g.key === 'coverage');
    const messages = groups.filter((g) => g.key === 'messages' && g.hasRows);
    const rest = groups.filter((g) => g.key !== 'coverage' && g.key !== 'messages');
    return [...coverage, ...messages, ...rest];
}

