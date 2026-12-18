// @ts-check
/** @import { Records, Id, DateText } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { roundUp, emptyView, sickReason } from 'c/kvellRoundUp';
import { planText } from 'c/kvellPrintDay';
import { word } from 'c/kvellWords';
import { setupUnfinished } from 'c/kvellSetupItems';
import { onRulesBack } from 'c/kvellRules';

/** SETUP-94: mail and messages apps cut a link off at about this many characters, so a longer plan is copied instead. */
export const LINK_LIMIT = 2000;

/** SETUP-95: what a link carries when the plan itself was copied for pasting. */
export const PASTE_LINE = "Paste today's plan here.";

/** Opens the admin's mail or messages app at a link, once the long plan is copied (the tests stand in for it). */
export const openApp = {
    /** @param {string} href */
    go(href) {
        window.location.assign(href);
    }
};

/**
 * The home (D64, D71, D72): where the admin enters to know things and start; the grid is the crown
 * jewel. Beside the app's list of screens, two columns like an inbox: what needs attention today,
 * grouped (coverage, who is absent today, time-off requests, messages), with quiet updates, a group
 * with nothing in it not drawn and, when none is, "Nothing needs you right now." (D155, SHOW-157); and
 * the actions column (D150). Nothing is chosen until the admin chooses an item (D102); the chosen item
 * is shaded with a full outline (D73), and choosing it again or Escape puts it back. No time grid here
 * (D71). The round-up itself is worked out in kvellRoundUp.
 *
 * The actions column (D150, SHOW-90) holds the item picked (SHOW-144) or, with nothing picked, the day at
 * a glance (SHOW-146, in the heading card when framed); Record absence and Today's plan in one card
 * (SHOW-147, D155); and Coming up (SHOW-148). A teacher who's
 * out is also found with the search at the top, which on Today offers to record their absence (D149). Messages
 * waiting and those that failed to send are a group in the middle like the others (U3, U8). A message waiting,
 * chosen, is reviewed and sent here in To send's own card for it (D113, `c-kvell-to-send single`); more
 * than a few are one row for To send. Today's plan is All rooms or Daily summary, to print, email or
 * text (D111): Email and Text open the admin's own apps with the plan filled in; Kvell sends nothing.
 *
 * While the center is being set up, "Set up Kvell" (kvellSetupItems) heads what needs attention, on a
 * phone too, until its items are marked done (D148, SETUP-104).
 *
 * On a phone (`phone`, SHOW-69) it is one column of what needs the admin now: Record absence (the
 * search being inside Menu there), the rooms under today, the messages, the time-off requests, who is out and updates, each
 * item with its actions right under it, a thumb's height.
 *
 * Inputs: `data` (the rules input with its `range`), `today`, `phone`, `saved` (the answer to a change
 * sent with a token, for the message being sent here, and Set up Kvell's Mark done), `locations`.
 * Events: `openday` { date, roomId?, start?, end? }; with a start and end, the day opens with
 * Assign cover for that stretch. `navigate` { screen, requestId?, roomId?, ageGroupId?, messageId?, recordAbsence?, teacherId? }:
 * a time-off request opens on the Time off screen; "Open in To send"
 * opens To send, and a failed message opens there with its `messageId`; a teacher absent opens their week
 * (`teacher` with `teacherId`); Record absence opens Time off with `recordAbsence` { date, reason }; more
 * coming up than Coming up lists opens Time off. `save` { change }:
 * the message card's changes (its text, channel, Send, Don't send), passed on as To send sends them.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ data: Records | undefined, today: DateText | undefined, chosen: string | null }} Input
 * @typedef {ReturnType<typeof homeView>} View the round-up as the home draws it
 * @typedef {ReturnType<typeof card>} Card
 * @typedef {{ subject: string, text: string }} PlanWords
 * @typedef {{ data: Records | undefined, today: DateText | undefined, which: string, words: PlanWords | null }} KeptPlan
 * @typedef {import('c/kvellRoundUp').Action & { className?: string }} HomeAction
 */
export default class KvellHome extends LightningElement {
    // Before any records the empty view, which has none of the home's own fields (phoneBlocks); the
    // home is drawn only with records (hasData), when the view is always homeView's (the cast).
    /** @type {View} */
    view = /** @type {View} */ (/** @type {unknown} */ (emptyView()));
    /** @type {Input} */
    input = { data: undefined, today: undefined, chosen: null };
    @api phone = false;
    @api framed = false; // D151: the frame's heading card heads the actions column, holding the day at a glance (SHOW-149)
    /** @type {unknown} passed on to the message card and Set up Kvell, which read it */
    @api saved;
    /** @type {unknown[]} */
    @api locations = []; // every location the admin can open; with several, "Set up Kvell" names this one
    planStatus = '';
    planFailed = ''; // the plan's status while it says a failure (SHOW-190)
    fallback = '';
    // D113: To send's cards for messages: the one shown, and any put away while a decision sent from
    // it waits for its answer (kept out of sight so that answer is heard and said). { key, id, shown }
    /** @type {Card[]} */
    cards = [];
    cardCount = 0;
    /** @type {string[]} */
    messageOrder = []; // the message rows as listed when one was opened, to focus the next once it is sent
    messageStatus = '';
    messageFailed = ''; // the messages' status while it says a failure (SHOW-190)
    /** @type {string | null} */
    focusHeading = null; // a group's heading to focus once drawn (no message left after one was sent)
    printing = false; // the daily plan is drawn, to print once it has rendered
    /** @type {string | null} */
    standInRow = null; // on a phone, the row whose stand-in is open (SHOW-161)
    /** @type {string | null} */
    planChoice = null; // which plan, as chosen (SETUP-94); null is the default: All rooms
    /** @type {{ last: KeptPlan | null }} */
    planKept = { last: null }; // the plan's text, kept while the records, the day and the choice stay the same
    toPrint = false;
    /** @type {string | null} */
    focusRow = null; // the row to focus once drawn, after Escape puts its item back (D102)
    afterPrint = () => {
        this.printing = false;
    };

    @api
    get data() {
        return this.input.data;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    /** @param {DateText | undefined} value */
    set today(value) {
        this.change({ today: value });
    }

    /** @param {Partial<Input>} changes */
    change(changes) {
        this.input = { ...this.input, ...changes };
        this.view = homeView(roundUp(this.input));
    }

    /**
     * On a phone each item's actions sit under it, so the chosen item's card is not shown; a message
     * chosen shows its own card instead (D113).
     */
    /** SHOW-161: the chosen item's card points to the stand-in, which opens under the row in the middle. */
    get standInBelow() {
        return 'Who is in their place, or could be, is under their name in the list.';
    }

    get chosenShown() {
        // Past Boolean(chosen) there is one; a setup need has no messageId (undefined), as a row may not (the cast).
        return Boolean(this.view.chosen) && !(/** @type {import('c/kvellRoundUp').Item} */ (this.view.chosen).messageId) && !this.phone;
    }

    /** On a phone, the blocks with the stand-in open under its row, if one is (SHOW-161). */
    get phoneBlocks() {
        return this.view.phoneBlocks.map((b) => ({
            ...b,
            rows: b.rows.map((r) => {
                const standInOpen = Boolean(r.standIn) && r.id === this.standInRow;
                // "In their place" says whether the stand-in under the row is open; no other action does.
                const phoneActions = r.phoneActions.map((a) => (a.key === 'stand-in' ? { ...a, expanded: String(standInOpen) } : a));
                return { ...r, standInOpen, phoneActions };
            })
        }));
    }

    /** Today's plan (SETUP-94): its two choices, the one chosen checked, and the hint saying what it holds. */
    get plan() {
        const p = this.view.plan;
        const choices = p.choices.map((c) => ({ ...c, checked: c.value === this.chosenPlan }));
        return { ...p, choices, note: choices.find((c) => c.checked)?.note ?? '' };
    }

    /**
     * Which plan: the choice made, while it is still offered, else All rooms.
     * @returns {string}
     */
    get chosenPlan() {
        const p = this.view.plan;
        // A choice offered is one of the plan's values, never null (the cast).
        return p.choices.some((c) => c.value === this.planChoice) ? /** @type {string} */ (this.planChoice) : p.defaultChoice;
    }

    /** @param {{ currentTarget: { value: string } }} event a plan's radio button */
    choosePlan(event) {
        this.planChoice = event.currentTarget.value;
        this.planStatus = '';
        this.fallback = '';
    }

    /**
     * The chosen plan as plain text (kvellPrintDay), worked out again only when its records, day or choice change.
     * @returns {PlanWords | null}
     */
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
     * A link longer than LINK_LIMIT would be cut off, so its body is then PASTE_LINE and pressing it
     * copies the whole plan first (`long`). While the plan can't be given (a day not loaded) Email and
     * Text are unusable buttons, as Print is.
     */
    get share() {
        const words = this.view.plan.disabled ? null : this.planWords;
        if (!words) return { on: false, email: null, text: null, emailLong: false, textLong: false };
        const email = mailtoLink(words.subject, words.text);
        const text = smsLink(words.text);
        const emailLong = email.length > LINK_LIMIT;
        const textLong = text.length > LINK_LIMIT;
        return {
            on: true,
            email: emailLong ? mailtoLink(words.subject, PASTE_LINE) : email,
            text: textLong ? smsLink(PASTE_LINE) : text,
            emailLong,
            textLong
        };
    }

    /**
     * Email or Text pressed: a plan that fits opens the app as the link says. Too long for a link, the
     * whole plan is copied first, and only once it is copied does the app open, saying to paste it; when
     * it can't be copied the app doesn't open: the plan is shown to select and copy, and the status says so.
     * @param {Event & { currentTarget: { dataset: { action: 'email' | 'text' } } }} event Email or Text (data-action)
     */
    async sharePlan(event) {
        const how = event.currentTarget.dataset.action;
        const share = this.share;
        this.fallback = '';
        const long = how === 'email' ? share.emailLong : share.textLong;
        if (!long) {
            this.planStatus = '';
            return;
        }
        event.preventDefault();
        // A link too long is only so with the plan given (share.on), when both links are there (the cast).
        const href = /** @type {string} */ (how === 'email' ? share.email : share.text);
        const where = how === 'email' ? 'the email' : 'the message';
        // Too long for a link only with the plan given (share.on) (the cast).
        const text = /** @type {PlanWords} */ (this.planWords).text;
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            this.planStatus = "The plan couldn't be copied. Please copy it from below.";
            this.planFailed = this.planStatus;
            this.fallback = text;
            return;
        }
        this.planStatus = `Plan copied. Paste it into ${where}.`;
        openApp.go(href);
    }

    get words() {
        return this.input.data?.words;
    }

    /** SHOW-147: Record absence, in the center's words. */
    get recordLabel() {
        return `Record ${word('absence', this.words)}`;
    }

    /** A wide screen (not a phone): the actions column holds Record absence and the day at a glance. */
    get wide() {
        return !this.phone;
    }

    /** SHOW-157 (D155): nothing in the middle needs the admin (and Set up Kvell isn't there), said once. */
    get allClear() {
        return this.view.allClear && !this.settingUp;
    }

    /** SHOW-146: the day at a glance, on a wide screen while nothing is picked. */
    get glanceShown() {
        return this.wide && !this.view.chosen;
    }

    /** SHOW-146: the glance's lines; a quiet line under a link is in the link's name already, so said once. */
    get glanceLines() {
        return this.view.glance.map((g) => ({ ...g, subHidden: g.to && g.sub ? 'true' : null }));
    }

    /** SHOW-148: what is coming up, or that its days aren't held yet. */
    get soon() {
        const c = this.view.comingUp;
        if (!c) return { loading: true };
        return { ...c, loading: false, hasTomorrow: c.tomorrow.length > 0, hasLater: c.later.length > 0 };
    }

    /** D151: framed, the heading card's place first, set atop the actions column by the grid. */
    /** Framed, the actions column scrolls on its own when longer than the window (SHOW-167). */
    /** SHOW-190: a status line saying a failure is in the warning's look, never small grey words; only while it still says it. */
    get messageStatusClass() {
        return this.messageFailed && this.messageFailed === this.messageStatus ? 'kv-status kv-warning' : 'kv-status kv-label';
    }

    get planStatusClass() {
        return `${this.planFailed && this.planFailed === this.planStatus ? 'kv-status kv-warning' : 'kv-status kv-label'} hint`;
    }

    get rightClass() {
        return `right${this.framed ? ' kv-scrolls' : ''}`;
    }

    get homeClass() {
        return `home kv-enter${this.framed ? ' home_framed' : ''}`;
    }

    /** The day at a glance as its own card: only when the frame's heading card doesn't hold it (D151). */
    get ownGlance() {
        return this.glanceShown && !this.framed;
    }

    /**
     * SHOW-146: a count at a glance moves to its group in the middle, focus on its heading.
     * @param {{ currentTarget: { dataset: { to: string } } }} event a glance line's link (data-to)
     */
    goToGroup(event) {
        this.showGroup(event.currentTarget.dataset.to);
    }

    /**
     * The heading card's glance line chosen (D151): the same move.
     * @param {string} to
     */
    @api
    showGroup(to) {
        // The template is this component's shadow root, and a group's heading is an element (the casts).
        const heading = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`[data-heading="${to}"]`));
        heading?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
        heading?.focus({ preventScroll: true });
    }

    /**
     * SHOW-148: a day coming up opens in Coverage.
     * @param {{ currentTarget: { dataset: { date: DateText } } }} event a day's link (data-date)
     */
    openDate(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }

    /** SHOW-148: more absences than the card lists are on Time off. */
    openTimeOff() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave' } }));
    }

    /** SHOW-144: Close puts the picked item back, as Escape does (D180). */
    backToDay() {
        this.putBack();
    }

    /** SHOW-144: Close names what it closes for a screen reader, as every panel's Close does. */
    get closeLabel() {
        return `Close ${this.view.chosen?.title ?? ''}`.trim();
    }

    /**
     * Set up Kvell's last item was marked done and its card has gone (SETUP-106): said in the actions
     * column's status line, focus on Today's first heading.
     * @param {CustomEvent<{ text: string }>} event Set up Kvell's `finished`
     */
    setupFinished(event) {
        this.messageStatus = event.detail.text;
        this.focusHeading = '*';
    }

    /**
     * SHOW-147: Record absence opens Time off's Record absence dated today, focus on its teacher field
     * (SHOW-92), the center's own "Sick" reason handed on when its list has one (never shown, D25).
     */
    recordAbsence() {
        const recordAbsence = { date: this.input.today, reason: sickReason(this.input.data ?? {}) };
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', recordAbsence } }));
    }

    /**
     * Focus on a room's Assign cover (after a phone's Assign cover sheet closes, SHOW-70), or its row;
     * false when the room is no longer listed (covered now).
     * @param {Id} roomId
     * @returns {boolean}
     */
    @api
    focusAssign(roomId) {
        // The template is this component's shadow root, and both are elements that take focus (the casts).
        const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`[data-action="assign"][data-room-id="${roomId}"]`) ?? /** @type {ShadowRoot} */ (this.template).querySelector(`.kv-row[data-id="under-${roomId}"]`));
        target?.focus();
        return Boolean(target);
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    /** SETUP-104, SETUP-108: "Set up Kvell" heads the column while setting up the center isn't finished. */
    get settingUp() {
        return setupUnfinished(this.input.data);
    }

    /**
     * D102: choosing an item shows its actions; choosing it again puts it back, nothing chosen. A
     * message waiting, chosen, opens its own card to review and send it (D113).
     * @param {{ currentTarget: { dataset: { id: string } } }} event a row (data-id)
     */
    choose(event) {
        const id = event.currentTarget.dataset.id;
        this.chooseItem(this.view.chosen?.id === id ? null : id);
    }

    /** @param {string | null} id */
    chooseItem(id) {
        this.planStatus = '';
        this.fallback = '';
        this.messageStatus = '';
        this.change({ chosen: id });
        // A setup need has no messageId (undefined), as a row may not (the cast).
        this.showMessage(/** @type {import('c/kvellRoundUp').Item | null} */ (this.view.chosen)?.messageId ?? null);
    }

    /**
     * D102: Escape puts the chosen item back, nothing chosen, and focus returns to its row.
     * @param {KeyboardEvent} event
     */
    homeKey(event) {
        if (event.key !== 'Escape' || !this.view.chosen) return;
        this.putBack();
    }

    putBack() {
        // Called only with an item chosen: Escape checks, and Close is drawn only beside one.
        const id = /** @type {NonNullable<View['chosen']>} */ (this.view.chosen).id;
        this.change({ chosen: null });
        this.showMessage(null);
        this.focusRow = id;
    }

    /** D113: the message whose card is shown, or null. */
    get messageOpen() {
        return this.cards.find((c) => c.shown)?.id ?? null;
    }

    /**
     * D113, MSG-43: show the card for message `id` (or none), putting away the one shown: To send's
     * card saves or keeps its text and says what it has to (a Send that waited for that text doesn't
     * go, "Not sent: …"); while a Send or Don't send from it waits for its answer the card stays, out
     * of sight, and Today says that answer when it comes (`cardAnswered`).
     * @param {Id | null} id
     */
    showMessage(id) {
        const shown = this.cards.find((c) => c.shown);
        if (shown && shown.id === id) return;
        if (shown) this.putAwayCard(shown);
        if (!id) return;
        this.messageOrder = (this.view.groups.find((g) => g.key === 'messages')?.rows ?? []).map((r) => r.id);
        this.cardCount += 1;
        this.cards = [...this.cards, card(`card-${this.cardCount}`, id, true)];
    }

    /** @param {Card} shown */
    putAwayCard(shown) {
        // The template is this component's shadow root, and data-card marks To send's card, with its putAway (the casts).
        const el = /** @type {(HTMLElement & { putAway(): { status: string, failed?: boolean, waiting: boolean } }) | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`[data-card="${shown.key}"]`));
        const out = el ? el.putAway() : { status: '', waiting: false };
        if (out.status) {
            this.messageStatus = out.status;
            this.messageFailed = out.failed ? out.status : '';
        }
        this.keepWhileWaiting(shown.key, out.waiting);
    }

    /**
     * A card is kept, out of sight, only while a decision sent from it waits for its answer.
     * @param {string} key
     * @param {boolean} waiting
     */
    keepWhileWaiting(key, waiting) {
        this.cards = waiting ? this.cards.map((c) => (c.key === key ? card(c.key, c.id, false) : c)) : this.cards.filter((c) => c.key !== key);
    }

    /**
     * D113: the card shown closed itself (Close, Escape, sent, not to be sent, or gone from the
     * records): nothing is chosen and what happened is said in the column's status line. Focus goes
     * back to its row; once it is sent (or not to be sent) to the next message listed, else the
     * Messages heading.
     * @param {CustomEvent<{ status?: string, failed?: boolean, reason?: string, waiting?: boolean } | null | undefined> & { currentTarget: { dataset: { card: string } } }} event To send's `close`
     */
    cardClosed(event) {
        const key = event.currentTarget.dataset.card;
        const c = this.cards.find((x) => x.key === key);
        if (!c) return;
        const { status = '', failed = false, reason = 'closed', waiting = false } = event.detail ?? {};
        this.messageStatus = status;
        this.messageFailed = failed ? status : '';
        this.keepWhileWaiting(key, waiting);
        if (!c.shown) return;
        const rowId = `message-${c.id}`;
        if (this.view.chosen?.id === rowId) this.change({ chosen: null });
        if (reason === 'sent' || reason === 'discarded') {
            const listed = new Set((this.view.groups.find((g) => g.key === 'messages')?.rows ?? []).map((r) => r.id));
            const after = this.messageOrder.slice(this.messageOrder.indexOf(rowId) + 1).concat(this.messageOrder.slice(0, this.messageOrder.indexOf(rowId)));
            const next = after.find((id) => listed.has(id) && /^message-(?!failed-)/.test(id));
            if (next) this.focusRow = next;
            else this.focusHeading = 'messages';
            return;
        }
        this.focusRow = rowId;
    }

    /**
     * D113: the answer to a decision sent from a card put away: said in Today's status line, and the card goes once nothing waits.
     * @param {CustomEvent<{ status: string, failed?: boolean, waiting: boolean }> & { currentTarget: { dataset: { card: string } } }} event To send's answer
     */
    cardAnswered(event) {
        const c = this.cards.find((x) => x.key === event.currentTarget.dataset.card);
        if (!c || c.shown) return;
        this.messageStatus = event.detail.status;
        this.messageFailed = event.detail.failed ? event.detail.status : '';
        if (!event.detail.waiting) this.keepWhileWaiting(c.key, false);
    }

    /**
     * The message card's changes go to the frame, as To send's do (D113).
     * @param {CustomEvent<{ change: unknown }>} event
     */
    passSave(event) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    /** @param {CustomEvent} event */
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
     * screen, a teacher's week), open the day (with Assign cover for a stretch), or,
     * on a phone, open a message waiting to review and send it here (D113).
     * @param {{ currentTarget: { dataset: { action?: string, screen?: string, requestId?: Id, roomId?: Id, ageGroupId?: Id, messageId?: Id, teacherId?: Id, start?: string, end?: string } } }} event
     *   an action's button, its data-* (each only when the action has it)
     */
    act(event) {
        const { action, screen, requestId, roomId, ageGroupId, messageId, teacherId, start, end } = event.currentTarget.dataset;
        if (action === 'review') {
            this.chooseItem(`message-${messageId}`);
            return;
        }
        // SHOW-161 (D163): on a phone, the stand-in opens (or closes) under the row of someone out all day.
        if (action === 'stand-in') {
            this.standInRow = this.standInRow === `out-${teacherId}` ? null : `out-${teacherId}`;
            return;
        }
        if (screen) {
            /** @type {{ screen: string, requestId?: Id, messageId?: Id, roomId?: Id, ageGroupId?: Id, teacherId?: Id }} */
            const detail = { screen };
            if (requestId) detail.requestId = requestId;
            if (messageId) detail.messageId = messageId;
            if (roomId) detail.roomId = roomId;
            if (ageGroupId) detail.ageGroupId = ageGroupId;
            if (teacherId) detail.teacherId = teacherId;
            this.dispatchEvent(new CustomEvent('navigate', { detail }));
            return;
        }
        /** @type {{ date: DateText | undefined, roomId?: Id, start?: string, end?: string }} */
        const detail = { date: this.input.today };
        if (roomId) detail.roomId = roomId;
        if (start) Object.assign(detail, { start, end });
        this.dispatchEvent(new CustomEvent('openday', { detail }));
    }

    /** MSG-48: Write a message, in To send's panel. */
    writeMessage() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'tosend', write: true } }));
    }

    connectedCallback() {
        window.addEventListener('afterprint', this.afterPrint);
        // ACT-2: drawn again once the rules are back after a stop (heldDay said so meanwhile).
        this.stopRulesBack = onRulesBack(() => this.change({}));
    }

    disconnectedCallback() {
        window.removeEventListener('afterprint', this.afterPrint);
        this.stopRulesBack?.();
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
            // A wide screen's row is a button; a phone's row is still, so its first action takes focus.
            // The template is this component's shadow root, and both are buttons (the casts).
            /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`button.kv-row[data-id="${id}"]`) ?? /** @type {ShadowRoot} */ (this.template).querySelector(`[data-item="${id}"] .row-actions button`))?.focus();
        }
        if (this.focusHeading) {
            const key = this.focusHeading;
            this.focusHeading = null;
            // '*': Today's first heading, once Set up Kvell has gone (SETUP-106); a group no longer drawn
            // (its last message sent, SHOW-157) gives focus to the first heading, or to "Nothing needs you right now."
            const first = '[data-heading], [data-note="all-clear"]';
            // The template is this component's shadow root, and each is an element that takes focus (the casts).
            /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(key === '*' ? first : `[data-heading="${key}"]`) ?? /** @type {ShadowRoot} */ (this.template).querySelector(first))?.focus();
        }
        if (!this.toPrint) return;
        this.toPrint = false;
        window.print();
    }
}

/**
 * D113: a message's card as Today draws it: shown, or kept out of sight while its answer is waited for.
 * @param {string} key
 * @param {Id} id
 * @param {boolean} shown
 */
function card(key, id, shown) {
    return { key, id, shown, panel: shown ? 'message' : 'message-settling', className: shown ? 'card-shown' : 'card-settling' };
}

/**
 * A mailto: link with no address (the admin chooses who it goes to), its subject and body encoded, lines ending CRLF (RFC 6068).
 * @param {string} subject
 * @param {string} body
 * @returns {string}
 */
export function mailtoLink(subject, body) {
    return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(String(body).replace(/\n/g, '\r\n'))}`;
}

/**
 * An sms: link with no number (the admin chooses who it goes to) and its body encoded; "?&body=" opens on both iPhone and Android.
 * @param {string} body
 * @returns {string}
 */
export function smsLink(body) {
    return `sms:?&body=${encodeURIComponent(body)}`;
}

/**
 * The round-up as the home draws it: a mark only on Coverage rows, where it means under or covered
 * (D55, D62), never an empty square on a request or setup line; and an action that only goes to
 * another screen or the grid is a link, the main action staying a button (buttons do things, links
 * go places).
 * @param {ReturnType<typeof roundUp>} view
 */
function homeView(view) {
    /** @type {(a: HomeAction) => boolean} */
    const link = (a) => !a.primary && Boolean(a.screen || a.key === 'grid');
    // In a narrow window the chosen item's actions sit under its row; a message's card is in the actions column instead (D113).
    // SHOW-157 (D155): a group with nothing in it isn't drawn.
    const groups = view.groups.filter((g) => g.hasRows).map((g) => ({
        ...g,
        rows: g.rows.map((r) => ({
            ...r,
            hasMark: g.key === 'coverage',
            inlineShown: r.isChosen && !r.messageId,
            // SHOW-161: someone out the whole day, chosen: who could be put in their place opens right under their row, in the middle's width.
            standInShown: r.isChosen && Boolean(r.standIn),
            standInKey: `stand-in-${r.id}`,
            phoneActions: phoneActions(r, link)
        }))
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
 * @param {ReturnType<typeof roundUp>['groups'][number]['rows'][number]} row
 * @param {(a: HomeAction) => boolean} link
 */
function phoneActions(row, link) {
    // SHOW-161 (D163): someone out the whole day: their stand-in, opened under the row.
    const actions = row.standIn ? [...row.actions, { key: 'stand-in', label: 'In their place', teacherId: row.standIn.teacherId }] : row.actions;
    return actions.map((a) => ({
        ...a,
        className: link(a) || a.screen ? 'kv-link kv-link_forward kv-focus' : 'kv-button kv-button_secondary kv-focus full-width',
        ariaLabel: `${a.label}, ${row.title}`
    }));
}

/**
 * The phone's order (SHOW-69): today's coverage, then the messages, then time-off requests, then who
 * is out today (SHOW-145); only the groups with something in them (SHOW-157).
 * @template {{ key: string }} G
 * @param {G[]} groups
 * @returns {G[]}
 */
function phoneBlocks(groups) {
    const coverage = groups.filter((g) => g.key === 'coverage');
    const messages = groups.filter((g) => g.key === 'messages');
    const rest = groups.filter((g) => !['coverage', 'messages', 'out'].includes(g.key));
    return [...coverage, ...messages, ...rest, ...groups.filter((g) => g.key === 'out')];
}

