// @ts-check
/** @import { Records, Id, DateText } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { roundUp, emptyView, sickReason, startPlace } from 'c/kvellRoundUp';
import { planText } from 'c/kvellPrintDay';
import { word, Word } from 'c/kvellWords';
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
 * Today, the short start place (D207, SHOW-630): pictures and numbers, never a place to do work. Under
 * the frame's heading card (wider than 900px, D151): the three counts with arrows to where each is dealt
 * with (SHOW-634) and who is out today as square marks with initials (SHOW-632); one square per room,
 * grouped by age as Coverage's board groups them, striped when short from now on (SHOW-631); a bar per
 * school day ahead (SHOW-635); then Record absence and Today's plan in one quiet row (SHOW-636). A mark
 * chosen opens that person's pop-up over Today (SHOW-633), with their week a link away and, for someone
 * out the whole day, who is in their place or could be (SHOW-161). Everything shown is worked out by the
 * round-up (kvellRoundUp's roundUp and startPlace) from the rules' plans; nothing is counted here.
 * Today's plan is All rooms or Daily summary, to print, email or text (D111): Email and Text open the
 * admin's own apps with the plan filled in; Kvell sends nothing.
 *
 * Inputs: `data` (the rules input with its `range`), `today`, `now` (the center's clock, "09:30", or null),
 * `phone`, `framed`, `saved` (the answer to a change sent with a token, for the stand-in), `locations`.
 * Events: `openday` { date, roomId?, start?, end? }: a room square opens Coverage on today at that room,
 * with its pop-up at its first gap still to come (start, end) when it is short; a day ahead or the next
 * open day opens that day. `navigate` { screen, teacherId?, recordAbsence? }: a count opens its screen;
 * a person's week opens `teacher`; Record absence opens Time off with `recordAbsence` { date, reason }.
 * `save` { change }: the stand-in's changes, passed on.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ data: Records | undefined, today: DateText | undefined, now: string | null }} Input
 * @typedef {{ subject: string, text: string }} PlanWords
 * @typedef {{ data: Records | undefined, today: DateText | undefined, which: string, words: PlanWords | null }} KeptPlan
 * @typedef {ReturnType<typeof startPlace>} Start
 */
export default class KvellHome extends LightningElement {
    /** @type {ReturnType<typeof roundUp>} */
    view = emptyView();
    /** @type {Start} */
    start = emptyStart();
    /** @type {Input} */
    input = { data: undefined, today: undefined, now: null };
    @api phone = false;
    @api framed = false; // D151: the frame's heading card heads the page (SHOW-630)
    /** @type {unknown} passed on to the stand-in, which reads it */
    @api saved;
    /** @type {unknown[]} */
    @api locations = []; // every location the admin can open (the frame passes it to every screen)
    planStatus = '';
    planFailed = ''; // the plan's status while it says a failure (SHOW-190)
    fallback = '';
    printing = false; // the daily plan is drawn, to print once it has rendered
    /** @type {string | null} */
    planChoice = null; // which plan, as chosen (SETUP-94); null is the default: All rooms
    /** @type {{ last: KeptPlan | null }} */
    planKept = { last: null }; // the plan's text, kept while the records, the day and the choice stay the same
    toPrint = false;
    /** @type {Id | null} */
    personId = null; // SHOW-633: the person whose pop-up is open
    /** @type {string | null} */
    focusAfter = null; // what takes focus once drawn: 'person' (the pop-up's title) or a mark's teacher id
    dialogSaid = false; // SHOW-633: whether the frame was last told a person's pop-up is open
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

    /** The center's clock ("09:30"), so a room short only earlier today is calm (SHOW-631). */
    @api
    get now() {
        return this.input.now;
    }
    /** @param {string | null | undefined} value */
    set now(value) {
        // Only the minute matters; drawn again only when it changes.
        if ((value ?? null) !== this.input.now) this.change({ now: value ?? null });
    }

    /** @param {Partial<Input>} changes */
    change(changes) {
        this.input = { ...this.input, ...changes };
        const { data, today, now } = this.input;
        this.view = roundUp({ data, today });
        this.start = data && today ? startPlace({ data, today, now, view: this.view }) : emptyStart();
    }

    get words() {
        return this.input.data?.words;
    }

    /** SHOW-632: "out today", in the center's words. */
    get outWords() {
        return `${word('absent', this.words)} today`;
    }

    /** SHOW-631: the rooms' card, named for a screen reader. */
    get roomsName() {
        return Word('rooms', this.words);
    }

    /** SHOW-6: an open day with no rooms says so. */
    get noRoomsText() {
        return `No ${word('rooms', this.words)} open today`;
    }

    /** SHOW-636: Record absence, in the center's words. */
    get recordLabel() {
        return `Record ${word('absence', this.words)}`;
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    get homeClass() {
        return `home kv-enter${this.framed ? ' home_framed' : ''}${this.phone ? ' home_phone' : ''}`;
    }

    /**
     * SHOW-634: a count opens the screen where it is dealt with.
     * @param {{ currentTarget: { dataset: { screen: string } } }} event a count (data-screen)
     */
    goCount(event) {
        const { screen } = event.currentTarget.dataset;
        if (screen === 'day') this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.input.today } }));
        else this.dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));
    }

    /**
     * SHOW-631: a room's square opens Coverage on today at that room, its pop-up at the first gap still to come.
     * @param {{ currentTarget: { dataset: { roomId: Id, start?: string, end?: string } } }} event a square
     */
    openRoom(event) {
        const { roomId, start, end } = event.currentTarget.dataset;
        /** @type {{ date: DateText | undefined, roomId: Id, start?: string, end?: string }} */
        const detail = { date: this.input.today, roomId };
        if (start && end) Object.assign(detail, { start, end });
        this.dispatchEvent(new CustomEvent('openday', { detail }));
    }

    /**
     * SHOW-635: a day ahead opens on Coverage.
     * @param {{ currentTarget: { dataset: { date: DateText } } }} event a day's bar (data-date)
     */
    openDate(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }

    /** D104: on a closed day, the next day the center opens, said as the link's words promise. */
    get nextOpenDay() {
        return this.view.nextOpenDay;
    }

    /** D104: the next open day opens in Coverage. */
    openNextDay() {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.view.nextOpenDay } }));
    }

    // ---------- SHOW-633: a person's pop-up ----------

    /** The person whose pop-up is open, while they are still out today. */
    get person() {
        const found = this.start.out.find((p) => p.teacherId === this.personId);
        return found ? { ...found, closeLabel: `Close ${found.name}` } : null;
    }

    /** @param {{ currentTarget: { dataset: { teacherId: Id } } }} event a mark (data-teacher-id) */
    openPerson(event) {
        this.personId = event.currentTarget.dataset.teacherId;
        this.focusAfter = 'person';
    }

    closePerson() {
        const id = this.personId;
        this.personId = null;
        this.focusAfter = id;
    }

    /** @param {KeyboardEvent} event */
    personKey(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.closePerson();
    }

    /** SHOW-633: their week, a link away. */
    openWeek() {
        const teacherId = this.personId;
        this.personId = null;
        // Leaving Today: the frame is told now, as Today won't be drawn again to tell it.
        this.dialogSaid = false;
        this.dispatchEvent(new CustomEvent('popup', { detail: { open: false, lost: false } }));
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teacher', teacherId } }));
    }

    /**
     * The stand-in's changes go to the frame, as every screen's do.
     * @param {CustomEvent<{ change: unknown }>} event
     */
    passSave(event) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    /**
     * SHOW-70: after a phone's room sheet closes, focus goes back to that room's square; false when it isn't drawn.
     * @param {Id} roomId
     * @returns {boolean}
     */
    @api
    focusAssign(roomId) {
        // The template is this component's shadow root, and a square is a button (the casts).
        const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`.square[data-room-id="${roomId}"]`));
        target?.focus();
        return Boolean(target);
    }

    // ---------- SHOW-636: Record absence and Today's plan ----------

    /**
     * Record absence opens Time off's Record absence dated today with focus on its teacher field
     * (SHOW-92), the center's own "Sick" reason handed on when its list has one (never shown, D25).
     */
    recordAbsence() {
        const recordAbsence = { date: this.input.today, reason: sickReason(/** @type {Records} */ (this.input.data)) };
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', recordAbsence } }));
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

    /** SHOW-190: a status line saying a failure is in the warning's look, never small grey words; only while it still says it. */
    get planStatusClass() {
        return `${this.planFailed && this.planFailed === this.planStatus ? 'kv-status kv-warning' : 'kv-status kv-label'} hint`;
    }

    /** D104: a closed day has nothing to print, email or text, so Today's plan says that instead of its choices. */
    get planOffered() {
        return !this.view.nothingToPrint;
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
     * browser's print once it has rendered. Today's own parts are hidden on paper; the plan is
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
        // The template is this component's shadow root, and each is an element that takes focus (the casts).
        const root = /** @type {ShadowRoot} */ (this.template);
        // SHOW-633: a person no longer out (a reload) takes their pop-up with them; focus goes back to their mark.
        if (this.personId && !this.person) this.closePerson();
        const open = Boolean(this.person);
        // A modal pop-up: the rest of Today out of reach of the keyboard and screen readers, and the frame told,
        // so it does the same for everything around Today, as it does for the room's pop-up (D187).
        for (const part of root.querySelectorAll('.home > *:not(.scrim):not(.popup)')) /** @type {HTMLElement} */ (part).inert = open;
        let lost = false;
        if (this.focusAfter) {
            const to = this.focusAfter;
            this.focusAfter = null;
            const target = /** @type {HTMLElement | null} */ (to === 'person' ? root.querySelector('[data-person-title]') : root.querySelector(`.who[data-teacher-id="${to}"]`));
            target?.focus();
            // Their mark gone too: the frame puts focus on Today's title.
            lost = !target;
        }
        if (open !== this.dialogSaid || lost) {
            this.dialogSaid = open;
            this.dispatchEvent(new CustomEvent('popup', { detail: { open, lost } }));
        }
        if (!this.toPrint) return;
        this.toPrint = false;
        window.print();
    }
}

/**
 * Today before its records: nothing drawn.
 * @returns {Start}
 */
function emptyStart() {
    return { open: false, groups: [], out: [], counts: [], days: [], hasOut: false, noRooms: false };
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

