// @ts-check
/** @import { Id } from 'kvell/types' */
import { LightningElement, api } from 'lwc';

/**
 * All locations (SHOW-140, SHOW-141): one line for each the admin can open, with its counts today.
 * It only shows what it is handed and says which was chosen.
 *
 * Inputs: `rows` [{ id, name, loading?, failed?, counts? [{ key, text, some }] }], `label`.
 * Event: `open` { id }.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, text: string, some?: boolean }} LocationCount
 * @typedef {{ id: Id, name: string, loading?: boolean, failed?: boolean, counts?: LocationCount[] }} LocationRow
 */
export default class KvellOverview extends LightningElement {
    /** @type {string | undefined} */
    @api label;
    /** @type {LocationRow[] | undefined} */
    @api rows;

    get shown() {
        return (this.rows ?? []).map((r) => ({ ...r, counts: (r.counts ?? []).map((c) => ({ ...c, className: `room-count${c.some ? ' some' : ''}` })) }));
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a location's button (data-id) */
    choose(event) {
        this.dispatchEvent(new CustomEvent('open', { detail: { id: event.currentTarget.dataset.id } }));
    }
}
