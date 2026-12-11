import { LightningElement, api } from 'lwc';
import { word, count } from 'c/kvellWords';
import { NOT_ASKING, ask, escapeKeeps } from 'c/kvellAskFirst';

let tokens = 0; // each removal's own token, so only the answer to it settles it

/**
 * Remove this location (SETUP-103): offered only while the location shown is empty, or was opened
 * from a Kvell file and not changed since (FILE-10), and there is another to go to, and asked first. On Setup's center section and the first setup.
 *
 * Inputs: `data`, `locations` (every one the admin can open; `removable`: opened from a file), `saved` { token, ok, error }.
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
        return Boolean(center?.id) && (this.locations ?? []).length > 1 && (this.copy || (!rooms?.length && !teachers?.length && !requests?.length));
    }

    /** Opened here from a Kvell file, and not changed since (FILE-10): removed with everything in it. */
    get copy() {
        return Boolean((this.locations ?? []).find((l) => l.id === this.data?.center?.id)?.removable);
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
        const { rooms = [], teachers = [], center, words } = this.data;
        const { id, name } = center;
        this.asking = ask(id, this.copy
            ? `Remove ${name} and everything in it, with its ${count(rooms.length, 'room', words)} and ${count(teachers.length, 'teacher', words)}? It was opened from a Kvell file, and the file isn't removed. This can't be undone.`
            : `Remove ${name}, everything set up there and its history? This can't be undone.`);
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
