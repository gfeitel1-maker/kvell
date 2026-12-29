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
 * Plain TypeScript and LWC.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
import { LightningElement, api } from 'lwc';
import type { Records, DateText } from 'kvell/types';
import type { Answer } from 'c/kvellSaveTracker';

export default class KvellDayLine extends LightningElement {
    @api compact = false;
    @api data: Records | null | undefined;
    @api date: DateText = '';
    @api today: DateText = '';
    @api saved: Answer | undefined;

    /** D253: the corner's "Switch hours" pressed: the switch's form opens. */
    @api
    openSwitch() {
        // The element is the child component's host, which carries its @api members (the cast).
        const piece = (this.template as unknown as ShadowRoot).querySelector('c-kvell-shift-switch') as unknown as { openSwitch?: () => void } | null;
        piece?.openSwitch?.();
    }

    /** D253: the switch's form closed, or a switch saved or put back: the frame puts focus on the corner's button. */
    passDone(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('switchdone'));
    }

    /** A piece's change, sent on to the frame as it came. */
    pass(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }
}
