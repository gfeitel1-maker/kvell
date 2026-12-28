import { LightningElement, api } from 'lwc';
import { escapeKeeps } from 'c/kvellAskFirst';
import { word, plural, Plural } from 'c/kvellWords';
import { PART } from 'c/kvellPart';
import type { Id } from 'kvell/types';

/** FORM-29 (D100): where the form's page isn't online yet, said in place of a link, in the center's own word (SETUP-191). */
export function noSite(words?: import('c/kvellWords').CenterWords) {
    // Whose step it is, and how, is the part's own fact (SHOW-800).
    return PART.formNotOnline(word('center', words));
}
/** FORM-29 (D245): the question before a new link, in plain words. */
export function newLinkQuestion(words?: import('c/kvellWords').CenterWords) {
    return `Make a new link? The old link stops working at once, and ${plural('teacher', words)} who have it will need the new one.`;
}
/** The question in Kvell's own words. */
export const NEW_LINK_QUESTION = newLinkQuestion();

export type FormLink = { location?: Id, state?: 'set' | 'none' | 'noSite' | 'elsewhere', link?: string | null, message?: string | null, note?: string | null, error?: string };

/**
 * The teacher form's link in Setup (FORM-29, D245, D269), shown while "Teachers can send requests on the
 * form page" is ticked: the location's link to copy, in a read-only box with Copy, and Make a new link,
 * which asks first. Where there is no link yet, Make a link; where the page isn't online (Salesforce,
 * "noSite") or there is no form (one computer, "elsewhere"), only words, and no link.
 *
 * Inputs: `words`, the center's words (SETUP-191); `link`, as KvellFormLink.readLink answers it ({ location, state, link, message, note? }), or
 * { error } when it couldn't be read, or none while it is read; `justOn`, true when the switch was just
 * ticked (saved off): then a link is made at once if there is none (D269).
 * Events: `needformlink` { make } as it opens (make 'ifNone' when just ticked, else null) and when a link
 * is to be made ('new').
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellFormLink extends LightningElement {
    @api justOn = false;
    /** The center's own words (SETUP-191), for the center and the location. */
    @api words: import('c/kvellWords').CenterWords;
    asking = false; // Make a new link, asked and not yet answered
    making = false; // a new link asked for, until it is answered
    copied = ''; // what Copy did, said beside it
    said = ''; // a new link made, said once
    focusAfter: string | null = null;
    _link: FormLink | null | undefined;

    connectedCallback() {
        this.dispatchEvent(new CustomEvent('needformlink', { detail: { make: this.justOn ? 'ifNone' : null } }));
    }

    @api
    get link() {
        return this._link;
    }
    set link(value: FormLink | null | undefined) {
        const before = this._link?.link ?? null;
        this._link = value;
        if (!this.making || !value) return;
        this.making = false;
        this.copied = '';
        if (value.state === 'set' && value.link && value.link !== before && !value.message) {
            this.said = before ? 'A new link was made. The old one no longer works.' : 'The link was made.';
            this.focusAfter = '[data-field="form-link"]';
        } else if (value.error || value.message) {
            this.focusAfter = '[data-problem]'; // not made: focus on why, never lost
        }
    }

    get isLoading() {
        return !this._link;
    }

    /** A refusal, or a new link that wasn't made (FORM-27); "elsewhere" words aren't a problem (FORM-28). */
    get problem() {
        if (this._link?.error) return this._link.error;
        return this._link?.state === 'elsewhere' ? '' : this._link?.message || '';
    }

    get isSet() {
        return this._link?.state === 'set' && Boolean(this._link.link);
    }

    get isNone() {
        return this._link?.state === 'none';
    }

    get isNoSite() {
        return this._link?.state === 'noSite';
    }

    /** FORM-28: where there is no form at all, its own words. */
    get elsewhere() {
        return this._link?.state === 'elsewhere' ? this._link.message || '' : '';
    }

    get address() {
        return this._link?.link ?? '';
    }

    /** CLOUD-552: what only the one running Kvell can do (letting the form's address past Cloudflare Access). */
    get note() {
        return this._link?.error ? '' : this._link?.note || '';
    }

    get askingExpanded() {
        return this.asking ? 'true' : 'false';
    }

    get noSite() {
        return noSite(this.words);
    }

    get noLinkYet() {
        return `This ${word('location', this.words)} has no form link yet.`;
    }

    get question() {
        return newLinkQuestion(this.words);
    }

    get linkLabel() {
        return `The form's link for ${plural('teacher', this.words)}`;
    }

    get linkHint() {
        return `${Plural('teacher', this.words)} open it to ask for ${word('timeOff', this.words)}, with no sign-in. Share it only with staff.`;
    }

    /** While a link is made its buttons say so but stay focusable, so focus is never dropped to the page. */
    get makingAria() {
        return this.making ? 'true' : 'false';
    }

    get makeLabel() {
        return this.making ? 'Making a link…' : 'Make a link';
    }

    async copy() {
        this.said = '';
        try {
            await navigator.clipboard.writeText(this.address);
            this.copied = 'Copied.';
        } catch {
            this.copied = "Couldn't copy here. Select the link and copy it.";
        }
    }

    /** Make a new link asks first: the old link stops at once (D245). */
    askNew() {
        if (this.making) return;
        this.asking = true;
        this.said = '';
        this.focusAfter = '[data-action="new-link-yes"]';
    }

    keep() {
        this.asking = false;
        this.focusAfter = '[data-action="new-link"]';
    }

    askKey(event: KeyboardEvent) {
        if (escapeKeeps(event)) this.keep();
    }

    /** A new link (or the first, where there is none): asked of the frame, answered in `link`. */
    makeNew() {
        if (this.making) return;
        this.asking = false;
        this.making = true;
        this.said = '';
        this.focusAfter = this.isSet ? '[data-action="new-link"]' : null;
        this.dispatchEvent(new CustomEvent('needformlink', { detail: { make: 'new' } }));
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        const found = (this.template as ShadowRoot).querySelector(this.focusAfter) as HTMLElement | null;
        this.focusAfter = null;
        found?.focus();
    }
}
