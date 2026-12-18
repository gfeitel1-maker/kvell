// @ts-check
/** @import { Records, DateText, WeekMark } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { cycleWeeks, weekOfCycle } from 'c/kvellRules';
import { addDays, weekdayOf, monthDay } from 'c/kvellDateTime';

/**
 * SHOW-295 (D197, R45): beside Coverage's date, the week of the center's cycle it falls in ("Week 2 of
 * 4"), shown only when the center's schedules repeat over several weeks. Chosen, it asks "This is week"
 * with a button for each week of the cycle; one chosen numbers the date's week so, on the center (its
 * weekMarks, the week's Monday and the number, one mark a week), and Kvell counts on from it. Nothing
 * is kept here: the change goes to the frame as `save` { change }.
 *
 * `weekMarks` (the same marks with a week's own replaced) is what the change sends, so every part
 * saves the list whole.
 */
export default class KvellCycleWeek extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {DateText | undefined} */
    @api date;
    open = false;

    get weeks() {
        return cycleWeeks(this.data?.center);
    }

    get week() {
        return this.date ? weekOfCycle(this.data?.center, this.date) : null;
    }

    get shown() {
        return this.weeks > 1 && this.week !== null;
    }

    get label() {
        return `Week ${this.week} of ${this.weeks}`;
    }

    /** Said with what choosing it does. */
    get buttonLabel() {
        return `${this.label}. Change which week this is`;
    }

    get expanded() {
        return String(this.open);
    }

    get monday() {
        // Drawn only with a date (shown) (the cast).
        const date = /** @type {DateText} */ (this.date);
        return addDays(date, 1 - weekdayOf(date));
    }

    get question() {
        return `The week of ${monthDay(this.monday)} is`;
    }

    get choices() {
        return Array.from({ length: this.weeks }, (_, i) => ({
            key: `w${i + 1}`,
            value: String(i + 1),
            label: `Week ${i + 1}`,
            pressed: String(i + 1 === this.week),
            // The week it is now is shown chosen (D73).
            className: `kv-button kv-button_secondary kv-button_small kv-focus${i + 1 === this.week ? ' kv-selected' : ''}`
        }));
    }

    toggle() {
        this.open = !this.open;
        if (this.open) this.focusFirst = true;
    }

    /** @param {KeyboardEvent} event */
    key(event) {
        if (event.key !== 'Escape' || !this.open) return;
        event.stopPropagation();
        this.close();
    }

    /** @param {FocusEvent} event */
    leave(event) {
        // Focus moving within the label and its choices keeps them open.
        const to = /** @type {Node | null} */ (event.relatedTarget);
        if (to && /** @type {ShadowRoot} */ (this.template).contains(to)) return;
        this.open = false;
    }

    close() {
        this.open = false;
        /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-action="cycle-week"]'))?.focus();
    }

    /**
     * A week chosen: the date's week numbered so, unless it already is.
     * @param {{ currentTarget: { dataset: { week: string } } }} event a week's button (data-week)
     */
    choose(event) {
        const week = Number(event.currentTarget.dataset.week);
        const monday = this.monday;
        const center = this.data?.center;
        if (week !== this.week && center?.id) {
            // A mark whose date isn't a date (typed in Salesforce) is kept as it is; the rules skip it.
            const mondayOf = (/** @type {string} */ d) => {
                try {
                    return addDays(d, 1 - weekdayOf(d));
                } catch {
                    return null;
                }
            };
            /** @type {WeekMark[]} */
            const weekMarks = [...(center.weekMarks ?? []).filter((m) => mondayOf(m.date) !== monday), { date: monday, week }]
                .sort((a, b) => String(a.date).localeCompare(String(b.date)));
            this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'center', record: { id: center.id, weekMarks } } } }));
        }
        this.close();
    }

    renderedCallback() {
        if (!this.focusFirst) return;
        this.focusFirst = false;
        // The week it is now, else the first (a selector list would answer whichever comes first on the page).
        const root = /** @type {ShadowRoot} */ (this.template);
        /** @type {HTMLElement | null} */ (root.querySelector('[data-week][aria-pressed="true"]') ?? root.querySelector('[data-week]'))?.focus();
    }

    focusFirst = false;
}
