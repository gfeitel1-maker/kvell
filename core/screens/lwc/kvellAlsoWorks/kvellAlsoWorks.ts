import { LightningElement, api } from 'lwc';
import type { DateText, Id, Records } from 'kvell/types';
import type { Departments, Job, Person, PersonWork } from 'c/kvellPersonDesk';
import { hasLeft } from 'c/kvellRules';
import { NO_NAME } from 'c/kvellGrid';
import { monthDay, todayIn } from 'c/kvellDateTime';
import { compareNames } from 'c/coveragePlaces';
import { escapeKeeps } from 'c/kvellAskFirst';
import { exactMatch } from 'c/kvellTeacherPicker';
import { listed } from 'c/kvellPeopleWords';

/**
 * "Also works in another department", on a teacher's card (docs/engineering/access-one-person.md, D320): with no other job, the way to
 * the card they have in another department: the department, then the person, found by typing among everyone who works there, by name.
 * With one, which department it is in, who joined the two and when, and the way to take them apart. It holds to this:
 * - it names a department only when whoever is signed in opens it, and a job elsewhere only as the door gives it, which it does to
 *   someone who opens every department that person has a job in; to anyone else it is as if there were none;
 * - it never says who the other card may be, nor marks or orders anyone but by name;
 * - what can't be done is said in the door's words.
 *
 * Inputs: `data` (this department's records, with `departments`), `today`, `teacherId`, `person` (kvellPersonDesk). Events: `personwork`,
 * a PersonWork; method: `focus()`, back on "See both cards".
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellAlsoWorks extends LightningElement {
    @api today: DateText | undefined;
    @api teacherId: Id | null = null;
    _data: Records | undefined;
    _person: Person | null = null;
    isThere = false;
    location: Id | '' = '';
    search = '';
    chosen: Id | '' = '';
    asking = false;
    focusNext: string | null = null;

    /** Read again with the records: a change to them may have changed who has a job where, and their ID numbers. */
    @api
    get data(): Records | undefined {
        return this._data;
    }
    set data(value: Records | undefined) {
        const isNew = value !== this._data;
        this._data = value;
        if (isNew && this.isThere) this.askJobs();
    }

    @api
    get person(): Person | null {
        return this._person;
    }
    set person(value: Person | null) {
        const answer = value?.answer;
        if (answer && answer !== this._person?.answer) {
            this.asking = false;
            if (answer.ok) {
                this.location = '';
                this.clearPerson();
            }
            // What became of it takes the focus: the button pressed is gone, or was out of reach meanwhile.
            this.focusNext = answer.ok ? '[data-status]' : '[data-refused]';
        }
        this._person = value;
    }

    connectedCallback() {
        this.isThere = true;
        this.askJobs();
    }

    disconnectedCallback() {
        this.isThere = false;
    }

    renderedCallback() {
        const root = this.template as ShadowRoot; // this component's own (the cast)
        const select = root.querySelector('select');
        if (select && (select.selectedIndex < 0 || select.value !== this.location)) select.value = this.location; // the one chosen may have left the list
        if (!this.focusNext) return;
        const target = root.querySelector(this.focusNext) as HTMLElement | null;
        this.focusNext = null;
        target?.focus();
    }

    @api
    focus() {
        const root = this.template as ShadowRoot; // this component's own (the cast)
        ((root.querySelector('[data-action="see-both"]') ?? root.querySelector('select')) as HTMLElement | null)?.focus();
    }

    get departments(): Departments | undefined {
        return this.data?.['departments'] as Departments | undefined; // departmentsOf gave it (the cast)
    }

    /** What is held of the teacher this card is; nothing while it is still another's. */
    get theirs(): Person | null {
        return this.person?.job === this.teacherId ? this.person : null;
    }

    get jobs(): readonly Job[] {
        return this.theirs?.jobs ?? [];
    }

    get sending() {
        return this.person?.sending === true;
    }

    nameOf(location: Id): string {
        return this.departments?.all.find((d) => d.id === location)?.name ?? '';
    }

    // ---------- with a job elsewhere ----------

    get joined() {
        const { jobs, today, teacherId } = this;
        const own = jobs.find((j) => j.id === teacherId);
        if (!own || !today) return null;
        const zone = this.data?.center?.timeZone;
        const later = (j: Job) => (Date.parse(j.at) > Date.parse(own.at) ? j : own); // two jobs are one person's since the later was joined
        const others = jobs.filter((j) => j !== own).map((j) => {
            const last = later(j);
            const day = dayAt(last.at, zone);
            return { id: j.id, name: this.nameOf(j.location), day, title: `Also works in ${this.nameOf(j.location)}`, since: `One person since ${monthDay(day)}, ${day.slice(0, 4)}.${last.by ? ` Joined by ${last.by}.` : ''}` };
        });
        const here = this.nameOf(own.location);
        const names = others.map((o) => o.name);
        const since = `on days since ${monthDay(others.map((o) => o.day).sort()[0])} too`;
        const what = others.length < 2
            ? `${here} and ${names[0]} no longer see “Not available” because of each other, ${since}.`
            : `${listed(names)} stay one person. ${here} no longer sees “Not available” because of them, nor they because of ${here}, ${since}.`;
        return { others, question: others.length < 2 ? 'Are these two people?' : `Is the card in ${here} someone else's?`, what: [what, 'Time out stays where it was entered.', this.numberGoesBack(own, jobs.filter((j) => j !== own))].filter(Boolean).join(' ') };
    }

    /** Which ID number goes back, as the door does it: this job's own when it was changed, else the others'. Whether someone has it by now, only the door knows. */
    numberGoesBack(own: Job, others: readonly Job[]): string {
        const now = this.data?.teachers?.find((t) => t.id === this.teacherId)?.employeeNumber?.trim();
        const changed = own.number === now ? others : [own];
        const [first] = changed;
        if (!now || !first || first.number === now) return '';
        return `Their ID number in ${listed(changed.map((j) => this.nameOf(j.location)))} goes back to ${first.number}, unless someone else has it by now.`;
    }

    get offersApart() {
        return !this.asking;
    }

    ask() {
        this.asking = true;
        this.focusNext = '[data-action="apart"]';
    }

    keep() {
        this.asking = false;
        this.focusNext = '[data-action="two-people"]';
    }

    askKeys(event: KeyboardEvent) {
        if (!this.sending && escapeKeeps(event)) this.keep();
    }

    takeApart() {
        const job = this.teacherId as Id;
        // isThere: a refusal that comes after this card has gone is said by the page instead.
        if (!this.sending) this.tell({ do: 'apart', job, isThere: () => this.isThere && this.teacherId === job });
    }

    // ---------- finding their other card ----------

    /** The departments they have no job in yet, once that is known; null when there is none, or it isn't. */
    get offers() {
        if (this.asking || !this.theirs?.jobs || !this.departments) return null;
        const taken = new Set([this.departments.here, ...this.jobs.map((j) => j.location)]);
        const left = this.departments.all.filter((d) => !taken.has(d.id));
        return left.length ? left : null;
    }

    get other() {
        const other = this.theirs?.other;
        return other && other.location === this.location ? other : null;
    }

    /** Everyone who works there or is still to start, by name; null until read. */
    get people() {
        const { other } = this;
        if (!other?.data || !other.today) return null;
        const { today } = other;
        return (other.data.teachers ?? []).filter((t) => !t.erased && !hasLeft(t, today)).map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME }))
            .sort((a, b) => compareNames(a.name, b.name) || (a.id < b.id ? -1 : 1));
    }

    get personLabel() {
        return `Person in ${this.nameOf(this.location)}`;
    }

    get chosenText() {
        return this.people?.find((p) => p.id === this.chosen)?.name ?? '';
    }

    get seeDisabled() {
        return !this.chosen || this.sending || this.theirs?.reading === true || this.other?.reading === true;
    }

    chooseDepartment(event: { target: { value: string } }) {
        this.location = event.target.value;
        this.clearPerson();
        if (this.location) this.tell({ do: 'cards', job: this.teacherId as Id, location: this.location });
    }

    clearPerson() {
        this.search = '';
        this.chosen = '';
    }

    typePerson(event: CustomEvent<{ search: string }>) {
        this.search = event.detail.search;
        this.chosen = exactMatch(this.people, this.search);
    }

    pickPerson(event: CustomEvent<{ id: Id }>) {
        this.chosen = event.detail.id;
        this.search = this.chosenText;
    }

    seeBoth() {
        if (!this.seeDisabled) this.tell({ do: 'compare', job: this.teacherId as Id, other: this.chosen });
    }

    // ---------- what is said ----------

    get status() {
        if (this.sending) return 'Saving…';
        const { theirs } = this;
        if ((theirs?.reading && !theirs.jobs) || this.other?.reading) return 'Loading…';
        const answer = theirs?.answer;
        if (!answer?.ok || this.asking) return '';
        return answer.did === 'join' ? 'They are one person from today.' : ['They are two people again.', answer.said, this.unsure].filter(Boolean).join(' ');
    }

    /** DATA-81: the details the door couldn't tell of, only as what both cards show. */
    get unsure() {
        const { said, unsure = [] } = this.theirs?.answer ?? {};
        if (!unsure.length) return '';
        const isOne = unsure.length === 1;
        return `Their ${listed(unsure)} ${isOne ? 'is' : 'are'} the same on their cards${said ? ' too' : ''}. If ${isOne ? 'it' : 'one'} belongs to the other person, change it.`;
    }

    get refused() {
        if (this.sending) return '';
        const { theirs } = this;
        return [theirs?.answer?.ok === false ? theirs.answer.message : '', theirs?.error, this.other?.error].filter(Boolean).join(' ');
    }

    askJobs() {
        if (this.teacherId) this.tell({ do: 'jobs', job: this.teacherId });
    }

    tell(work: PersonWork) {
        this.dispatchEvent(new CustomEvent('personwork', { detail: work }));
    }
}

/** The day it was there at this moment. */
function dayAt(at: string, zone: string | null | undefined): DateText {
    try {
        return todayIn(zone, Date.parse(at));
    } catch {
        return todayIn(undefined, Date.parse(at));
    }
}
