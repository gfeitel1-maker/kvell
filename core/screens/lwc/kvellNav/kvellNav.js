// @ts-check
import { LightningElement, api } from 'lwc';

/**
 * The app's list of screens, on every page (D68, D72): where the admin is, and where they can go.
 * The current screen is shaded with a full outline (D73); a count beside a screen is what waits there,
 * and a screen with nothing waiting shows only its name (D105).
 *
 * A count is shown for the eye and read aloud with what it means (`badgeWords`, ", 3 to check"), as
 * part of the button's name.
 *
 * Input: `items` [{ key, label, badge?, badgeWords?, current?, separator? }].
 * Event: `navigate` { screen }.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, label: string, badge?: number | string, badgeWords?: string, current?: boolean, separator?: boolean }} NavItem
 */
export default class KvellNav extends LightningElement {
    /** @type {NavItem[]} */
    @api items = [];

    get rows() {
        return (this.items ?? []).map((i) => ({
            ...i,
            className: `nav-item kv-focus${i.current ? ' kv-selected' : ''}`,
            ariaCurrent: i.current ? 'page' : null,
            // With a count, the button's name says it in words: "Today, 9 to check". Hidden words inside
            // the flex row would be read with a stray space before the comma ("Today , 9").
            ariaLabel: i.badge ? `${i.label}${i.badgeWords ?? ''}` : null
        }));
    }

    /** @param {{ currentTarget: { dataset: { screen: string } } }} event a screen's button (data-screen) */
    choose(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: event.currentTarget.dataset.screen } }));
    }
}
