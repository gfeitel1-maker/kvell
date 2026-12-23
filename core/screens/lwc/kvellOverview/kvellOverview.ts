import { LightningElement, api } from 'lwc';
import type { Id } from 'kvell/types';

export type LocationCount = { key: string, text: string, some?: boolean };
export type LocationRow = { id: Id, name: string, loading?: boolean, failed?: boolean, counts?: LocationCount[] };

/**
 * All locations (SHOW-140, SHOW-141): one line for each the admin can open, with its counts today.
 * It only shows what it is handed and says which was chosen.
 *
 * Inputs: `rows` [{ id, name, loading?, failed?, counts? [{ key, text, some }] }], `label`.
 * Event: `open` { id }.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellOverview extends LightningElement {
    @api label: string | undefined;
    @api rows: LocationRow[] | undefined;

    get shown() {
        return (this.rows ?? []).map((r) => ({ ...r, counts: (r.counts ?? []).map((c) => ({ ...c, className: `room-count${c.some ? ' some' : ''}` })) }));
    }

    /**
     * @param event a location's button (data-id)
     */
    choose(event: { currentTarget: { dataset: { id: Id } } }) {
        this.dispatchEvent(new CustomEvent('open', { detail: { id: event.currentTarget.dataset.id } }));
    }
}
