// @ts-check
/**
 * Coverage's day line (D209, SHOW-620): one line under the top bar holding what the day shown offers,
 * the day's notice with "Change breaks for this day" (D198) and "Switch hours" (D203). Each piece shows
 * only when it applies that day; when none does, the line takes no space. The saved line (D194, D200)
 * stays in the bar's own line above it.
 *
 * Inputs: `data`, `date`, `today`, `saved` (the answer to the change sent), passed on to both pieces.
 * Sends `save` { change } as they do.
 * Plain JavaScript and LWC.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @import { Records, DateText } from 'kvell/types'
 * @import { Answer } from 'c/kvellSaveTracker'
 */
import { LightningElement, api } from 'lwc';

export default class KvellDayLine extends LightningElement {
    /** @type {Records | null | undefined} */
    @api data;
    /** @type {DateText} */
    @api date = '';
    /** @type {DateText} */
    @api today = '';
    /** @type {Answer | undefined} */
    @api saved;

    /**
     * A piece's change, sent on to the frame as it came.
     * @param {CustomEvent} event
     */
    pass(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }
}
