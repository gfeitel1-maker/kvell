// @ts-check
/** @import { Id } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { word } from 'c/kvellWords';

/** @type {number} */
let tokens = 0;
/** @type {Readonly<Record<string, string>>} */
const NOTES = { overseer: 'Kvell overseer', owner: 'Owner', other: 'Through Salesforce', gone: 'No longer a Kvell admin' };
/** @type {readonly (string | null | undefined)[]} */
const FIXED = ['overseer', 'other']; // who open it whatever is chosen
/** What a refusal with no words of its own says (as the frame says one it can't name). */
const NOT_SAVED = "That change wasn't saved.";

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
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id: Id, name: string, opens?: boolean, how?: string | null }} Person a person as whoCanOpen answers: `how` they open it ('overseer', 'owner', 'chosen', 'gone', 'other'), or null
 * @typedef {{ everyone: boolean, canChange: boolean, more?: boolean, people: Person[], error?: undefined }} Ready
 * @typedef {Ready | { error: string, people?: undefined, everyone?: undefined, canChange?: undefined, more?: undefined }} Access
 * @typedef {{ everyone: boolean, id?: undefined, opens?: undefined } | { id: Id, opens: boolean, everyone?: undefined }} Makes what a change waiting makes it
 * @typedef {{ token: string, ok: boolean, error?: string }} Saved
 */
export default class KvellWhoOpens extends LightningElement {
    /** @type {Access | undefined} */
    @api access;
    /** @type {Record<string, string> | undefined} */
    @api words;
    status = '';
    refused = '';
    asking = false; // opening it to every Kvell admin, chosen and not yet pressed
    /** @type {Record<string, Makes>} */
    waiting = {}; // what each change sent and not yet answered makes it: { token: { everyone } or { id, opens } }
    /** @type {Saved | undefined} */
    _saved;

    connectedCallback() {
        this.dispatchEvent(new CustomEvent('needaccess'));
    }

    @api
    get saved() {
        return this._saved;
    }
    /** @param {Saved | undefined} value */
    set saved(value) {
        this._saved = value;
        if (!value || !(value.token in this.waiting)) return;
        const { [value.token]: answered, ...rest } = this.waiting; // eslint-disable-line no-unused-vars
        this.waiting = rest;
        // SETUP-101: a refusal is always said. One with no words of its own keeps an earlier refusal's
        // words, or says the change wasn't saved, which is true of every refusal.
        if (!value.ok) this.refused = value.error || this.refused || NOT_SAVED;
        this.status = Object.keys(rest).length ? 'Saving…' : value.ok && !this.refused ? 'Saved.' : '';
    }

    get isReady() {
        return Boolean(this.access?.people);
    }

    get isLoading() {
        return !this.access;
    }

    get problem() {
        return this.refused || this.access?.error || '';
    }

    get title() {
        return `Who can open this ${word('location', this.words)}`;
    }

    get everyone() {
        // Drawn only inside isReady, so access is the list read.
        return Object.values(this.waiting).reduce((now, w) => w.everyone ?? now, /** @type {Ready} */ (this.access).everyone);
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
        return /** @type {Ready} */ (this.access).canChange && !this.everyone;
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
        return /** @type {Ready} */ (this.access).people
            // A person with no `how` has no note: NOTES has no entry for null or undefined.
            .map((p) => {
                const fixed = FIXED.includes(p.how);
                return { id: p.id, name: p.name, fixed, note: NOTES[/** @type {string} */ (p.how)] ?? '', opens: fixed || (asked[p.id] ?? Boolean(p.how)), gone: p.how === 'gone', can: p.opens };
            })
            .filter((p) => this.choosing || (!p.gone && (p.can || (everyone && !/** @type {Ready} */ (this.access).everyone))));
    }

    /** @param {{ target: { value: string } }} event one of the two choices */
    chooseWho(event) {
        const everyone = event.target.value === 'everyone';
        this.asking = everyone && !this.everyone;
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

    /**
     * The button pressed is going, so focus goes to the choice it leaves.
     * @param {string} value
     */
    focusOn(value) {
        // Asking only comes from the two choices, so they are drawn.
        /** @type {HTMLInputElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`input[value="${value}"]`)).focus();
    }

    /** @param {{ target: { dataset: { id: Id }, checked: boolean } }} event a person's box (data-id) */
    choosePerson(event) {
        const { id } = event.target.dataset;
        // Every box is drawn from the people read (inside isReady), so the person is there.
        const { name } = /** @type {Person} */ (/** @type {Ready} */ (this.access).people.find((p) => p.id === id));
        const opens = event.target.checked;
        this.send(opens ? { add: { id, name } } : { remove: { id, name } }, { id, opens });
    }

    /**
     * @param {object} what
     * @param {Makes} makes
     */
    send(what, makes) {
        const token = `who-${++tokens}`;
        this.waiting = { ...this.waiting, [token]: makes };
        this.refused = '';
        this.status = 'Saving…';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'whoOpens', ...what, token } } }));
    }
}
