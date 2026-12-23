import { LightningElement, api } from 'lwc';
import { word, count } from 'c/kvellWords';
import { NOT_ASKING, ask, escapeKeeps } from 'c/kvellAskFirst';
import type { Records, Center, Id } from 'kvell/types';

let tokens = 0; // each removal's own token, so only the answer to it settles it

/** one the admin can open */
export type LocationChoice = { id: Id, name?: string, removable?: boolean };

/** the answer to a removal sent */
export type Saved = { token?: string, ok?: boolean, error?: string };

/**
 * Remove this location (SETUP-103): offered only while the location shown is empty, or was opened
 * from a Kvell file and not changed since (FILE-10), and there is another to go to, and asked first. On Setup's center section.
 *
 * Inputs: `data`, `locations` (every one the admin can open; `removable`: opened from a file), `saved` { token, ok, error }.
 * Events: `removelocation` { token }, which whatever holds the records hears wherever this is shown.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellRemoveLocation extends LightningElement {
    @api data: Records | undefined;
    @api locations: LocationChoice[] = [];
    asking: { id: Id, question: string } | null = NOT_ASKING;
    /**
     * the removal sent, waiting for its answer
     */
    token: string | null = null;
    /**
     * what takes focus once drawn
     */
    focusAfter: string | null = null;
    _saved: Saved | undefined;

    @api
    get saved(): Saved | undefined {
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
        const { rooms = [], teachers = [], center, words } = this.data as Records;
        const { id, name } = center as Center & { id: Id };
        this.asking = ask(id, this.copy
            ? `Remove ${name} and everything in it, with its ${count(rooms.length, 'room', words)} and ${count(teachers.length, 'teacher', words)}? It was opened from a Kvell file, and the file isn't removed. This can't be undone.`
            : `Remove ${name}, everything set up there and its history? This can't be undone.`);
        this.focusAfter = '[data-action="keep-location"]';
    }

    keep() {
        this.asking = NOT_ASKING;
        this.focusAfter = '[data-action="remove-location"]';
    }

    keys(event: KeyboardEvent) {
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
        const root = this.template as NonNullable<typeof this.template>;
        const target = root.querySelector(this.focusAfter) as HTMLElement | null;
        this.focusAfter = null;
        if (target) target.focus();
    }
}
