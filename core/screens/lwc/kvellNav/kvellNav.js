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
 * At the foot of the list, the frame's tools (D194): History, and Print day on Coverage, each with
 * its drawn icon; one that can't be used yet says why on hover and to a screen reader.
 *
 * Input: `items` [{ key, label, badge?, badgeWords?, current?, separator? }], `tools` [{ key, label,
 * icon, disabled?, why? }].
 * Events: `navigate` { screen }, `tool` { key }.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 * @typedef {{ key: string, label: string, badge?: number | string, badgeWords?: string, current?: boolean, separator?: boolean }} NavItem
 * @typedef {{ key: string, label: string, icon: string, disabled?: boolean, why?: string }} NavTool
 */
export default class KvellNav extends LightningElement {
    /** @type {NavItem[]} */
    @api items = [];
    /** @type {NavTool[]} */
    @api tools = [];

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

    get hasTools() {
        return Boolean(this.tools?.length);
    }

    get toolRows() {
        return (this.tools ?? []).map((t) => ({
            ...t,
            iconClass: `kv-icon kv-icon_${t.icon}`,
            disabled: t.disabled ? 'true' : null,
            // Unusable, its name says why, so a keyboard or a screen reader hears it too.
            ariaLabel: t.disabled && t.why ? `${t.label}. ${t.why}` : null,
            title: t.why ?? null
        }));
    }

    /** @param {{ currentTarget: { dataset: { tool: string }, getAttribute(name: string): string | null } }} event a tool's button (data-tool) */
    useTool(event) {
        if (event.currentTarget.getAttribute('aria-disabled') === 'true') return;
        this.dispatchEvent(new CustomEvent('tool', { detail: { key: event.currentTarget.dataset.tool } }));
    }

    /** @param {{ currentTarget: { dataset: { screen: string } } }} event a screen's button (data-screen) */
    choose(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: event.currentTarget.dataset.screen } }));
    }
}
