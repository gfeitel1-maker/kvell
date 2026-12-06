import { LightningElement, api } from 'lwc';

/**
 * The app's list of screens, on every page (D68, D72): where the admin is, and where they can go.
 * The current screen is shaded with a full outline (D73); a count beside a screen is what waits there.
 *
 * A count is shown for the eye and read aloud with what it means (`badgeWords`, ", 3 new").
 *
 * Input: `items` [{ key, label, hint?, badge?, badgeWords?, current?, separator? }].
 * Event: `navigate` { screen }.
 */
export default class KvellNav extends LightningElement {
    @api items = [];

    get rows() {
        return (this.items ?? []).map((i) => ({
            ...i,
            className: `nav-item kv-focus${i.current ? ' kv-selected' : ''}`,
            ariaCurrent: i.current ? 'page' : null
        }));
    }

    choose(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: event.currentTarget.dataset.screen } }));
    }
}
