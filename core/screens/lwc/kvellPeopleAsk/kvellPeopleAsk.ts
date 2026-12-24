import { LightningElement, api } from 'lwc';
import { PART } from 'c/kvellPart';
import type { DateText, Id } from 'kvell/types';
import type { Choice, Place } from 'c/kvellPeopleWords';

type Field = 'user' | 'who' | 'sameAs' | 'gets' | 'from' | 'to';
const LET_IN = 'letIn';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What is filled in, handed over whole when the form goes for a while, and back when it is there again. */
export type Answers = Pick<KvellPeopleAsk, 'user' | 'userText' | 'who' | 'sameAs' | 'sameText' | 'place' | 'got' | 'from' | 'to'>;

/**
 * The asking form of People and access (docs/engineering/access-changes.md, "ask"): for someone to be in charge of a department or
 * let in to it by hand, or, with `forSuper`, to be made a super admin. It asks and gives nothing: `ask` { change } hands the change up, and
 * what the door says of it comes back as `problem`, beside what was filled in, which stays.
 *
 * Someone Kvell doesn't have yet is never guessed about: whoever asks says whether they are new or another sign-in of someone here, since
 * Kvell can't tell, and the change carries it. Nobody is listed who couldn't be asked for (c/kvellPeopleWords `choices`).
 *
 * Inputs: `places` (what may be asked for), `choices` (who), `already` (who someone new may be), `today`, `forSuper`, `askLabel`,
 * `canCancel`, `sending`, `problem`, `answers` (what was filled in before, and what is now). Events: `ask` { change }, `cancel`. Method: `focus()`.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellPeopleAsk extends LightningElement {
    static delegatesFocus = true;

    @api places: Place[] = [];
    @api choices: Choice[] = [];
    @api already: Choice[] = [];
    @api forSuper = false;
    @api askLabel = '';
    @api canCancel = false;
    @api sending = false;
    @api problem = '';

    user: Id | '' = '';
    userText = '';
    who: '' | 'new' | 'same' = '';
    sameAs: Id | '' = '';
    sameText = '';
    place: Id | '' = '';
    got = '';
    from: string = '';
    to: string = '';
    errors: Partial<Record<Field, string>> = {};
    _today: DateText | null = null;

    /** The center's day, which the first day starts as. */
    @api
    get today() {
        return this._today;
    }
    set today(day: DateText | null) {
        if (!this.from || this.from === this._today) this.from = day ?? '';
        this._today = day;
    }

    @api
    get answers(): Answers | null | undefined {
        const { user, userText, who, sameAs, sameText, place, got, from, to } = this;
        return { user, userText, who, sameAs, sameText, place, got, from, to };
    }
    set answers(filled: Answers | null | undefined) {
        if (filled) Object.assign(this, filled);
    }

    /** While the door is asked its buttons are only said to be off, so focus stays on the one pressed. */
    get busy() {
        return this.sending ? 'true' : null;
    }

    get whoInvalid() {
        return this.errors.who ? 'true' : 'false';
    }

    get getsInvalid() {
        return this.errors.gets ? 'true' : 'false';
    }

    @api
    focus() {
        // The form uses shadow DOM, so its template is there; the picker carries its own focus().
        ((this.template as ShadowRoot).querySelector('[data-field="user"]') as HTMLElement | null)?.focus();
    }

    get notListed() {
        return PART.people.notListed;
    }

    // ---------- who ----------

    get person() {
        return this.choices.find((c) => c.id === this.user);
    }

    get isNew() {
        return this.person?.standing === 'new';
    }

    get isBack() {
        return this.person?.standing === 'removed';
    }

    get saysNew() {
        return this.who === 'new';
    }

    get saysSame() {
        return this.isNew && this.who === 'same';
    }

    typeUser(event: CustomEvent<{ search: string, id: Id | '' }>) {
        this.userText = event.detail.search;
        this.setUser(event.detail.id);
    }

    pickUser(event: CustomEvent<{ id: Id }>) {
        this.userText = this.choices.find((c) => c.id === event.detail.id)?.name ?? '';
        this.setUser(event.detail.id);
    }

    /** Someone else chosen: what was said of who the last one is goes with them. */
    setUser(id: Id | '') {
        if (id === this.user) return;
        this.user = id;
        this.who = '';
        this.sameAs = '';
        this.sameText = '';
        this.clear('user', 'who', 'sameAs');
    }

    chooseWho(event: Event & { target: HTMLInputElement }) {
        this.who = event.target.value === 'same' ? 'same' : 'new';
        this.clear('who', 'sameAs');
    }

    typeSame(event: CustomEvent<{ search: string, id: Id | '' }>) {
        this.sameText = event.detail.search;
        this.sameAs = event.detail.id;
        this.clear('sameAs');
    }

    pickSame(event: CustomEvent<{ id: Id }>) {
        this.sameAs = event.detail.id;
        this.sameText = this.already.find((c) => c.id === event.detail.id)?.name ?? '';
        this.clear('sameAs');
    }

    // ---------- what they get ----------

    get asksForPlace() {
        return !this.forSuper;
    }

    get hasPlaces() {
        return this.places.length > 1;
    }

    get chosenPlace(): Place | undefined {
        return this.places.find((p) => p.id === this.place) ?? this.places[0];
    }

    get placeOptions() {
        return this.places.map((p) => ({ id: p.id, name: p.name, selected: p.id === this.chosenPlace?.id }));
    }

    get gets() {
        const all = [...(this.chosenPlace?.positions ?? []), { id: LET_IN, label: 'Let in by hand' }];
        return all.map((g) => ({ ...g, checked: g.id === this.got }));
    }

    get hasNoPosition() {
        return !this.chosenPlace?.positions.length;
    }

    /** What each choice opens, and how they differ. */
    get opensText() {
        const { chosenPlace } = this;
        if (!chosenPlace || this.hasNoPosition) return '';
        return `${chosenPlace.positions.length > 1 ? 'All of these' : 'Both'} can open ${chosenPlace.name} and plan in it. Someone in charge can also ask for others to get in.`;
    }

    choosePlace(event: Event & { target: HTMLSelectElement }) {
        this.place = event.target.value;
        if (this.got !== LET_IN) this.got = ''; // a position there isn't one here
        this.clear('gets');
    }

    chooseGets(event: Event & { target: HTMLInputElement }) {
        this.got = event.target.value;
        this.clear('gets');
    }

    changeDate(event: Event & { target: HTMLElement & { value: string } }) {
        const field = event.target.dataset['field'] === 'to' ? 'to' : 'from';
        this[field] = event.target.value;
        this.clear(field, 'to'); // the last day is wrong only beside the first
    }

    // ---------- asking ----------

    clear(...fields: Field[]) {
        this.errors = Object.fromEntries(Object.entries(this.errors).filter(([f]) => !fields.includes(f as Field)));
    }

    /** What is missing, by field. Anything else is the door's to say. */
    missing(): Partial<Record<Field, string>> {
        const errors: Partial<Record<Field, string>> = {};
        if (!this.user) errors.user = 'Choose someone from the list.';
        if (this.isNew && !this.who) errors.who = 'Choose whether this is someone new or someone already here.';
        if (this.saysSame && !this.sameAs) errors.sameAs = 'Choose who they are from the list.';
        if (!this.forSuper) {
            if (!this.gets.some((g) => g.checked)) errors.gets = 'Choose what they get.';
            if (!DAY.test(this.from)) errors.from = 'Choose the first day.';
            if (this.to && !DAY.test(this.to)) errors.to = 'Choose a last day, or leave it empty.';
            else if (this.to && !errors.from && this.to < this.from) errors.to = 'The last day is before the first day.';
        }
        return errors;
    }

    send() {
        if (this.sending) return;
        this.errors = this.missing();
        const [first] = Object.keys(this.errors);
        if (first) {
            // The first field to fix; a group's first choice. Shadow DOM, so the template is there; each control has its own focus().
            const selector: Record<string, string> = { who: 'input[name="who"]', gets: 'input[name="gets"]' };
            requestAnimationFrame(() => ((this.template as ShadowRoot).querySelector(selector[first] ?? `[data-field="${first}"]`) as HTMLElement | null)?.focus());
            return;
        }
        const same = this.isNew ? { sameAs: this.saysSame ? this.sameAs : null } : {};
        const change = this.forSuper
            ? { do: 'ask', want: 'super', user: this.user, ...same }
            : {
                do: 'ask',
                ...(this.got === LET_IN ? { want: 'letIn', part: this.chosenPlace?.id } : { want: 'hold', position: this.got }),
                user: this.user, ...same, from: this.from, to: this.to || null
            };
        this.dispatchEvent(new CustomEvent('ask', { detail: { change } }));
    }

    cancel() {
        if (this.sending) return;
        this.dispatchEvent(new CustomEvent('cancel'));
    }
}
