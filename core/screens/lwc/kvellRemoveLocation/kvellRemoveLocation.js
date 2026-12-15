// @ts-check
/** @import { Records, Center, Id } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { word, count } from 'c/kvellWords';
import { NOT_ASKING, ask, escapeKeeps } from 'c/kvellAskFirst';

let tokens = 0; // each removal's own token, so only the answer to it settles it

/**
 * Remove this location (SETUP-103): offered only while the location shown is empty, or was opened
 * from a Kvell file and not changed since (FILE-10), and there is another to go to, and asked first. On Setup's center section.
 *
 * Inputs: `data`, `locations` (every one the admin can open; `removable`: opened from a file), `saved` { token, ok, error }.
 * Events: `removelocation` { token }, which whatever holds the records hears wherever this is shown.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id: Id, name?: string, removable?: boolean }} LocationChoice one the admin can open
 * @typedef {{ token?: string, ok?: boolean, error?: string }} Saved the answer to a removal sent
 */
export default class KvellRemoveLocation extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {LocationChoice[]} */
    @api locations = [];
    /** @type {{ id: Id, question: string } | null} */
    asking = NOT_ASKING;
    /** @type {string | null} the removal sent, waiting for its answer */
    token = null;
    /** @type {string | null} what takes focus once drawn */
    focusAfter = null;
    /** @type {Saved | undefined} */
    _saved;

    /** @type {Saved | undefined} */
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

    /** Offered only with a center to remove (`offered`), so the records and their center are there. */
    start() {
        const { rooms = [], teachers = [], center, words } = /** @type {Records} */ (this.data);
        const { id, name } = /** @type {Center & { id: Id }} */ (center);
        this.asking = ask(id, this.copy
            ? `Remove ${name} and everything in it, with its ${count(rooms.length, 'room', words)} and ${count(teachers.length, 'teacher', words)}? It was opened from a Kvell file, and the file isn't removed. This can't be undone.`
            : `Remove ${name}, everything set up there and its history? This can't be undone.`);
        this.focusAfter = '[data-action="keep-location"]';
    }

    keep() {
        this.asking = NOT_ASKING;
        this.focusAfter = '[data-action="remove-location"]';
    }

    /** @param {KeyboardEvent} event */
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
        // A screen with its own shadow root (not light DOM), so it has a template.
        const root = /** @type {NonNullable<typeof this.template>} */ (this.template);
        const target = /** @type {HTMLElement | null} */ (root.querySelector(this.focusAfter));
        this.focusAfter = null;
        if (target) target.focus();
    }
}
