import { LightningElement, api } from 'lwc';
import { Word, word } from 'c/kvellWords';
import { compareNames } from 'c/coveragePlaces';
import type { Id } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';

const SHOWN = 8; // at most this many of each kind in the list; typing more narrows it

/** A name as it is matched: no accents, any case, spaces at the ends dropped. */
export function plain(text: unknown): string {
    return String(text ?? '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .trim();
}

/**
 * What a search finds (SHOW-65): active rooms and active teachers whose name holds what was typed
 * (any part of the name, any case, accents ignored). Rooms come first, then teachers; in each, names
 * that start with what was typed come first, then the rest, each alphabetically; at most `shown` of
 * each kind, with how many more there are. Plain JavaScript, so the Windows version can reuse it.
 */
export function findByName({ teachers = [], rooms = [], query, shown = SHOWN }: { teachers?: readonly Named[] | null, rooms?: readonly Named[] | null, query: unknown, shown?: number }): { matches: Match[], more: { rooms: number, teachers: number } } {
    const q = plain(query);
    if (!q) return { matches: [], more: { rooms: 0, teachers: 0 } };
    const pick = (list: readonly Named[] | null | undefined, kind: Match['kind']) => {
        const found = (list ?? [])
            .filter((x) => x && x.active !== false && typeof x.name === 'string' && x.name.trim() && plain(x.name).includes(q))
            // The filter kept only names that are text.
            .map((x) => ({ kind, id: x.id, name: (x.name as string).trim(), starts: plain(x.name).startsWith(q) }))
            .sort((a, b) => Number(b.starts) - Number(a.starts) || compareNames(a.name, b.name));
        return { list: found.slice(0, shown), more: Math.max(0, found.length - shown) };
    };
    const r = pick(rooms, 'room');
    const t = pick(teachers, 'teacher');
    return { matches: [...r.list, ...t.list], more: { rooms: r.more, teachers: t.more } };
}

/** a teacher or room record, as searched */
export type Named = { id: Id, name?: unknown, active?: boolean };

export type Match = { kind: 'room' | 'teacher', id: Id, name: string, starts: boolean };

export type Chosen = { kind: string, id: Id, action?: string };

/**
 * Search at the top (D94, spec 5): a box that finds teachers and rooms by name as the admin types,
 * in the combobox pattern (SHOW-66): the box is a combobox with a list of matches under it; Down and
 * Up move through them, Enter chooses, Escape closes the list (and, with the list closed, empties the
 * box); how many match is said to a screen reader. It never ranks people for cover (D23): it only
 * finds names.
 *
 * Inputs: `teachers`, `rooms` (the rules' records), `words` (the center's words), `labelShown` (show the label above
 * the box; otherwise it is said to a screen reader only and shown as the box's placeholder),
 * `shortcut` (the box answers Ctrl/Cmd+K, said to a screen reader), `absence` (on Today, "Record
 * absence": each teacher found is offered with it first, before the rooms and weeks, SHOW-90).
 * Events: `choose` { kind: 'teacher' | 'room', id, action? ('absence') }: the box empties and its list
 * closes; `query` { text }: what the box holds, each time it changes (typed, emptied by Escape or by a
 * choice), so Rooms and Teachers can narrow their lists to it (D155, ROOMS-15, TEACH-3).
 * Methods: `focusInput()` puts focus in the box; `clear()` empties it.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellSearch extends LightningElement {
    @api teachers: readonly Named[] = [];
    @api rooms: readonly Named[] = [];
    @api words: CenterWords;
    @api labelShown = false;
    @api shortcut = false;
    @api card = false; // in a heading card: its words a step smaller below 1180px, where the card narrows (SHOW-175)
    @api narrow = false; // in a column narrow at every width (Coverage's): its words a step smaller (SHOW-175)
    @api absence = ''; // on Today, "Record absence": each teacher found is offered with it, first (SHOW-90)

    query = '';
    open = false;
    active = 0;

    @api
    focusInput() {
        // The search uses shadow DOM, and its box is always drawn.
        ((this.template as ShadowRoot).querySelector('input') as HTMLInputElement).focus();
    }

    /** Empties the box (another screen shown), saying nothing. */
    @api
    clear() {
        this.query = '';
        this.open = false;
        this.active = 0;
        // The search uses shadow DOM, so its template is there.
        const input = (this.template as ShadowRoot).querySelector('input');
        if (input) input.value = '';
    }

    /** D155: what the box holds now, for the screen to narrow its list to. */
    tell() {
        this.dispatchEvent(new CustomEvent('query', { detail: { text: this.query } }));
    }

    get found() {
        return findByName({ teachers: this.teachers, rooms: this.rooms, query: this.query });
    }

    get boxLabel() {
        return `Find ${word('teachers', this.words)} and ${word('rooms', this.words)}`;
    }

    get labelClass() {
        return this.labelShown ? 'label' : 'sr';
    }

    get boxClass() {
        return `kv-input search-box${this.card ? ' search-box_card' : ''}${this.narrow ? ' search-box_narrow' : ''}`;
    }

    get placeholder() {
        return this.labelShown ? null : this.boxLabel;
    }

    get keyShortcuts() {
        return this.shortcut ? 'Control+K Meta+K' : null;
    }

    get shortcutTitle() {
        return this.shortcut ? `${this.boxLabel} (Ctrl+K, or Cmd+K on a Mac)` : null;
    }

    get options() {
        // On Today (`absence`), each teacher found is offered first to record their absence, before every
        // room and week, so typing a name and pressing Enter always records an absence (SHOW-90).
        const found = this.found.matches;
        const offers = this.absence ? found.filter((m) => m.kind === 'teacher').map((m) => ({ ...m, action: 'absence' })) : [];
        const matches: (Match & { action?: string })[] = [...offers, ...found];
        const at = Math.min(this.active, matches.length - 1);
        return matches.map((m, i) => ({
            ...m,
            key: `${m.action ?? m.kind}-${m.id}`,
            domId: `found-${i}`,
            kindWord: m.action ? this.absence : Word(m.kind, this.words),
            selected: String(i === at),
            className: `option${i === at ? ' option_active kv-selected' : ''}`
        }));
    }

    get listOpen() {
        return this.open && Boolean(plain(this.query));
    }

    get expanded() {
        return String(this.listOpen && this.options.length > 0);
    }

    get listHidden() {
        return !(this.listOpen && this.options.length > 0);
    }

    get popupHidden() {
        return !this.listOpen;
    }

    get activeDescendant() {
        if (this.listHidden) return null;
        // A list shown has a match, and the one on is clamped to the list, so one is selected.
        return (this.options.find((o) => o.selected === 'true') as { domId: string }).domId;
    }

    get noMatches() {
        return this.listOpen && this.options.length === 0;
    }

    get noMatchText() {
        return `No ${word('teacher', this.words)} or ${word('room', this.words)} matches "${this.query.trim()}".`;
    }

    /** "4 more teachers", when there are more than the list shows. */
    get moreText() {
        if (!this.listOpen) return '';
        const { rooms, teachers } = this.found.more;
        const parts = [];
        if (rooms) parts.push(`${rooms} more ${word(rooms === 1 ? 'room' : 'rooms', this.words)}`);
        if (teachers) parts.push(`${teachers} more ${word(teachers === 1 ? 'teacher' : 'teachers', this.words)}`);
        return parts.join(' and ');
    }

    /** What a screen reader is told as the list changes: how many match, or that none does. */
    get statusText() {
        if (!this.listOpen) return '';
        if (this.noMatches) return this.noMatchText;
        const n = this.options.filter((o) => !o.action).length;
        return `${n} ${n === 1 ? 'match' : 'matches'}${this.moreText ? `. ${this.moreText}` : ''}`;
    }

    get listLabel() {
        return this.boxLabel;
    }

    /**
     * @param event the box's input
     */
    type(event: { target: { value: string } }) {
        this.query = event.target.value;
        this.open = true;
        this.active = 0;
        this.tell();
    }

    reopen() {
        this.open = true;
    }

    close() {
        this.open = false;
    }

    /**
     * Down and Up move through the matches (opening the list), Enter chooses, Escape closes, then empties.
     * @param event a key in the box
     */
    key(event: KeyboardEvent & { target: HTMLInputElement }) {
        const n = this.options.length;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!this.listOpen) {
                this.open = true;
                return;
            }
            if (!n) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            this.active = (Math.min(this.active, n - 1) + step + n) % n;
            return;
        }
        if (event.key === 'Enter' && this.listOpen && n) {
            event.preventDefault();
            this.choose(this.options[Math.min(this.active, n - 1)]);
            return;
        }
        if (event.key === 'Escape') {
            if (this.listOpen) {
                event.stopPropagation();
                this.open = false;
            } else if (this.query) {
                event.stopPropagation();
                this.query = '';
                event.target.value = '';
                this.tell();
            }
        }
    }

    /** A pointer press on a match keeps focus in the box, so the list doesn't close before the click lands. */
    holdFocus(event: Event) {
        event.preventDefault();
    }

    /**
     * @param event a match (data-kind, data-id, data-action)
     */
    pick(event: { currentTarget: { dataset: Chosen } }) {
        const { kind, id, action } = event.currentTarget.dataset;
        this.choose({ kind, id, action });
    }

    choose({ kind, id, action }: Chosen) {
        this.query = '';
        this.open = false;
        this.active = 0;
        // The search uses shadow DOM, and its box is always drawn.
        const input = (this.template as ShadowRoot).querySelector('input') as HTMLInputElement;
        input.value = '';
        this.tell();
        this.dispatchEvent(new CustomEvent('choose', { detail: action ? { kind, id, action } : { kind, id } }));
    }
}
