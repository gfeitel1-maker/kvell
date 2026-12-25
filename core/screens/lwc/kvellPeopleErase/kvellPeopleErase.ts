import { LightningElement, api } from 'lwc';
import type { DateText, Id, Records } from 'kvell/types';
import type { Found } from 'c/kvellPeopleDesk';
import type { Saved } from 'c/kvellErasePerson';
import { NOBODY_YET } from 'c/kvellPersonDesk';
import type { Department, Person } from 'c/kvellPersonDesk';

/**
 * Erasing the details of someone in a department the super admin may not open (docs/engineering/access-door.md, "Erasing a person"): one
 * person is found by their whole name, and by their ID number too where several have it. What the door says of the name is all there is
 * to say, so it is no way to see who works where. The warning, the name typed again and the button are c/kvellErasePerson's, as on
 * a teacher's card; why it can't be done yet is the door's to say.
 *
 * Inputs: `found` (what the door said of the name last looked for), `finding`, `problem` (why it couldn't be looked for), `today`,
 * `saved` (what became of an erasure, as c/kvellErasePerson takes it), `sending` (nothing can be typed meanwhile: it would take away the
 * one place that says what became of an erasure), `departments` (every department, to name those of someone whose jobs were given). Events: `find` { name, number }, and
 * `erase` { change }, c/kvellErasePerson's own.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellPeopleErase extends LightningElement {
    @api finding = false;
    @api sending = false;
    @api problem = '';
    @api today: DateText | null = null;
    @api saved: Saved | undefined;
    @api departments: Department[] = [];
    _found: Found | null = null;
    name = '';
    number = '';
    asksNumber = false;
    isTyping = false; // something else is typed since, so what was found isn't about it

    @api
    get found() {
        return this._found;
    }
    set found(value: Found | null) {
        this._found = value;
        if (value && ['several', 'otherNumber'].includes(value.found)) this.asksNumber = true;
    }

    get busy() {
        return this.finding || this.sending ? 'true' : null;
    }

    get says() {
        if (this.finding) return 'Looking…';
        const found = this.isTyping ? null : this.found;
        if (!found) return '';
        if (found.found === 'none') return 'Nobody has that whole name.';
        if (found.found === 'otherNumber') return 'Someone has that name, but not that ID number.';
        if (found.found === 'one') return `One person is called ${found.name}.`;
        return this.number.trim() ? 'More than one person has that name and that ID number. Someone who opens their department has to erase them.' : 'More than one person has that name. Type their ID number too. Someone who opens their department can see it.';
    }

    /** The one person found, as c/kvellErasePerson reads someone who may be erased: whether they may be yet, only the door knows. */
    get records(): Records | null {
        const { found } = this;
        if (found?.found !== 'one' || this.isTyping) return null;
        return { teachers: [{ id: found.id as Id, name: found.name, active: false }], departments: { here: '', all: this.departments } } as unknown as Records;
    }

    /** Their jobs, already read with them; being read while they are looked for again after a refusal, so nothing can be sent yet. */
    get person(): Person {
        return { ...NOBODY_YET, reading: this.finding, job: this.found?.id ?? null, jobs: this.found?.jobs ?? [] };
    }

    /** Whether focus is in what goes when nobody is found any more: the warning, not the search. */
    @api
    get isInWarning() {
        const root = this.template as ShadowRoot; // shadow DOM, so there (the cast)
        return root.activeElement !== null && root.activeElement === root.querySelector('c-kvell-erase-person');
    }

    typeName(event: Event & { target: HTMLInputElement }) {
        this.name = event.target.value;
        this.number = '';
        this.asksNumber = false;
        this.isTyping = true;
    }

    typeNumber(event: Event & { target: HTMLInputElement }) {
        this.number = event.target.value;
        this.isTyping = true;
    }

    enter(event: KeyboardEvent) {
        if (event.key === 'Enter') this.find();
    }

    find() {
        if (this.busy || !this.name.trim()) return;
        this.isTyping = false;
        this.dispatchEvent(new CustomEvent('find', { detail: { name: this.name, number: this.asksNumber && this.number.trim() ? this.number : null } }));
    }

    erase(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('erase', { detail: event.detail }));
    }
}
