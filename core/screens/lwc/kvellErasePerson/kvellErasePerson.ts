import { LightningElement, api } from 'lwc';
import { word, aWord, plural } from 'c/kvellWords';
import { escapeKeeps } from 'c/kvellAskFirst';
import { PART } from 'c/kvellPart';
import type { Records, Id, DateText, Teacher } from 'kvell/types';
import type { Departments, Job, Person, PersonWork } from 'c/kvellPersonDesk';

let tokens = 0; // each erasure's own token, so only the answer to it settles it

/** DATA-67: what an erased person is called everywhere (the door names them so). */
export const FORMER = 'Former teacher';

/** HIST-25: a person's name as the door compares it: spaces squeezed, letter case ignored (memoryDoor's sameName). */
export const sameName = (a: unknown, b: unknown): boolean => String(a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * HIST-25, TEACH-668: inactive as the door means it for erasing: made inactive (Active__c false), or inactive from a
 * day on or before `today` (the location's clock). Only for such a person does the card hold "Erase this person".
 */
export const isInactive = (t: Teacher, today: DateText | null | undefined): boolean => t.active === false || Boolean(today && t.inactiveFrom && t.inactiveFrom <= today);

/** TEACH-670: the one line under "Former teacher" once a person's details were erased. */
export const ERASED = "This person's details were erased.";

/**
 * TEACH-670, HIST-30: that line after an erasure just answered, with whatever more the door's answer (`said`) tells
 * beyond "Erased a person's details." (where their name was left, a copy not cleared yet), never the same thing twice.
 */
export function erasedLine(said: unknown): string {
    const more = String(said ?? '').trim().replace(/^Erased a person's details\.?\s*/, '');
    return more ? `${ERASED} ${more}` : ERASED;
}

/**
 * HIST-25, TEACH-668: what stands in the way of erasing `t` on `today` (the location's clock), in the door's own
 * words and order, without its "Nothing was erased.": still active, then what is planned for them from today on
 * (covers, their own or standing in for them; usual blocks and meeting places not ended; open time-off requests;
 * one-day changes), each kind counted when more than one. Empty when nothing is in the way. The records held are
 * only a window of dates, so the door may still find a cover further on, and its refusal says so.
 */
export function inTheWay(data: Records, t: Teacher, today: DateText): string[] {
    const name = t.name?.trim() || 'This person';
    const out = [];
    if (!isInactive(t, today)) out.push(`${name} is still active. Make them inactive first.`);
    const upTo: (r: { effectiveUntil?: DateText | null }) => boolean = (r) => !r.effectiveUntil || r.effectiveUntil >= today;
    const found = ([
        [(data.covers ?? []).filter((c) => (c.teacherId === t.id || c.standsInFor === t.id) && c.date >= today).length, 'a cover from today on', 'covers from today on'],
        [(data.usualBlocks ?? []).filter((b) => b.teacherId === t.id && upTo(b)).length, `${aWord('usualSchedule', data.words)} block`, `${word('usualSchedule', data.words)} blocks`],
        [(data.requests ?? []).filter((r) => r.teacherId === t.id && r.status === 'new').length, 'an open time-off request', 'open time-off requests'],
        [(data.meetings ?? []).filter((m) => m.teacherId === t.id && upTo(m)).length, 'a meeting place', 'meeting places'],
        [(data.dayChanges ?? []).filter((d) => d.teacherId === t.id && d.date >= today).length, 'a one-day change', 'one-day changes']
    ] as [number, string, string][])
        .filter(([n]) => n > 0)
        .map(([n, one, many]) => (n === 1 ? one : `${n} ${many}`));
    if (found.length) out.push(`${name} still has ${found.length < 2 ? found[0] : `${found.slice(0, -1).join(', ')} and ${found.at(-1)}`}. Take those off first.`);
    return out;
}

// ---------- names as the door matches them (HIST-30) ----------
/** HIST-30: the spaces every keeper trims and splits a name at (memoryDoor's SPACE). */
const SPACE = '[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const OUTER = new RegExp(`^${SPACE}+|${SPACE}+$`, 'g');
/** HIST-30: the apostrophes that count alike: straight ('), and curly (U+2018, U+2019). */
const APOSTROPHES = "'\u2018\u2019";
/**
 * a name as text, spaces at either end left out
 */
const nameText: (v: unknown) => string = (v) => (v === null || v === undefined ? '' : String(v).replace(OUTER, ''));
const escaped: (s: string) => string = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * the character (a whole code point) at `i`
 */
const pointAt: (s: string, i: number) => string | undefined = (s, i) => (i >= 0 && i < s.length ? String.fromCodePoint(s.codePointAt(i) as number) : undefined);
/** The character (a whole code point) ending just before `i` in `s`, or undefined at its start. */
function pointBefore(s: string, i: number): string | undefined {
    if (i <= 0) return undefined;
    const low = s.charCodeAt(i - 1);
    const high = i >= 2 ? s.charCodeAt(i - 2) : 0;
    return low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? s.slice(i - 2, i) : s[i - 1];
}
/**
 * a letter, a digit or a mark joined to a letter: what makes a word longer
 */
const wordy: (ch: string | undefined) => boolean = (ch) => ch !== undefined && /[\p{L}\p{N}\p{M}]/u.test(ch);
const apostrophe: (ch: string | undefined) => boolean = (ch) => ch !== undefined && APOSTROPHES.includes(ch);
/**
 * HIST-30: the words of a name, split at any spaces
 */
const nameWords: (name: unknown) => string[] = (name) => nameText(name).split(new RegExp(`${SPACE}+`)).filter(Boolean);

/**
 * HIST-30: whether a name found at text[start, end) stands whole: no letter, digit or hyphen touches either end, nor an
 * apostrophe that joins it to a letter ("O'Kim Sample", "Kim Sample'son" are other names); "'s" or a bare apostrophe
 * after it is its possessive ("Kim Sample's", "Kim Sample'").
 */
function standsWhole(text: string, start: number, end: number): boolean {
    const before = pointBefore(text, start);
    if (wordy(before) || before === '-') return false;
    if (apostrophe(before) && wordy(pointBefore(text, start - 1))) return false;
    const after = pointAt(text, end);
    if (wordy(after) || after === '-') return false;
    if (!apostrophe(after) || !wordy(pointAt(text, end + 1))) return true;
    return /^[sS]$/.test(pointAt(text, end + 1) ?? '') && !wordy(pointAt(text, end + 2)) && pointAt(text, end + 2) !== '-';
}

/**
 * HIST-30: where `name` stands whole in `text`, as [start, end) pairs, first to last, as the door finds it: its words
 * with any spaces between them, letter case ignored, straight and curly apostrophes alike (wholeNameAt in core/door/wholeName.ts).
 */
export function wholeNameAt(text: unknown, name: unknown): [number, number][] {
    const found: [number, number][] = [];
    const words = nameWords(name);
    if (typeof text !== 'string' || !words.length) return found;
    const pattern = new RegExp(words.map((w) => escaped(w).replace(/['\u2018\u2019]/g, "['\\u2018\\u2019]")).join(`${SPACE}+`), 'giu');
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
        if (standsWhole(text, m.index, m.index + m[0].length)) found.push([m.index, m.index + m[0].length]);
        else pattern.lastIndex = m.index + ((text.codePointAt(m.index) as number) > 0xffff ? 2 : 1);
    }
    return found;
}

/**
 * HIST-30, TEACH-669: two names are the same name as the door compares them: the one is the other whole (letter case
 * and spaces ignored, straight and curly apostrophes alike). The one test the warning uses for "the same name".
 */
export function namesEqual(a: unknown, b: unknown): boolean {
    const whole = nameText(b);
    return wholeNameAt(whole, a).some(([start, end]) => start === 0 && end === whole.length);
}

/** HIST-30: a longer name that holds `name` whole ("Kim Sample Room" holds "Kim Sample"; "Mary-Kim Sample" doesn't). */
export const holdsName = (longer: unknown, name: unknown): boolean => !namesEqual(name, longer) && wholeNameAt(nameText(longer), name).length > 0;

/**
 * "a", "a and b", "a, b and c"
 */
const listed: (items: string[]) => string = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/**
 * TEACH-669, HIST-30: said before the overseer can go on when the name will be left in other people's text, from the
 * records held now (the door looks at earlier names too, and its answer says what it found): the name is one word, or
 * another teacher, a room, a program or an age group of the location has the same name (namesEqual, as the door
 * compares names). Empty otherwise.
 */
export function nameLeft(data: Records, t: Teacher): string {
    const tail = "so it will be left in other people's messages and notes.";
    if (nameWords(t.name).length < 2) return `This name is one word, ${tail}`;
    const has: (list: { name?: string | null }[] | undefined) => boolean = (list) => (list ?? []).some((r) => namesEqual(r.name, t.name));
    const same = [
        (data.teachers ?? []).some((o) => o.id !== t.id && namesEqual(o.name, t.name)) ? `another ${word('teacher', data.words)}` : '',
        has(data.rooms) ? aWord('room', data.words) : '',
        has(data.programs) ? 'a program' : '',
        has(data.ageGroups) ? aWord('ageGroup', data.words) : ''
    ].filter(Boolean);
    if (!same.length) return '';
    const who = listed(same);
    return `${who[0].toUpperCase()}${who.slice(1)} here ${same.length < 2 ? 'has' : 'have'} the same name, ${tail}`;
}

/** HIST-34: how many places are named before counting the rest. */
const NAMED_PLACES = 3;

/**
 * TEACH-669, HIST-34: the rooms, special programs and age groups of the location whose name holds the person's name
 * now (a longer name the door leaves whole), rooms first, then programs, then age groups, each in their order; none
 * when the door won't look for the name at all (nameLeft says why).
 */
export function placesHolding(data: Records, t: Teacher): { kind: 'room' | 'program' | 'ageGroup', name: string }[] {
    if (nameLeft(data, t)) return [];
    const lists: ['rooms' | 'programs' | 'ageGroups', 'room' | 'program' | 'ageGroup'][] = [
        ['rooms', 'room'],
        ['programs', 'program'],
        ['ageGroups', 'ageGroup']
    ];
    return lists.flatMap(([list, kind]) =>
        ((data[list] ?? []) as { name?: string | null }[]).map((r) => ({ kind, name: nameText(r.name) })).filter((p) => p.name && holdsName(p.name, t.name))
    );
}

/**
 * TEACH-669, HIST-34: the warning's line for the places whose name holds theirs, naming the places and the screens
 * exactly as the answer's "Their name is still in …" does (the center's words, three at most then "N more"), said
 * ahead: "Their name is in the room Ana Example Room, so it will stay there until you rename it in Rooms. Messages and history that mention it keep the old name." Empty
 * when there are none.
 */
export function placesLine(data: Records, t: Teacher): string {
    const places = placesHolding(data, t);
    if (!places.length) return '';
    const words = data.words;
    const kindWord = { room: word('room', words), program: word('program', words), ageGroup: word('ageGroup', words) };
    const named = places.slice(0, NAMED_PLACES).map((p) => `the ${kindWord[p.kind]} ${p.name}`);
    if (places.length > NAMED_PLACES) named.push(`${places.length - NAMED_PLACES} more`);
    const rooms = word('rooms', words);
    const screens = [];
    if (places.some((p) => p.kind !== 'program')) screens.push(rooms.charAt(0).toUpperCase() + rooms.slice(1));
    if (places.some((p) => p.kind === 'program')) screens.push('Calendar');
    return `Their name is in ${listed(named)}, so it will stay there until you rename ${places.length === 1 ? 'it' : 'them'} in ${listed(screens)}.${places.length === 1 ? ' Messages and history that mention it keep the old name.' : ' Messages and history that mention them keep the old names.'}`;
}

/** TEACH-669, HIST-34: the warning's one general line about what may remain. */
export const MAY_REMAIN = 'Kvell removes the details it can find; names and numbers written another way, or shared with other people, may remain, and Kvell tells you what it knows it left.';

/** the answer to an erasure sent */
export type Saved = { token?: unknown, ok?: boolean, error?: unknown, said?: unknown };

/**
 * "Erase this person" (TEACH-668, TEACH-669, D282, D291): the last section of a teacher's card, which the card holds
 * only for an inactive person (isInactive) not erased, and only for someone who may erase (`canErase`, ACCESS-52).
 * With anything planned for them from today on it says what is in the way and offers nothing. Otherwise its button
 * opens the shared question box (kv-ask), the button hidden while it is open, with the warning: what goes, what
 * stays, what Kvell can't reach, what may remain (MAY_REMAIN), "This can't be undone.", the hours for payroll first, a notice
 * when their name will be left in other people's text or is held in a room's, program's or age group's name
 * (placesLine), and the person's name to type; the erasure is sent once, with a token, only when
 * the name typed matches (as the door compares it), "Erasing…" said until the answer to that token. A refusal is
 * said in the door's words, which take the focus; done, the card says it in one line under "Former teacher"
 * (TEACH-670), so this says nothing more. Keep and Escape send nothing and bring the button back, focused.
 *
 * DATA-82: whoever opens several departments has the person's other jobs asked for as the question opens, again with new records and
 * after every refusal, and can't go on until they are read. The door gives them only to someone who opens every department of theirs:
 * the warning then names the others, and the erasure says which jobs were shown (`jobs`). To anyone else it is as if there were none.
 *
 * Inputs: `data` (the records held, with `departments` for whoever opens several), `teacherId`, `today` (the location's own today),
 * `saved` { token, ok, error, said }, `person` (kvellPersonDesk's, with their jobs).
 * Events: `erase` { change: { type: 'erase', teacherId, name, token, jobs? } }, which the card sends on as a change; `personwork`, a PersonWork.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellErasePerson extends LightningElement {
    @api person: Person | null | undefined;
    @api teacherId: Id | undefined;
    @api today: DateText | undefined;
    asking = false;
    typed = '';
    /**
     * the erasure sent, waiting for its answer
     */
    token: string | null = null;
    /** What the last erasure's answer said, or "Erasing…" while it waits. */
    status = '';
    /**
     * what takes focus once drawn
     */
    focusAfter: string | null = null;
    _saved: Saved | undefined;
    _data: Records | undefined;

    @api
    get data(): Records | undefined {
        return this._data;
    }
    set data(value) {
        const isNew = value !== this._data;
        this._data = value;
        if (isNew && this.asking && !this.sent) this.askJobs();
    }

    @api
    get saved(): Saved | undefined {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (!value?.token || value.token !== this.token) return;
        this.token = null;
        // TEACH-669: a refusal in the door's words, focused, leaving everything as it was, the question still open;
        // done, the card's own line says so (TEACH-670), never this as well.
        if (value.ok) {
            this.status = '';
            this.asking = false;
            this.typed = '';
            return;
        }
        this.status = String(value.error || "That person's details weren't erased. Nothing was erased.");
        this.focusAfter = '[data-erase-status]';
        this.askJobs();
    }

    // ---------- their jobs in other departments (DATA-82) ----------

    get departments(): Departments | undefined {
        return this.data?.['departments'] as Departments | undefined; // departmentsOf gave it (the cast)
    }

    askJobs() {
        if (this.departments && this.teacherId) this.dispatchEvent(new CustomEvent<PersonWork>('personwork', { detail: { do: 'jobs', job: this.teacherId } }));
    }

    /** What is held of this teacher; nothing while it is another's. */
    get theirs(): Person | null {
        return this.departments && this.person?.job === this.teacherId ? (this.person ?? null) : null;
    }

    /** Their jobs as last read, for whoever opens several departments; null until they are, and while they are read again. */
    get jobs() {
        const { theirs } = this;
        return theirs && !theirs.reading ? theirs.jobs : null;
    }

    get isUnread() {
        return Boolean(this.departments) && !this.jobs;
    }

    get unreadWhy() {
        return this.isUnread && this.theirs && !this.theirs.reading ? this.theirs.error : '';
    }

    get isLoading() {
        return this.isUnread && !this.unreadWhy;
    }

    /** DATA-82: the other departments it takes them out of, by name; every one of theirs where the page shows them in none (People and access). */
    get elsewhere() {
        const others = (this.jobs ?? []).filter((j) => j.id !== this.teacherId);
        if (!others.length) return '';
        const { here, all = [] } = this.departments ?? {};
        const named = (jobs: readonly Job[]) => listed(jobs.map((j) => all.find((d) => d.id === j.location)?.name || 'another department'));
        if (!here) return `They work in ${named(this.jobs ?? [])}. Erasing takes their details away in ${others.length < 2 ? 'both' : 'all of them'}.`;
        return `They also work in ${named(others)}. Erasing takes their details away there too.`;
    }

    get teacher(): Teacher | undefined {
        return (this.data?.teachers ?? []).find((t) => t.id === this.teacherId);
    }

    get erased() {
        return Boolean(this.teacher?.erased);
    }

    /** What is in the way, each a line; nothing while erased (said apart) or with no day to judge from. */
    get blocks() {
        const t = this.teacher;
        if (!t || t.erased || !this.today || !this.data) return [];
        return inTheWay(this.data, t, this.today).map((text, i) => ({ key: String(i), text }));
    }

    get hasBlocks() {
        return this.blocks.length > 0;
    }

    /** Offered only for someone not erased with nothing in the way (or while an erasure of them still waits). */
    get offered() {
        return Boolean(this.teacher) && !this.erased && (!this.hasBlocks || this.sent);
    }

    /** TEACH-669: the first button only while the warning is closed, so it never sits greyed out over the warning. */
    get showStart() {
        return !this.asking;
    }

    get name() {
        return this.teacher?.name?.trim() || '';
    }

    get sent() {
        return this.token !== null;
    }

    get goes() {
        return `Erasing takes away ${this.name}'s name, email, mobile and ID number, the reasons for their time out, what they wrote in requests and the messages to them, and their name in the history, messages and notes.`;
    }

    get stays() {
        return `Their schedule, covers and time out dates stay, so past weeks and ${plural('ratio', this.data?.words)} still add up, shown as "${FORMER}".`;
    }

    get unreached() {
        return `Kvell can't reach files and spreadsheets already downloaded, printed pages, or messages already sent. Opening an older Kvell file brings the person back. Kvell also can't reach ${PART.hostCopies}.`;
    }

    /** TEACH-669: the hours for payroll first, where the center works them out (Time off's Hours, LEAVE-500). */
    get hoursFirst() {
        return this.data?.center?.payrollHours
            ? `Download their hours for payroll first if your ${word('center', this.data?.words)} must keep them.`
            : `Keep whatever your ${word('center', this.data?.words)} must keep for payroll first.`;
    }

    get notice() {
        const t = this.teacher;
        return t && this.data ? nameLeft(this.data, t) : '';
    }

    /** TEACH-669, HIST-34: the rooms, programs and age groups whose name holds theirs, said before going on. */
    get places() {
        const t = this.teacher;
        return t && this.data ? placesLine(this.data, t) : '';
    }

    get mayRemain() {
        return MAY_REMAIN;
    }

    get typeLabel() {
        return `Type ${this.name} to erase their details`;
    }

    get yesLabel() {
        return `Erase ${this.name}'s details`;
    }

    /** TEACH-669: unavailable until the name typed matches, ignoring letter case and extra spaces, until their other jobs are read, and while one waits. */
    get yesDisabled() {
        return this.sent || this.isUnread || !sameName(this.typed, this.teacher?.name);
    }

    start() {
        this.asking = true;
        this.status = '';
        this.focusAfter = '[data-field="erase-name"]';
        this.askJobs();
    }

    keep() {
        if (this.sent) return;
        this.asking = false;
        this.typed = '';
        this.focusAfter = '[data-action="erase"]';
    }

    keys(event: KeyboardEvent) {
        if (!this.sent && escapeKeeps(event)) this.keep();
    }

    type(event: { target: { value: string } }) {
        this.typed = event.target.value;
    }

    /** TEACH-669, HIST-25: sent once, with a token; Enter in the name does the same. */
    erase() {
        if (this.yesDisabled) return;
        this.token = `erase-${++tokens}`;
        const ids = (this.jobs ?? []).map((j) => j.id).filter((id) => id !== this.teacherId);
        this.status = 'Erasing…';
        this.dispatchEvent(new CustomEvent('erase', { detail: { change: { type: 'erase', teacherId: this.teacherId, name: this.typed, token: this.token, ...(ids.length ? { jobs: [this.teacherId, ...ids] } : {}) } } }));
    }

    nameKey(event: KeyboardEvent) {
        if (event.key === 'Enter') this.erase();
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        // A screen with its own shadow root (not light DOM), so it has a template.
        const root = this.template as NonNullable<typeof this.template>;
        const target = root.querySelector(this.focusAfter) as HTMLElement | null;
        this.focusAfter = null;
        if (target) target.focus();
    }
}
