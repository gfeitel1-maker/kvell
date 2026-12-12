import { LightningElement, api } from 'lwc';

/**
 * All locations (SHOW-140, SHOW-141): one line for each the admin can open, with its counts today.
 * It only shows what it is handed and says which was chosen.
 *
 * Inputs: `rows` [{ id, name, loading?, failed?, counts? [{ key, text, some }] }], `label`.
 * Event: `open` { id }.
 */
export default class KvellOverview extends LightningElement {
    @api label;
    @api rows;

    get shown() {
        return (this.rows ?? []).map((r) => ({ ...r, counts: (r.counts ?? []).map((c) => ({ ...c, className: `count${c.some ? ' some' : ''}` })) }));
    }

    choose(event) {
        this.dispatchEvent(new CustomEvent('open', { detail: { id: event.currentTarget.dataset.id } }));
    }
}
