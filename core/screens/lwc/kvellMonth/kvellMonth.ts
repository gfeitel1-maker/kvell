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
 * The one screen written in TypeScript (T30, the trial of D294): this file is the only source, and each
 * part gets it with its types erased (core/build/eraseTypes.cjs); Salesforce gets the erased `.js` from
 * a copy made at deploy time (salesforce/skills/deploy-to-org/deploy-copy.mjs).
 */
export default class KvellMonth extends LightningElement {
    @api label: string = 'Choose a day';
    @api today: string = '';
    @api value: string = '';

    @api
    focusDay(): void {
        // The template is this component's shadow root, and the month is always in it.
        (this.template as ShadowRoot).querySelector<HTMLElement & { focusDay(): void }>('c-kvell-month-days')!.focusDay();
    }

    /** The month's pick, passed on as this one's. */
    pick(event: CustomEvent): void {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('pick', { detail: event.detail }));
    }

    calendarKey(event: KeyboardEvent): void {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('close'));
    }
}
