import { LightningElement, api } from 'lwc';
import { word } from 'c/kvellWords';
import { NOT_ASKING, ask, escapeKeeps } from 'c/kvellAskFirst';

let tokens = 0; // each removal's own token, so only the answer to it settles it

/**
 * Remove this location (SETUP-103): offered only while the location shown is empty and there is
 * another to go to, and asked first. On Setup's center section and the first setup.
 *
 * Inputs: `data`, `locations` (every one the admin can open), `saved` { token, ok, error }.
 * Events: `removelocation` { token }, which whatever holds the records hears wherever this is shown.
 */
export default class KvellRemoveLocation extends LightningElement {
    @api data;
    @api locations = [];
    asking = NOT_ASKING;
    token = null; // the removal sent, waiting for its answer
    focusAfter = null;
    _saved;

    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (!value?.token || value.token !== this.token) return;
        this.token = null; // refused, and said in the frame: one that went takes this screen with it
        this.keep();
    }

    get offered() {
        const { center, rooms, teachers, requests } = this.data ?? {};
        return Boolean(center?.id) && (this.locations ?? []).length > 1 && !rooms?.length && !teachers?.length && !requests?.length;
    }

    get label() {
        return `Remove this ${word('location', this.data?.words)}`;
    }

    get question() {
        return this.asking?.question;
    }

    get yes() {
        return `Yes, remove ${this.data?.center?.name}`;
    }

    get expanded() {
        return String(Boolean(this.asking));
    }

    get sent() {
        return this.token !== null;
    }

    start() {
        const { id, name } = this.data.center;
        this.asking = ask(id, `Remove ${name}? Everything set up there goes with it, its history too. Undo can't bring it back.`);
        this.focusAfter = '[data-action="keep-location"]';
    }

    keep() {
        this.asking = NOT_ASKING;
        this.focusAfter = '[data-action="remove-location"]';
    }

    keys(event) {
        if (!this.sent && escapeKeeps(event)) this.keep();
    }

    remove() {
        if (this.sent) return;
        this.token = `remove-location-${++tokens}`;
        this.dispatchEvent(new CustomEvent('removelocation', { bubbles: true, composed: true, detail: { token: this.token } }));
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        if (target) target.focus();
    }
}
