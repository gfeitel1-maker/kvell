// @ts-check
import { LightningElement, api } from 'lwc';

/**
 * Coverage's month to choose a day from (D194), opened from the date in its top bar: the dialog around
 * the shared month of days (`kvellMonthDays`, A5), today marked as the date field's calendar marks it
 * (a bold blue number, "today" to a screen reader), the day shown chosen. The month's keys are its own;
 * Escape closes.
 *
 * Inputs: `value` (the day shown), `today`, `label` (the dialog's name).
 * Events: `pick` { value }, `close`.
 * Method: `focusDay()` puts focus on the day shown.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 */
export default class KvellMonth extends LightningElement {
    /** @type {string} */
    @api label = 'Choose a day';
    /** @type {string} */
    @api today = '';
    /** @type {string} */
    @api value = '';

    @api
    focusDay() {
        // The template is this component's shadow root, and the month is always in it.
        /** @type {HTMLElement & { focusDay(): void }} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-month-days')).focusDay();
    }

    /** @param {CustomEvent} event the month's pick, passed on as this one's */
    pick(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('pick', { detail: event.detail }));
    }

    /** @param {KeyboardEvent} event */
    calendarKey(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('close'));
    }
}
