import { LightningElement, api } from 'lwc';
import { word } from 'c/kvellWords';

let tokens = 0;
const NOTES = { overseer: 'Kvell overseer', owner: 'Owner', other: 'Through Salesforce', gone: 'Not a Kvell admin any more' };
const FIXED = ['overseer', 'other']; // who open it whatever is chosen

/**
 * Setup's "Who can open this location" (SETUP-100, SETUP-101), for the location shown. An overseer
 * changes it, each change saved at once, but opening it to every Kvell admin, which takes a press of a
 * button saying so (SETUP-102); anyone else only reads it. Salesforce enforces both.
 *
 * Inputs: `access` (as KvellAccess.whoCanOpen answers: { everyone, canChange, more, people }, or
 * { error }, or none while it is read), `words`, `saved` { token, ok, error }.
 * Events: `needaccess` as it opens; `save` { change } with { type: 'whoOpens', everyone } or
 * { ..., add } or { ..., remove }, a person being { id, name }.
 */
export default class KvellWhoOpens extends LightningElement {
    @api access;
    @api words;
    status = '';
    refused = '';
    asking = false; // opening it to every Kvell admin, chosen and not yet pressed
    waiting = {}; // what each change sent and not yet answered makes it: { token: { everyone } or { id, opens } }
    _saved;

    connectedCallback() {
        this.dispatchEvent(new CustomEvent('needaccess'));
    }

    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (!value || !(value.token in this.waiting)) return;
        const { [value.token]: answered, ...rest } = this.waiting; // eslint-disable-line no-unused-vars
        this.waiting = rest;
        if (!value.ok) this.refused = value.error;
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
        return Object.values(this.waiting).reduce((now, w) => w.everyone ?? now, this.access.everyone);
    }

    /** The choice as it stands, the one being asked about included. */
    get everyoneMarked() {
        return this.everyone || this.asking;
    }

    get chosenMarked() {
        return !this.everyoneMarked;
    }

    get choosing() {
        return this.access.canChange && !this.everyone;
    }

    get everyoneLabel() {
        return 'Every Kvell admin';
    }

    get chosenLabel() {
        return 'Only the people chosen';
    }

    get openLabel() {
        return `Open this ${word('location', this.words)} to every Kvell admin`;
    }

    get openText() {
        return `They could then see and change everything here, ${word('absence', this.words)} ${word('reasons', this.words)} too. Undo can't take it back.`;
    }

    get whoLabel() {
        return this.everyone ? this.everyoneLabel : this.chosenLabel;
    }

    get people() {
        const { everyone } = this;
        const asked = Object.fromEntries(Object.values(this.waiting).filter((w) => w.id).map((w) => [w.id, w.opens]));
        return this.access.people
            .map((p) => {
                const fixed = FIXED.includes(p.how);
                return { id: p.id, name: p.name, fixed, note: NOTES[p.how] ?? '', opens: fixed || (asked[p.id] ?? Boolean(p.how)), gone: p.how === 'gone', can: p.opens };
            })
            .filter((p) => this.choosing || (!p.gone && (p.can || (everyone && !this.access.everyone))));
    }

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

    /** The button pressed is going, so focus goes to the choice it leaves. */
    focusOn(value) {
        this.template.querySelector(`input[value="${value}"]`).focus();
    }

    choosePerson(event) {
        const { id } = event.target.dataset;
        const { name } = this.access.people.find((p) => p.id === id);
        const opens = event.target.checked;
        this.send(opens ? { add: { id, name } } : { remove: { id, name } }, { id, opens });
    }

    send(what, makes) {
        const token = `who-${++tokens}`;
        this.waiting = { ...this.waiting, [token]: makes };
        this.refused = '';
        this.status = 'Saving…';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'whoOpens', ...what, token } } }));
    }
}
