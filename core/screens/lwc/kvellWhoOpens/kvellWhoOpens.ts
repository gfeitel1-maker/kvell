import { LightningElement, api } from 'lwc';
import { word } from 'c/kvellWords';
import { PART } from 'c/kvellPart';
import type { Id } from 'kvell/types';

let tokens = 0;
/** Each way of opening, said; 'other' (the part's own settings) in the part's words (SHOW-800). */
const NOTES: Readonly<Record<string, string>> = { overseer: 'Kvell overseer', owner: 'Owner', other: PART.otherAccess, gone: 'No longer a Kvell admin' };
const FIXED: readonly (string | null | undefined)[] = ['overseer', 'other']; // who open it whatever is chosen
/** What a refusal with no words of its own says (as the frame says one it can't name). */
const NOT_SAVED = "That change wasn't saved.";

/** A change, said as what it does: "Letting Jordan Example open it". */
function whatItDoes(makes: Makes): string {
    if (makes.id) return makes.opens ? `Letting ${makes.name} open it` : `Stopping ${makes.name} opening it`;
    return makes.everyone ? 'Opening it to every Kvell admin' : 'Letting only the people chosen open it';
}

/** a person as whoCanOpen answers: `how` they open it ('overseer', 'owner', 'chosen', 'gone', 'other'), or null */
export type Person = { id: Id, name: string, opens?: boolean, how?: string | null };

export type Ready = { everyone: boolean, canChange: boolean, more?: boolean, people: Person[], error?: undefined };

export type Access = Ready | { error: string, people?: undefined, everyone?: undefined, canChange?: undefined, more?: undefined };

/** what a change waiting makes it */
export type Makes = { everyone: boolean, id?: undefined, opens?: undefined, name?: undefined } | { id: Id, opens: boolean, name: string, everyone?: undefined };

export type Saved = { token: string, ok: boolean, error?: string };

/** a change answered, alone or with others waiting: what it was, in words, and the refusal's own */
export type Answered = { what: string, ok: boolean, words: string };

/**
 * Setup's "Who can open this location" (SETUP-100, SETUP-101), for the location shown. An overseer
 * changes it, each change saved at once, but opening it to every Kvell admin, which takes a press of a
 * button saying so (SETUP-102); anyone else only reads it. Salesforce enforces both.
 *
 * Inputs: `access` (as KvellAccess.whoCanOpen answers: { everyone, canChange, more, people }, or
 * { error }, or none while it is read), `words`, `saved` { token, ok, error }.
 * Events: `needaccess` as it opens; `save` { change } with { type: 'whoOpens', everyone } or
 * { ..., add } or { ..., remove }, a person being { id, name }.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellWhoOpens extends LightningElement {
    @api access: Access | undefined;
    @api words: Record<string, string> | undefined;
    answered: Answered[] = []; // the changes answered since the admin last changed it with nothing waiting (SETUP-101)
    asking = false; // opening it to every Kvell admin, chosen and not yet pressed
    focusAsk = false; // the question just asked: its yes takes focus once drawn
    waiting: Record<string, Makes> = {}; // what each change sent and not yet answered makes it: { token: { everyone } or { id, opens, name } }
    _saved: Saved | undefined;

    connectedCallback() {
        this.dispatchEvent(new CustomEvent('needaccess'));
    }

    @api
    get saved() {
        return this._saved;
    }
    set saved(value: Saved | undefined) {
        this._saved = value;
        if (!value || !(value.token in this.waiting)) return;
        const { [value.token]: makes, ...rest } = this.waiting;
        this.waiting = rest;
        this.answered = [...this.answered, { what: whatItDoes(makes), ok: value.ok, words: value.ok ? '' : value.error || '' }];
    }

    /**
     * SETUP-101: what happened, said true of each change. One change alone: its refusal's own words, or
     * with none "That change wasn't saved."; then "Saved." once it is. Several sent together: each refusal
     * named by what it was ("Letting Jordan Example open it wasn't saved."), its own words after it, and,
     * once none is waiting, what did save named too, so a refusal never reads as true of all of them.
     */
    get refusals() {
        const refused = this.answered.filter((a) => !a.ok);
        if (this.answered.length === 1 && refused.length && !Object.keys(this.waiting).length) return [refused[0].words || NOT_SAVED];
        return refused.map((a) => (a.words ? `${a.what}: ${a.words}` : `${a.what} wasn't saved.`));
    }

    get status() {
        if (Object.keys(this.waiting).length) return 'Saving…';
        const saved = this.answered.filter((a) => a.ok);
        if (!saved.length) return '';
        return saved.length === this.answered.length ? 'Saved.' : saved.map((a) => `${a.what} was saved.`).join(' ');
    }

    get isReady() {
        return Boolean(this.access?.people);
    }

    get isLoading() {
        return !this.access;
    }

    /** What was refused and, beside it, a list that couldn't be read: both said, never one for the other (SETUP-101). */
    get problem() {
        return [...this.refusals, this.access?.error].filter(Boolean).join(' ');
    }

    get title() {
        return `Who can open this ${word('location', this.words)}`;
    }

    get everyone() {
        // Drawn only inside isReady, so access is the list read.
        return Object.values(this.waiting).reduce((now, w) => w.everyone ?? now, (this.access as Ready).everyone);
    }

    /** The choice as it stands, the one being asked about included. */
    get everyoneMarked() {
        return this.everyone || this.asking;
    }

    get chosenMarked() {
        return !this.everyoneMarked;
    }

    get choosing() {
        // Drawn only inside isReady, so access is the list read.
        return (this.access as Ready).canChange && !this.everyone;
    }

    get everyoneLabel() {
        return 'Every Kvell admin';
    }

    get chosenLabel() {
        return 'Only the people chosen';
    }

    get openLabel() {
        return 'Open to every Kvell admin';
    }

    get openQuestion() {
        return 'Open to every Kvell admin?';
    }

    get openText() {
        return `They'll be able to see and change everything here, including ${word('absence', this.words)} ${word('reasons', this.words)}.`;
    }

    get whoLabel() {
        return this.everyone ? this.everyoneLabel : this.chosenLabel;
    }

    get people() {
        const { everyone } = this;
        const asked = Object.fromEntries(Object.values(this.waiting).filter((w) => w.id).map((w) => [w.id, w.opens]));
        // Drawn only inside isReady, so access is the list read.
        return (this.access as Ready).people
            // A person with no `how` has no note: NOTES has no entry for null or undefined.
            .map((p) => {
                const fixed = FIXED.includes(p.how);
                return { id: p.id, name: p.name, fixed, note: NOTES[(p.how as string)] ?? '', opens: fixed || (asked[p.id] ?? Boolean(p.how)), gone: p.how === 'gone', can: p.opens };
            })
            .filter((p) => this.choosing || (!p.gone && (p.can || (everyone && !(this.access as Ready).everyone))));
    }

    /**
     * @param event one of the two choices
     */
    chooseWho(event: { target: { value: string } }) {
        const everyone = event.target.value === 'everyone';
        this.asking = everyone && !this.everyone;
        // SHOW-181: asking puts focus on the question's yes, as every question box does.
        this.focusAsk = this.asking;
        if (!everyone && this.everyone) this.send({ everyone }, { everyone });
    }

    openToEveryone() {
        this.asking = false;
        this.focusOn('everyone');
        this.send({ everyone: true }, { everyone: true });
    }

    keepLimited() {
        this.asking = false;
        this.focusOn('chosen');
    }

    /** Escape in the question keeps things as they are, as Keep does (SHOW-181). */
    askKey(event: KeyboardEvent) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.keepLimited();
    }

    renderedCallback() {
        if (!this.focusAsk) return;
        this.focusAsk = false;
        // Drawn with asking (the cast).
        ((this.template as ShadowRoot).querySelector('[data-action="open-to-everyone"]') as HTMLElement).focus();
    }

    /** The button pressed is going, so focus goes to the choice it leaves. */
    focusOn(value: string) {
        // Asking only comes from the two choices, so they are drawn.
        ((this.template as ShadowRoot).querySelector(`input[value="${value}"]`) as HTMLInputElement).focus();
    }

    /**
     * @param event a person's box (data-id)
     */
    choosePerson(event: { target: { dataset: { id: Id }, checked: boolean } }) {
        const { id } = event.target.dataset;
        // Every box is drawn from the people read (inside isReady), so the person is there.
        const { name } = (this.access as Ready).people.find((p) => p.id === id) as Person;
        const opens = event.target.checked;
        this.send(opens ? { add: { id, name } } : { remove: { id, name } }, { id, opens, name });
    }

    send(what: object, makes: Makes) {
        const token = `who-${++tokens}`;
        // A change made with nothing waiting starts afresh; one made while others wait is said with them.
        if (!Object.keys(this.waiting).length) this.answered = [];
        this.waiting = { ...this.waiting, [token]: makes };
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'whoOpens', ...what, token } } }));
    }
}
