import { LightningElement, api } from 'lwc';
import type { DateText, Id, Records, Teacher, UsualBlock } from 'kvell/types';
import type { Departments, Job, Person } from 'c/kvellPersonDesk';
import { openWeekdays, repeatOf } from 'c/kvellRules';
import { NO_NAME } from 'c/kvellGrid';
import { monthDay } from 'c/kvellDateTime';
import { listed } from 'c/kvellPeopleWords';
import { currentBlocks, blockWhat } from 'c/kvellUsualSchedule';
import { roleLabel } from 'c/kvellTeacherCard';

const SHORT_DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const NONE = 'None';

/** Days of the week in words: a run of three or more by its ends ("Mon to Thu"), any others each named ("Tue, Wed and Fri"). */
function daysInWords(days: readonly number[]): string {
    const isRun = days.length > 2 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
    return isRun ? `${SHORT_DAYS[days[0]]} to ${SHORT_DAYS[days[days.length - 1]]}` : listed(days.map((d) => SHORT_DAYS[d]));
}

/** Someone's usual week in a line: the days that go to the same places together, "Mon to Thu, Twos 1; Fri, Twos 2", then any chosen dates' places. */
export function usualWeek(data: Records, teacherId: Id, today: DateText): string {
    const placed = currentBlocks(data, teacherId, today)
        .filter((b) => b.kind === 'room' || b.kind === 'onShift')
        .sort((a, b) => (a.start < b.start ? -1 : 1));
    const places: (blocks: readonly UsualBlock[]) => string = (blocks) => listed([...new Set(blocks.map((b) => blockWhat(b, data)))]);
    const byPlaces = new Map<string, number[]>();
    for (const day of openWeekdays(data.center)) {
        const where = places(placed.filter((b) => repeatOf(b) === 'weekly' && Number(b.weekday) === day));
        if (where) byPlaces.set(where, [...byPlaces.get(where) ?? [], day]);
    }
    const dated = places(placed.filter((b) => repeatOf(b) === 'dates'));
    return [...[...byPlaces].map(([where, days]) => `${daysInWords(days)}, ${where}`), ...(dated ? [`On chosen dates, ${dated}`] : [])].join('; ') || NONE;
}

/**
 * Two cards side by side (docs/engineering/access-one-person.md, D320): the teacher's whose card was open and the one chosen in another
 * department, before whoever asks says they are one person. It points out nothing that matches, and only asks: which ID number stays,
 * and yes. Who may, and whether it can be, is the door's to say, and its refusal is shown as it said it.
 *
 * Inputs: `data` and `today` (this department's), `teacherId`, `person` (kvellPersonDesk, its `comparing` there). Events: `join` { keep },
 * the id of the one whose ID number stays; and `cancel`, by its button or Escape.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellOnePerson extends LightningElement {
    @api data: Records | undefined;
    @api today: DateText | undefined;
    @api teacherId: Id | null = null;
    _person: Person | null = null;
    keep: Id | '' = '';
    focusNext: string | null = '[data-title]';

    @api
    get person(): Person | null {
        return this._person;
    }
    set person(value: Person | null) {
        // A refusal just given takes the focus, since the button pressed was out of reach meanwhile.
        if (value?.answer?.message && value.answer !== this._person?.answer) this.focusNext = '[data-refused]';
        this._person = value;
    }

    get view() {
        const { data, today, teacherId, person } = this;
        const departments = data?.['departments'] as Departments | undefined; // departmentsOf gave it (the cast)
        const { comparing, other } = person ?? {};
        const mine = data?.teachers?.find((t) => t.id === teacherId);
        const theirs = other?.data?.teachers?.find((t) => t.id === comparing?.other);
        if (!data || !today || !departments || !comparing || !other?.data || !other.today || !mine || !theirs) return null;
        const nameOf: (id: Id) => string = (id) => departments.all.find((d) => d.id === id)?.name ?? '';
        const cards = [
            cardOf(mine, data, today, departments.here, person?.jobs ?? [], nameOf),
            cardOf(theirs, other.data, other.today, other.location, comparing.jobs, nameOf)
        ];
        const all = [...new Set([departments.here, other.location, ...[...person?.jobs ?? [], ...comparing.jobs].map((j) => j.location)])].map(nameOf);
        const isTwo = all.length === 2;
        return {
            cards,
            numbers: cards.map((c) => ({ id: c.key, label: `${c.number}, from ${c.department}`, checked: this.keep === c.key })),
            from: `From today, ${monthDay(today)}, ${listed(all)} each see`,
            when: `and the times when ${isTwo ? 'the other' : 'another'} has them, or when they are out.`,
            stay: isTwo ? 'both cards stay' : 'the cards stay'
        };
    }

    get sending() {
        return this.person?.sending === true;
    }

    get yesDisabled() {
        return this.sending || !this.keep;
    }

    get hint() {
        if (this.sending) return 'Saving…';
        return this.keep ? '' : 'Choose an ID number first.';
    }

    /** The door's own words, or nothing. */
    get refused() {
        const answer = this.person?.answer;
        return !this.sending && answer?.ok === false ? answer.message ?? '' : '';
    }

    renderedCallback() {
        if (!this.focusNext || !this.view || this.sending) return;
        const target = (this.template as ShadowRoot).querySelector(this.focusNext) as HTMLElement | null;
        this.focusNext = null;
        target?.focus();
    }

    choose(event: { target: { value: string } }) {
        this.keep = event.target.value;
    }

    join() {
        if (!this.yesDisabled) this.dispatchEvent(new CustomEvent('join', { detail: { keep: this.keep } }));
    }

    cancel() {
        if (!this.sending) this.dispatchEvent(new CustomEvent('cancel'));
    }

    keys(event: KeyboardEvent) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.cancel();
    }
}

/** One of the two cards, in its own department's words. */
function cardOf(t: Teacher, data: Records, today: DateText, location: Id, jobs: readonly Job[], nameOf: (id: Id) => string) {
    const name = t.name?.trim() || NO_NAME;
    const department = nameOf(location);
    const role = roleLabel(t.role, data.words);
    const elsewhere = jobs.filter((j) => j.id !== t.id).map((j) => nameOf(j.location));
    const number = t.employeeNumber?.trim() || NONE;
    const facts = [
        ['mobile', 'Mobile', t.mobile?.trim() || NONE],
        ['email', 'Email', t.email?.trim() || NONE],
        ['number', 'ID number', number],
        ['week', 'Usual week', usualWeek(data, t.id, today)],
        ...(elsewhere.length ? [['elsewhere', 'Also works in', listed(elsewhere)]] : [])
    ].map(([key, title, value]) => ({ key, name: title, value }));
    return { key: t.id, name, department, number, where: `${department} · ${role}`, label: `${name}, ${department}`, facts };
}
