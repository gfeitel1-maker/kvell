import { LightningElement, api } from 'lwc';
import type { Id } from 'kvell/types';

let nextId = 1;

/**
 * The names a teacher field lists: those holding what is typed (any part, any case, spaces at the
 * ends dropped), every one while the box is empty or still shows the teacher chosen. Kept in the
 * order given. `options` are { id, name }; `chosenText` is what the box shows for the one chosen.
 */
export function teacherMatches<O extends Option>({ options = [], search = '', chosen = '', chosenText = '' }: { options?: readonly O[] | null, search?: string | null, chosen?: string | null, chosenText?: string | null }): O[] {
    const typed = String(search ?? '')
        .trim()
        .toLowerCase();
    const showingChosen = Boolean(chosen) && typed === String(chosenText ?? '').toLowerCase();
    return (options ?? []).filter((t) => showingChosen || !typed || t.name.toLowerCase().includes(typed));
}

/** The one option whose name is exactly what is typed (any case, spaces at the ends dropped): its id, or '' for none or more than one. */
export function exactMatch(options: readonly Option[] | null | undefined, search: string | null | undefined): Id | '' {
    const typed = String(search ?? '')
        .trim()
        .toLowerCase();
    const exact = (options ?? []).filter((t) => t.name.toLowerCase() === typed);
    return exact.length === 1 ? exact[0].id : '';
}

/** a teacher who can be chosen ('' for everyone, in the absences filter) */
export type Option = { id: Id | '', name: string };

/**
 * Time off's teacher field (U9, U19): one type-ahead box (a combobox) used three ways, by Record
 * absence, a request's "Teacher it is from" and the absences filter. Typing lists the names that
 * hold it; Down and Up move through them (opening the list, the one on said by
 * aria-activedescendant), Enter or a click chooses, Escape closes the list (and goes no further, so
 * a panel closing on Escape stays open). "No one is called that" is said when nothing matches. Its
 * label, hint and error sit inside it, so they describe the box for screen readers.
 *
 * The screen holds what is typed and who is chosen; the field holds only whether its list is open
 * and which match the keys are on. Inputs: `label`, `listLabel` (the list's name), `hint`, `error`,
 * `required`, `placeholder`, `options` ([{ id, name }]: what can be chosen), `search` (what the box
 * shows), `chosen` (the id chosen), `chosenText` (what the box shows for the one chosen),
 * `noMatchesText`. Events (not bubbling): `type` { search, id } as the admin types (id: the one
 * teacher with exactly that name, or ''), `pick` { id } when a match is chosen, `leave` when focus
 * leaves the box. Method: `focus()`.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellTeacherPicker extends LightningElement {
    static delegatesFocus = true;

    @api label = '';
    @api listLabel = '';
    @api hint = '';
    @api error = '';
    @api required = false;
    @api placeholder = '';
    @api options: readonly Option[] = [];
    @api search = '';
    @api chosen = '';
    @api chosenText = '';
    @api noMatchesText = '';

    uid = `kv-teacher-${nextId++}`;
    open = false;
    active = 0;

    @api
    focus() {
        // The picker uses shadow DOM, so its template is there.
        (this.template as ShadowRoot).querySelector('input')?.focus();
    }

    get inputId() {
        return `${this.uid}-input`;
    }
    get listId() {
        return `${this.uid}-list`;
    }
    get hintId() {
        return `${this.uid}-hint`;
    }
    get errorId() {
        return `${this.uid}-error`;
    }
    get describedBy() {
        return [this.hint ? this.hintId : '', this.error ? this.errorId : ''].filter(Boolean).join(' ') || null;
    }
    get ariaRequired() {
        return this.required ? 'true' : null;
    }
    get ariaInvalid() {
        return this.error ? 'true' : 'false';
    }
    get boxPlaceholder() {
        return this.placeholder || null;
    }

    get matches() {
        return teacherMatches({ options: this.options, search: this.search, chosen: this.chosen, chosenText: this.chosenText });
    }

    get at() {
        return Math.min(this.active, this.matches.length - 1);
    }

    get listOpen() {
        return this.open && this.matches.length > 0;
    }
    get listClosed() {
        return !this.listOpen;
    }
    get expanded() {
        return String(this.listOpen);
    }
    get activeDescendant() {
        return this.listOpen ? `${this.uid}-option-${this.at}` : null;
    }
    get noMatches() {
        return this.open && this.matches.length === 0;
    }

    get shownOptions() {
        const at = this.at;
        return this.matches.map((t, i) => ({
            ...t,
            key: t.id || 'everyone',
            domId: `${this.uid}-option-${i}`,
            selected: String(i === at),
            className: `option${i === at ? ' kv-selected' : ''}`
        }));
    }

    /**
     * Typing lists the names that hold it; a name typed in full that only one teacher has chooses them.
     * @param event the box's input
     */
    typing(event: { target: { value: string } }) {
        const search = event.target.value;
        this.open = true;
        this.active = 0;
        this.dispatchEvent(new CustomEvent('type', { detail: { search, id: exactMatch(this.options, search) } }));
    }

    /** Focus or a click opens the list on the one chosen. */
    openList() {
        this.open = true;
        this.active = Math.max(
            0,
            this.matches.findIndex((t) => t.id === this.chosen)
        );
    }

    /** Leaving the box closes its list; the screen finishes the field. */
    leave() {
        this.open = false;
        this.dispatchEvent(new CustomEvent('leave'));
    }

    /** Down and Up move through the matches (opening the list), Enter chooses, Escape closes the list. */
    key(event: KeyboardEvent) {
        const n = this.matches.length;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!this.open) {
                this.openList();
                return;
            }
            if (!n) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            this.active = (this.at + step + n) % n;
            return;
        }
        if (event.key === 'Enter' && this.listOpen) {
            event.preventDefault();
            this.choose(this.matches[this.at].id);
            return;
        }
        if (event.key === 'Escape' && this.open) {
            event.stopPropagation();
            this.open = false;
        }
    }

    /** A pointer press on a match keeps focus in the box, so the list doesn't close before the click lands. */
    holdFocus(event: Event) {
        event.preventDefault();
    }

    /**
     * @param event a match (data-id)
     */
    pick(event: { currentTarget: { dataset: { id: Id | '' } } }) {
        this.choose(event.currentTarget.dataset.id);
    }

    choose(id: Id | '') {
        this.open = false;
        this.dispatchEvent(new CustomEvent('pick', { detail: { id } }));
    }
}
