import { LightningElement, api } from 'lwc';
import { standInFor, groupStandInOptions, planDay } from 'c/kvellRules';
import { word, Word, count } from 'c/kvellWords';
import { whereWords, groupHeading, effectText, lostTimes, availableText, mayHaveChangedText, NOT_AVAILABLE } from 'c/kvellWhere';
import { spoken, NO_NAME } from 'c/kvellGrid';
import { shortDate, clock, toMinutes, toTime } from 'c/kvellDateTime';
import { NO_SAVES, send as track, settle, waiting, failedWords } from 'c/kvellSaveTracker';
import { ask, isAsked, escapeKeeps, NOT_ASKING } from 'c/kvellAskFirst';
import { takeOutChange } from 'c/kvellCoverSession';
import type { Records, Id, DateText, TimeText, Fact, StandInOption, StandInPiece, Stretch, Frozen } from 'kvell/types';
import type { Saves, Answer, Settled } from 'c/kvellSaveTracker';
import type { Asking } from 'c/kvellAskFirst';

/** A group with more people than this starts closed, with its count and Show (SHOW-164). */
export const OPEN_UP_TO = 8;

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]) {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function capital(text: string) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** a place, by its id, and the times there */
export type PlacePiece = { placeId: Id | null | undefined, start: TimeText, end: TimeText };

/** someone who could stand in, as the rules give them */
export type Option = StandInOption | Frozen<StandInOption>;

/** the absent teacher's day, and who could take it */
export type Worked = { pieces: readonly (StandInPiece | Frozen<StandInPiece>)[], options: readonly Option[] };

/**
 * R38, ACT-76, ACT-77, SHOW-161 (D163): a whole-day stand-in. When a teacher is absent the whole day,
 * the admin can put one person in their place: that person takes the absent teacher's day as Kvell
 * shows it, the same rooms and times; the absent teacher's break and planning stay gaps, so the break
 * cover around them is unchanged.
 *
 * Shown on Today for someone absent the whole day. With nobody in their place yet: the day the stand-in
 * would take ("They'd take Ana Example's day: Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM"),
 * then everyone active and not absent that day, any role, grouped by the facts for those times as
 * Assign cover groups them (SHOW-100; someone already in the absent teacher's room for part of the
 * day under "already in", R38) and alphabetical within each group, with Find. A big group starts
 * closed with its count and Show (SHOW-164). Each row is one line, their role and where they'd be
 * then, with any rooms choosing them would change, plus, when they can take only part of the day, what
 * would stay uncovered (SHOW-165); Details opens the rest: each place with its times, a break or
 * planning time lost, what choosing them would do (R4) and when they are available (R37). Plain
 * facts, never ranked, starred or suggested (D23). "Put in" sends one change (`standIn`) for the part
 * of the day they can take, saved and undone as one step.
 *
 * With someone in their place: who, and the times; "Take out" asks first (D108) and removes the
 * stand-in's covers as one change.
 *
 * R40 (D175): a teacher whose day is two shifts or more lists only those who can take the whole day.
 * When nobody can, each shift is offered on its own (SHOW-177): kvellStandInDay then shows one of these
 * for each shift (`shift`, the shift's start), with who is in for that shift, or who could take it and
 * Put in, as above for that shift alone.
 *
 * Inputs: `data` (the rules input), `date`, `teacherId` (the absent teacher), `shift` (R40: one shift,
 * by its start; none for the whole day), `saved` (the frame's answer to a change sent with a token).
 * Events: `save` { change } with its token.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellStandIn extends LightningElement {
    @api data: Records | undefined;
    @api date: DateText | undefined;
    @api teacherId: Id | undefined;
    /**
     * R40: one shift of the day, by its start
     */
    @api shift: TimeText | undefined;
    /**
     * SHOW-161: what was just done, said here when this stand-in was drawn anew by it
     */
    @api said: string | undefined;
    search = '';
    saves: Saves = NO_SAVES;
    status = '';
    failed = false; // the status line says a failure (SHOW-190)
    asking: Asking | null = NOT_ASKING;
    focusNext: string | null = null;
    answered: Answer | null | undefined = null;
    opened: Record<string, boolean> = {};
    detailed: Record<Id, boolean> = {};
    declare cache: { data: Records, date: DateText, teacherId: Id, shift: TimeText | undefined, worked: Worked } | undefined;

    @api
    get saved() {
        return this.answered;
    }
    /**
     * @param value nothing until a save is answered
     */
    set saved(value: Answer | null | undefined) {
        this.answered = value;
        // Each save sent from here carries who it is about and whether it takes them out (handlePut, handleTakeOut).
        const { saves, settled } = settle(this.saves, value) as { saves: Saves, settled: (Settled & { name: string, removing: boolean, also: string }) | null };
        if (!settled) return;
        this.saves = saves;
        const what = settled.removing ? `${settled.name} wasn't taken out` : `${settled.name} wasn't put in`;
        // R40: put in for one shift, said with its times.
        const part = this.part;
        const shift = part ? `, ${spoken(part.start, part.end)}` : '';
        this.failed = !settled.ok;
        this.status = settled.ok ? (settled.removing ? `Took ${settled.name} out of ${this.absentName}'s place${settled.also}.` : `Put ${settled.name} in for ${this.absentName}${shift}.`) : failedWords(what, settled.why);
    }

    /** The status line: what was done here, or (SHOW-161) what was done before this stand-in was drawn. */
    get statusShown() {
        return this.status || this.said || '';
    }

    /** SHOW-190: a failure is said in the warning's look, never in the status line's small grey words. */
    get statusClass() {
        return this.failed && this.status ? 'kv-status kv-warning' : 'kv-status kv-label';
    }

    /** SHOW-161: focus to this stand-in's heading, when it was drawn anew by a change sent from another. */
    @api
    focusHeading() {
        ((this.template as ShadowRoot).querySelector('[data-focus="heading"]') as HTMLElement | null)?.focus();
    }

    get words() {
        return this.data?.words;
    }

    nameOf(id: Id | null | undefined) {
        return (this.data?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || NO_NAME;
    }

    get absentName() {
        return this.nameOf(this.teacherId);
    }

    placeName(id: Id | null | undefined) {
        const place = (this.data?.rooms ?? []).find((r) => r.id === id) ?? (this.data?.programs ?? []).find((p) => p.id === id);
        return place?.name?.trim() || NO_NAME;
    }

    get busy() {
        return waiting(this.saves);
    }

    /** The rules' answer about this teacher's place that day, or null without the records, the day or the teacher. */
    get answer() {
        return this.data && this.date && this.teacherId ? standInFor(this.data, this.date, this.teacherId) : null;
    }

    /** R40: the shift this panel is for, as the rules give it; null for the whole day. */
    get part() {
        return this.shift ? (this.answer?.shifts.find((s) => s.start === this.shift) ?? null) : null;
    }

    /** The covers putting someone in their place that day (R40: in this shift's pieces), as the records hold them. */
    get current() {
        const covers = this.answer?.covers ?? [];
        const part = this.part;
        if (!part) return covers;
        return covers.filter((c) => part.pieces.some((p) => toMinutes(c.start) < toMinutes(p.end) && toMinutes(c.end) > toMinutes(p.start)));
    }

    /**
     * ACT-81: a shift's stand-in who is also in that teacher's place outside this shift comes out of all of
     * it (ACT-79), so Take out says every time: " (7:00 AM to 12:00 PM and 3:00 PM to 6:00 PM)"; '' otherwise.
     */
    get alsoTimes() {
        const part = this.part;
        if (!part || !this.hasStandIn) return '';
        const { teacherId } = this.current[0];
        const theirs = (this.answer?.covers ?? []).filter((c) => c.teacherId === teacherId).sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
        if (theirs.length === this.current.filter((c) => c.teacherId === teacherId).length) return '';
        return ` (${listed(theirs.map((c) => spoken(c.start, c.end)))})`;
    }

    get hasStandIn() {
        return this.current.length > 0;
    }

    /** TEACH-670 (HIST-29): Take out only when neither the absent teacher nor the one in their place was erased. */
    get canTakeOut() {
        const erased = new Set((this.data?.teachers ?? []).filter((t) => t.erased).map((t) => t.id));
        return !erased.has(this.teacherId as Id) && !this.current.some((c) => erased.has(c.teacherId));
    }

    /** "Sam Example is in for Ana Example: Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM." */
    get standInText() {
        const c = this.current;
        if (!c.length) return '';
        return `${this.nameOf(c[0].teacherId)} is in for ${this.absentName}: ${this.placesSaid(c.map((x) => ({ placeId: x.programId || x.roomId, start: x.start, end: x.end })))}.`;
    }

    /** SHOW-165: the part of the absent teacher's day the stand-in doesn't take: "Toddlers, 12:30 PM to 6:00 PM stays uncovered." */
    get uncoveredText() {
        const c = this.current;
        if (!c.length) return '';
        const left = [];
        // Covers are found only with the records, the day and the teacher (current), so each is there (the casts).
        // R40: a shift's panel says what is left of that shift only.
        for (const p of this.part?.pieces ?? standInFor(this.data as Records, this.date as DateText, this.teacherId as Id).pieces) {
            const placeId = p.programId || p.roomId;
            let cursor = toMinutes(p.start);
            const end = toMinutes(p.end);
            const mine = c.filter((x) => (x.programId || x.roomId) === placeId).map((x) => [toMinutes(x.start), toMinutes(x.end)]).sort((a, b) => a[0] - b[0]);
            for (const [from, to] of mine) {
                if (to <= cursor || from >= end) continue;
                if (from > cursor) left.push({ placeId, start: toTime(cursor), end: toTime(from) });
                cursor = Math.max(cursor, to);
            }
            if (cursor < end) left.push({ placeId, start: toTime(cursor), end: p.end });
        }
        return left.length ? `${this.placesSaid(left)} ${left.length > 1 ? 'stay' : 'stays'} uncovered.` : '';
    }

    get heading() {
        const part = this.part;
        if (!part) return `In ${this.absentName}'s place`;
        // R40: the usual shift's own times, and any of its pieces outside them.
        const extra = part.extra.length ? ` (and ${listed(part.extra.map((x) => spoken(x.start, x.end)))})` : '';
        return `In ${this.absentName}'s place, ${spoken(part.start, part.end)}${extra}`;
    }

    get worked() {
        if (!this.data || !this.date || !this.teacherId || this.hasStandIn) return { pieces: [], options: [] };
        if (this.cache?.data === this.data && this.cache.date === this.date && this.cache.teacherId === this.teacherId && this.cache.shift === this.shift) return this.cache.worked;
        // R40: one shift's pieces and who could take it, or the whole day's.
        const { pieces, options } = this.shift ? (this.part ?? { pieces: [], options: [] }) : standInFor(this.data, this.date, this.teacherId);
        const worked = { pieces, options };
        this.cache = { data: this.data, date: this.date, teacherId: this.teacherId, shift: this.shift, worked };
        return worked;
    }

    get hasPieces() {
        return this.worked.pieces.length > 0;
    }

    /** "They'd take Ana Example's day on Mon, Dec 7: Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM." */
    get dayText() {
        const pieces = this.worked.pieces.map((p) => ({ placeId: p.programId || p.roomId, start: p.start, end: p.end }));
        if (!pieces.length) return `${this.absentName} is in no ${word('room', this.words)} on ${shortDate(this.date)}, so there is no day to take.`;
        // R40: one shift; or a day of two shifts or more, where only those who can take it all are listed.
        if (this.shift) return `They'd take ${this.absentName}'s shift on ${shortDate(this.date)}: ${this.placesSaid(pieces)}.`;
        const whole = this.wholeFirst ? ' Who can take the whole day is listed first.' : '';
        return `They'd take ${this.absentName}'s day on ${shortDate(this.date)}: ${this.placesSaid(pieces)}. Their ${word('break', this.words)} and ${word('planning', this.words)} stay as they are.${whole}`;
    }

    /** Places in order, each with its times: "Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM; Threes 2, …". */
    placesSaid(pieces: readonly PlacePiece[]) {
        const order = [];
        const times: Map<Id | null | undefined, string[]> = new Map();
        for (const p of pieces) {
            if (!times.has(p.placeId)) {
                order.push(p.placeId);
                times.set(p.placeId, []);
            }
            // Set just above when it wasn't there (the cast).
            (times.get(p.placeId) as string[]).push(spoken(p.start, p.end));
        }
        const and = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0]);
        // Each place in order was set in times with it (the cast).
        return order.map((id) => `${this.placeName(id)}, ${and(times.get(id) as string[])}`).join('; ');
    }

    /**
     * @param event the Find box
     */
    handleFind(event: { target: { value: string } }) {
        this.search = event.target.value;
    }

    get findLabel() {
        return `Find ${word('teacher', this.words)}`;
    }

    get searching() {
        return this.search.trim() !== '';
    }

    /** R40, SHOW-177: a day of two shifts or more, as one stand-in: whoever can take it whole comes first. */
    get wholeFirst() {
        return !this.shift && (this.answer?.shifts.length ?? 0) > 1;
    }

    /** The groups' headings sit under a shift's h4 or a section's h4, so are h5; else under the day's h3. */
    get groupsLower() {
        return Boolean(this.shift) || this.wholeFirst;
    }

    get groups() {
        const typed = this.search.trim().toLowerCase();
        const shown = this.worked.options.filter((o) => !typed || (o.name?.trim() || NO_NAME).toLowerCase().includes(typed));
        // R40 (a recommendation): the whole-day takers' groups, then the others' as R38 lists them; nobody left out.
        const sections = this.wholeFirst
            ? [
                { prefix: '', lead: `Can take the whole day`, options: shown.filter((o) => !o.misses.length) },
                { prefix: 'part-', lead: `Can take part of it`, options: shown.filter((o) => o.misses.length) }
            ]
            : [{ prefix: '', lead: '', options: shown }];
        return sections.flatMap((section) => groupStandInOptions(section.options).map((g, i) => ({ ...g, key: `${section.prefix}${g.key}`, lead: i === 0 ? section.lead : '' }))).map((g) => {
            // R44: someone in a meeting then is with those away, and the heading says so.
            const meeting = g.options.some((o) => o.facts.some((f) => f.status === 'meeting'));
            const heading = this.groupWords(g.key.replace(/^part-/, ''), meeting);
            const n = g.options.length;
            // SHOW-164: a big group starts closed, with its count; finding someone opens every group.
            const big = n > OPEN_UP_TO;
            const open = !big || this.searching || Boolean(this.opened[g.key]);
            return {
                key: g.key,
                lead: g.lead,
                headingId: `stand-in-${g.key}`,
                listId: `stand-in-list-${g.key}`,
                title: `${heading} · ${n}`,
                spoken: `${heading}, ${count(n, 'teacher', this.words)}`,
                open,
                canToggle: big && !this.searching,
                expanded: String(open),
                toggleText: open ? 'Hide' : `Show ${n}`,
                // Only the first letter lowered, so a name in the heading keeps its capitals.
                toggleLabel: `${open ? 'Hide' : 'Show'} ${heading.charAt(0).toLowerCase()}${heading.slice(1)}, ${count(n, 'teacher', this.words)}`,
                // aria-controls names the list only while it is drawn.
                controls: open ? `stand-in-list-${g.key}` : null,
                rows: open ? g.options.map((o) => this.rowOf(o)) : []
            };
        });
    }

    /**
     * The groups' headings; "Already in Ana Example's room then" for the absent teacher's own rooms.
     * @param meeting someone in the group is in a meeting then
     */
    groupWords(key: string, meeting: boolean = false): string {
        // Keys come from the rules' COVER_GROUPS, each with a heading in kvellWhere's groupHeading (the cast).
        if (key !== 'here') return groupHeading(key, this.words, word('room', this.words), meeting) as string;
        const places = new Set(this.worked.pieces.map((p) => p.programId || p.roomId));
        return `Already in ${this.absentName}'s ${word(places.size > 1 ? 'rooms' : 'room', this.words)} then`;
    }

    /**
     * @param event a group's Show or Hide
     */
    handleToggleGroup(event: { currentTarget: { dataset: { group: string } } }) {
        const key = event.currentTarget.dataset.group;
        this.opened = { ...this.opened, [key]: !this.opened[key] };
    }

    /**
     * @param event a row's Details
     */
    handleDetails(event: { currentTarget: { dataset: { teacherId: Id } } }) {
        const id = event.currentTarget.dataset.teacherId;
        this.detailed = { ...this.detailed, [id]: !this.detailed[id] };
    }

    get noMatches() {
        return this.hasPieces && this.worked.options.length > 0 && this.groups.length === 0;
    }

    get noMatchText() {
        return `No ${word('teachers', this.words)} match.`;
    }

    get nobody() {
        return this.hasPieces && this.worked.options.length === 0;
    }

    get nobodyText() {
        return `No other active ${word('teachers', this.words)} that day.`;
    }

    /** How one fact's place reads in a stand-in's row: "in Threes 2", "already in Twos 1", "free", "on break". */
    placeWords(f: Fact | Frozen<Fact>) {
        if (f.status === 'inThisRoom') return `already in ${this.placeName(f.placeId)}`;
        if (f.status === 'onShift') return 'free';
        return whereWords(f, this.words, { name: (id) => this.placeName(id) }).said;
    }

    /**
     * SHOW-164: one person's row: one line (their role, where they'd be then, the rooms choosing them
     * would change), what would stay uncovered when they can take only part of the day (SHOW-165), and
     * Details: each place with its times, a break lost, what it would do, when they are available.
     */
    rowOf(o: Option) {
        const name = o.name?.trim() || NO_NAME;
        const role = o.role ? Word(o.role, this.words) : 'No role';
        const available = availableText(o.available);
        const kinds = [];
        const times: Map<string, string[]> = new Map();
        for (const f of o.facts) {
            const said = this.placeWords(f);
            if (!times.has(said)) {
                kinds.push(said);
                times.set(said, []);
            }
            // Set just above when it wasn't there (the cast).
            (times.get(said) as string[]).push(spoken(f.start, f.end));
        }
        // SHOW-160: someone with no place on the plan then who said when they are available reads just that.
        const offOnly = o.facts.length > 0 && o.facts.every((f) => f.status === 'notScheduled');
        // SHOW-821: someone who isn't available for some of it has a note saying so, and the line doesn't say it too.
        const elsewhere = kinds.filter((k) => k !== NOT_AVAILABLE.toLowerCase());
        let where;
        if (offOnly && available) where = available;
        else if (kinds.length === 1 && kinds[0] === 'free') where = 'Free for all those times';
        else where = capital(listed(elsewhere));
        const rooms = [...new Set(o.effects.map((e) => e.roomId))];
        const affects = rooms.length === 1 ? `Changes ${this.placeName(rooms[0])}` : rooms.length > 1 ? `Changes ${rooms.length} other ${word('rooms', this.words)}` : '';
        // Each kind was set in times with it (the cast).
        const lines = kinds.map((k, i) => ({ key: `f${i}`, text: `${capital(k)}, ${listed(times.get(k) as string[])}` }));
        if (available && !offOnly) lines.push({ key: 'available', text: available });
        const effects = o.effects.map((e, i) => ({ key: `e${i}`, ...effectText(e, this.words, (id) => this.placeName(id)) }));
        const lost = lostTimes(o.facts, this.words).map((l, i) => ({ key: `l${i}`, ...l }));
        const open = Boolean(this.detailed[o.teacherId]);
        const note = this.missText(o);
        // Said once: when the note begins with when they are available, the line doesn't say it too.
        const saidInNote = !where || (offOnly && available && note.startsWith('Available'));
        // SHOW-823: that their times may be a little old, for those the door names.
        const older = mayHaveChangedText(this.data, o.teacherId);
        const described = [`stand-in-summary-${o.teacherId}`, ...(note ? [`stand-in-note-${o.teacherId}`] : []), ...(older ? [`stand-in-older-${o.teacherId}`] : [])];
        return {
            teacherId: o.teacherId,
            name,
            summary: saidInNote ? role : `${role} · ${where}`,
            affects: affects ? ` · ${affects}` : '',
            summaryId: `stand-in-summary-${o.teacherId}`,
            note,
            noteId: `stand-in-note-${o.teacherId}`,
            older,
            olderId: `stand-in-older-${o.teacherId}`,
            describedBy: described.join(' '),
            lines,
            effects,
            hasEffects: effects.length > 0,
            lost,
            hasLost: lost.length > 0,
            open,
            expanded: String(open),
            detailsControls: open ? `stand-in-details-${o.teacherId}` : null,
            detailsId: `stand-in-details-${o.teacherId}`,
            detailsText: open ? 'Hide details' : 'Details',
            detailsLabel: `${open ? 'Hide details' : 'Details'} for ${name}`,
            cannot: o.takes.length === 0,
            label: `Put ${name} in for ${this.absentName}`
        };
    }

    /**
     * SHOW-165: someone who can take only part of the day, said plainly: "Available until 12:30 PM:
     * Twos 1 from 12:30 PM to 5:30 PM would stay uncovered.", "Out until 12:00 PM: …" or "Not available
     * from 1:00 PM: …" (R61, SHOW-821); '' when they can take all of it.
     */
    missText(o: Option) {
        if (!o.misses.length) return '';
        const pieces = this.worked.pieces;
        const first = toMinutes(pieces[0].start);
        const last = toMinutes(pieces[pieces.length - 1].end);
        const span = (a: Stretch, label: string) => {
            if (toMinutes(a.start) <= first) return `${label} until ${clock(a.end)}`;
            if (toMinutes(a.end) >= last) return `${label} from ${clock(a.start)}`;
            return `${label} ${spoken(a.start, a.end)}`;
        };
        const reasons: string[] = [];
        /** The times among these that take something from them, each as "Out until 12:00 PM". */
        const taking = (why: string, times: readonly Stretch[], say: (a: Stretch) => string) => {
            const missed = o.misses.filter((m) => m.why === why);
            reasons.push(...times.filter((a) => missed.some((m) => m.start < a.end && m.end > a.start)).map(say));
        };
        taking('absent', o.out, (a) => span(a, 'Out'));
        // R61: when they aren't available, as the day's plan has it; all of it needs no times.
        if (o.misses.some((m) => m.why === 'notHere')) {
            // A day with someone to put in has its records and its date (the casts).
            const mine = planDay(this.data as Records, this.date as DateText).teachers.find((t) => t.teacherId === o.teacherId);
            taking('notHere', (mine?.segments ?? []).filter((s) => s.place === 'notHere'), (a) => (toMinutes(a.start) <= first && toMinutes(a.end) >= last ? NOT_AVAILABLE : span(a, NOT_AVAILABLE)));
        }
        // When their availability falls wholly inside a time they are out or not available, that says it all.
        if (o.misses.some((m) => m.why === 'notAvailable') && !(o.available.length === 0 && reasons.length > 0)) {
            if (o.available.length === 1) reasons.push(span(o.available[0], 'Available'));
            else reasons.push(availableText(o.available) || 'Outside the hours they gave');
        }
        const why = reasons.join('; ');
        // R40: in one shift's list, none of that shift.
        if (!o.takes.length) return `${why}, so they can't take any of ${this.absentName}'s ${this.shift ? 'shift' : 'day'}.`;
        // Each place once, its stretches joined where one runs on into the next.
        const order = [];
        const byPlace: Map<Id | null | undefined, Stretch[]> = new Map();
        for (const m of o.misses) {
            const placeId = m.programId || m.roomId;
            if (!byPlace.has(placeId)) {
                order.push(placeId);
                byPlace.set(placeId, []);
            }
            // Set just above when it wasn't there (the cast).
            const list = byPlace.get(placeId) as Stretch[];
            const prev = list[list.length - 1];
            if (prev && prev.end === m.start) prev.end = m.end;
            else list.push({ start: m.start, end: m.end });
        }
        // Every place in order has its list, set with it (the cast).
        const said = order.map((id) => `${this.placeName(id)} from ${listed((byPlace.get(id) as Stretch[]).map((x) => `${clock(x.start)} to ${clock(x.end)}`))}`);
        return `${why}: ${said.join('; ')} would stay uncovered.`;
    }

    /**
     * @param event a row's Put in
     */
    handlePut(event: { currentTarget: { dataset: { teacherId: Id } } }) {
        if (this.busy) return;
        const teacherId = event.currentTarget.dataset.teacherId;
        const name = this.nameOf(teacherId);
        // SHOW-165: they take the part of the day they can; the rest stays uncovered and shows short in Coverage.
        const takes = this.worked.options.find((o) => o.teacherId === teacherId)?.takes ?? [];
        if (!takes.length) return;
        // At the click, the guard above holds them: worked gives a teacher something to take only with the
        // records, the day and the teacher, so past `if (!takes.length) return` all three are there (the casts).
        const part = this.part;
        // R40: a shift's stand-in says which shift, for its history.
        const standIn = {
            teacherId, standsInFor: this.teacherId, date: this.date, pieces: takes, blockIds: standInFor(this.data as Records, this.date as DateText, this.teacherId as Id).blockIds,
            ...(part ? { shift: { start: part.start, end: part.end } } : {})
        };
        const sent = track(this.saves, { type: 'standIn', standIn }, { name, removing: false, also: '' }, 'stand-in');
        this.saves = sent.saves;
        this.failed = false;
        this.status = 'Saving…';
        // SHOW-161: the button pressed goes away with the change, so focus moves to the heading, the status beneath it.
        this.focusNext = '[data-focus="heading"]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: sent.change } }));
    }

    get takeOutLabel() {
        return this.hasStandIn ? `Take ${this.nameOf(this.current[0].teacherId)} out of ${this.absentName}'s place${this.alsoTimes}` : '';
    }

    get confirming() {
        return isAsked(this.asking, 'take-out');
    }

    get question() {
        return this.hasStandIn ? `Take ${this.nameOf(this.current[0].teacherId)} out of ${this.absentName}'s place${this.alsoTimes}?` : '';
    }

    handleAskTakeOut() {
        this.asking = ask('take-out', this.question);
        this.focusNext = '[data-action="take-out"]';
    }

    handleKeep() {
        this.asking = NOT_ASKING;
        this.focusNext = '[data-action="ask-take-out"]';
    }

    handleKey(event: KeyboardEvent) {
        if (this.asking && escapeKeeps(event)) this.handleKeep();
    }

    handleTakeOut() {
        if (this.busy) return;
        this.asking = NOT_ASKING;
        // ACT-77: only the named person's covers in this teacher's place that day, never anyone else's.
        const standInId = this.current[0].teacherId;
        const change = takeOutChange(this.data, this.current[0]);
        const sent = track(this.saves, change, { name: this.nameOf(standInId), removing: true, also: this.alsoTimes }, 'stand-in');
        this.saves = sent.saves;
        this.failed = false;
        this.status = 'Saving…';
        // SHOW-161: the button pressed goes away with the change, so focus moves to the heading, the status beneath it.
        this.focusNext = '[data-focus="heading"]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: sent.change } }));
    }

    renderedCallback() {
        if (!this.focusNext) return;
        // The template is this component's shadow root, and focusNext names a heading or a button (the casts).
        const target = (this.template as ShadowRoot).querySelector(this.focusNext) as HTMLElement | null;
        this.focusNext = null;
        target?.focus();
    }
}
