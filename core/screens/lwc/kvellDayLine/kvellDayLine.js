// @ts-check
/**
 * Coverage's day line (D209, SHOW-620): one line under the top bar holding what the day shown offers,
 * the day's notice with "Change breaks for this day" (D198) and the shift switches made that day with their
 * Put back (D203). Each piece shows only when it applies that day; when none does, the line takes no space.
 * D253: "Switch hours" is an icon button in the board's corner, never on this line; the frame opens the
 * switch's form here (`openSwitch()`), which says `switchdone` (passed on as it came) when it closes. The
 * saved line (D194, D200) stays in the bar's own line above it.
 *
 * Inputs: `data`, `date`, `today`, `saved` (the answer to the change sent), passed on to both pieces.
 * Sends `save` { change } as they do, and `switchdone`.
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

    /** D253: the corner's "Switch hours" pressed: the switch's form opens. */
    @api
    openSwitch() {
        // The element is the child component's host, which carries its @api members (the cast).
        const piece = /** @type {{ openSwitch?: () => void } | null} */ (/** @type {unknown} */ (/** @type {ShadowRoot} */ (/** @type {unknown} */ (this.template)).querySelector('c-kvell-shift-switch')));
        piece?.openSwitch?.();
    }

    /**
     * D253: the switch's form closed, or a switch saved or put back: the frame puts focus on the corner's button.
     * @param {CustomEvent} event
     */
    passDone(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('switchdone'));
    }

    /**
     * A piece's change, sent on to the frame as it came.
     * @param {CustomEvent} event
     */
    pass(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }
}
