import { LightningElement, api } from 'lwc';
import { usualRoomBlocks, specialDaysOn, dayStatus, onRulesBack } from 'c/kvellRules';
import { startDay, backToWeek } from 'c/kvellRoundUp';
import { heldDay } from 'c/coverageHeld';
import { PX_PER_MINUTE, timeRange, hourMarks, coverageColumn, spoken, weekDays, closedDayText, unworkableText, unworkableShort } from 'c/kvellGrid';
import { plannedAway, NOT_AVAILABLE } from 'c/kvellWhere';
import { word, Word } from 'c/kvellWords';
import { sheetOf } from 'c/kvellKinds';
import { nameOf, youngestFirst, childText, napText } from 'c/kvellRoomFacts';
import { weekLabel, longDate, shortDate, addDays, weekdayOf, toMinutes, checkTimes } from 'c/kvellDateTime';
import { compareNames } from 'c/coveragePlaces';
import { tellBar } from 'c/kvellBar';
import type { Records, Room, Center, DayPlan, Frozen, UsualRoomBlock, Id, DateText, TimeText, Stretch } from 'kvell/types';
import type { HeldDay } from 'c/coverageHeld';

const GUTTER_PX = 64;
const DAY_PX = 96; // a day's narrowest column; days share any room left over

export type Input = { data: Records | undefined, today: DateText | undefined, roomId: Id | undefined, weeks: number };

/** what the template draws: only `ready` until the records and today are there */
export type View = { ready: boolean, missing?: string, facts?: string[], factsTitle?: string, monday?: DateText, weekLabel?: string, inactive?: string, firstUnloaded?: DateText, columns?: object[], hourLabels?: unknown[], hourLines?: unknown[], gridStyle?: string, bodyStyle?: string };

/** a stretch of the room's coverage column (kvellGrid's coverageColumn) */
export type Drawn = { title: string, ariaLabel: string, actionable?: boolean, className: string };

export type Who = { present: string, absent: string, away: string };

/**
 * One room's week (D42), like Shoresh's group view: the center's open days across the top (as one
 * teacher's week shows them), time down the left (D69) with the grid's hour lines (D56), in the
 * grid's look (D80, D81). Each day is the room's coverage column exactly as the
 * day grid draws it (D67, D70), worked out by the rules (planDay); closed days say so. Unlike the
 * day grid, each stretch also says who is in the room (covers marked) and who from the room is
 * absent, never why (spec 5.2, D25, D67). Under the week bar, one muted line gives the room's age
 * groups and ratios, child count and nap window (U13). Choosing an under (or no-lead) stretch opens that day with Assign cover;
 * Kvell never suggests who (D23): it names only who is in the room, or absent or not available when they would be. For a screen
 * reader each day is a list named by its date, without the stretches before opening and after
 * closing. Previous and next week are links; "This week" is shown chosen while it shows.
 *
 * Inputs: `data`, `today`, `roomId`.
 * Events: `openday` { date, roomId, start?, end? }; `navigate` { screen: 'rooms' };
 * `needdata` { date } (passed on by the frame, kvellApp) with the first day of the week shown that the
 * records don't cover yet, so whatever holds them loads from there (it loads only for a date
 * outside what it holds, so the Monday alone isn't enough when only the week's end is missing).
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellRoomWeek extends LightningElement {
    input: Input = { data: undefined, today: undefined, roomId: undefined, weeks: 0 };
    view: View = { ready: false };
    asked: DateText | null = null;
    declare stopRulesBack: (() => boolean) | undefined;

    @api
    get data() {
        return this.input.data;
    }
    set data(value: Records | undefined) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value: DateText | undefined) {
        this.change({ today: value });
    }

    @api
    get roomId() {
        return this.input.roomId;
    }
    set roomId(value: Id | undefined) {
        this.change({ roomId: value, weeks: 0 });
    }

    // ACT-2: drawn again once the rules are back after a stop (heldDay said so meanwhile).
    connectedCallback() {
        this.stopRulesBack = onRulesBack(() => this.change({}));
    }

    disconnectedCallback() {
        this.stopRulesBack?.();
    }

    change(changes: Partial<Input>) {
        this.input = { ...this.input, ...changes };
        this.view = layOut(this.input);
    }

    renderedCallback() {
        if (this.view.ready) tellBar(this, this.bar);
        const date = this.view.firstUnloaded;
        if (!date || date === this.asked) return;
        this.asked = date;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
    }

    /**
     * D218, D223: what the room's week puts in the frame's top bar, once the room is found: the week
     * between Coverage's arrows, with the Today button back to this week (today's, or the next open day's, D214). Its name is the bar's title;
     * its facts are in the side panel; nothing to change it here (room setup is on Rooms).
     */
    get bar(): import('c/kvellBar').Bar {
        const { facts, weekLabel: label } = this.view;
        if (!facts || this.view.missing) return {};
        return {
            dates: { label: label as string, previous: 'Previous week', next: 'Next week', group: 'Choose a week', today: backToWeek(this.input.data, this.input.today as DateText), away: this.input.weeks !== 0 }
        };
    }

    /** A press in the top bar (D218). */
    @api
    barAction(key: string) {
        if (key === 'previous') this.previousWeek();
        else if (key === 'next') this.nextWeek();
        else if (key === 'today') this.thisWeek();
    }

    previousWeek() {
        this.change({ weeks: this.input.weeks - 1 });
    }

    nextWeek() {
        this.change({ weeks: this.input.weeks + 1 });
    }

    thisWeek() {
        if (this.input.weeks !== 0) this.change({ weeks: 0 });
    }

    /**
     * @param event a day's heading (data-date)
     */
    openDay(event: { currentTarget: { dataset: { date: DateText } } }) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date, roomId: this.input.roomId } }));
    }

    /**
     * @param event a stretch (data-date, data-start, data-end)
     */
    openStretch(event: { currentTarget: { dataset: { date: DateText, start: TimeText, end: TimeText } } }) {
        const { date, start, end } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent('openday', { detail: { date, roomId: this.input.roomId, start, end } }));
    }
}

/** The center's usual hours to draw when no day is open; 7:00 AM to 6:00 PM when they can't be used (ACT-2). */
function centerHours(center: Center | undefined): { open: TimeText, close: TimeText } {
    const open = center?.openTime ?? '07:00';
    const close = center?.closeTime ?? '18:00';
    return checkTimes(open, close) ? { open: '07:00', close: '18:00' } : { open, close };
}

/** Everything the template draws, from the inputs. */
function layOut({ data, today, roomId, weeks }: Input): View {
    if (!data || !today) return { ready: false };
    const words = data.words;
    const room = (data.rooms ?? []).find((r) => r.id === roomId);
    if (!room) return { ready: true, missing: `This ${word('room', words)} isn't on the list.` };

    const name = nameOf(room);
    // D214, SHOW-640: this week is today's, or the next open day's when today is closed.
    const start = startDay(data, today);
    const monday = addDays(start, 1 - weekdayOf(start) + 7 * weeks);
    const dates: DateText[] = weekDays(data.center).map((weekday: number) => addDays(monday, weekday - 1));
    // D223: its facts in the side panel, one to a line: the age groups, the child count and the nap
    // window, nap said once ("Infants", "8 children", "Nap 12:00 PM to 2:00 PM", U17); what the room needs
    // each day shows in its counts (D103) and is said with the day's list.
    const facts = [groupNames(room, data), childText(room.childCount, words), napText(room, words, sheetOf(data.center))].filter(Boolean);
    // Named by the days it shows, first to last ("Dec 7 to 11, 2026"), as one teacher's week (U17).
    const base = { ready: true, facts, factsTitle: `About this ${word('room', words)}`, monday, weekLabel: weekLabel(dates[0], dates[dates.length - 1]) };
    if (room.active === false) {
        return { ...base, inactive: `This ${word('room', words)} is inactive.` };
    }

    const held = dates.map((date) => heldDay(data, date));
    const plans = held.map((h) => h.plan);
    // The span of the open days; closed and unloaded days take it as it is. With none open, the center's hours.
    const ranges: { start: number, end: number }[] = plans.filter((p) => p && dayStatus(p) === 'open').map(timeRange);
    const range = ranges.length
        ? { start: Math.min(...ranges.map((r) => r.start)), end: Math.max(...ranges.map((r) => r.end)) }
        : timeRange({ hours: centerHours(data.center) });
    // Copied once for the week: a day is planned once for the same records.
    const allHere = { ...data, notHere: [] };
    const columns = dates.map((date, i) => dayColumn({ allHere, date, plan: plans[i], unworkable: held[i].status === 'unworkable' ? held[i] : null, room, name, range, today, data }));
    const marks = hourMarks(range);
    const gridStyle = `grid-template-columns:${GUTTER_PX}px repeat(${dates.length}, minmax(${DAY_PX}px, 1fr));min-width:${GUTTER_PX + dates.length * DAY_PX}px`;
    return {
        ...base,
        firstUnloaded: dates.find((date, i) => held[i].status === 'notLoaded'),
        columns,
        hourLabels: marks.labels,
        hourLines: marks.lines,
        gridStyle,
        bodyStyle: `${gridStyle};height:${(range.end - range.start) * PX_PER_MINUTE}px`
    };
}

/** The room's age groups by name, youngest first (ROOMS-6), "Infants; Toddlers"; none says so. */
function groupNames(room: Room, data: Records): string {
    const ids = room.ageGroupIds ?? [];
    if (!ids.length) return `No ${word('ageGroup', data.words)}`;
    const known = youngestFirst(data.ageGroups ?? [], data.rooms ?? [room]).filter((g) => ids.includes(g.id));
    const missing = ids.filter((id) => !known.some((g) => g.id === id)).map(() => `(missing ${word('ageGroup', data.words)})`);
    return [...known.map(nameOf), ...missing].join('; ');
}

/**
 * One day of the room: its heading and its coverage column (or why there's none). The heading shows
 * no need (D103: the counts say it; the day's list says it to a screen reader); a closed day's
 * column says the center's word ("Closed day") and its heading any special day's name, with the
 * whole sentence on hover and to a screen reader (D104).
 */
function dayColumn({ date, plan, unworkable = null, room, name, range, today, data, allHere }: { allHere: Records, date: DateText, plan: Frozen<DayPlan> | null, unworkable?: HeldDay | null, room: Room, name: string, range: { start: number, end: number }, today: DateText, data: Records }) {
    const words = data.words;
    const isToday = date === today;
    const said = longDate(date);
    // "Mon, Dec 7", as a teacher's week heads its days (one week frame for both, U13).
    const heading = shortDate(date);
    const base = {
        date,
        label: heading,
        listLabel: said,
        isToday,
        current: isToday ? 'date' : null,
        // The name starts with the words shown (WCAG 2.5.3), so "click Mon, Dec 7" works by voice.
        openLabel: `${heading}${isToday ? ' Today' : ''}: open ${said} in Coverage`
    };
    // ACT-2: held, but the rules can't plan it: said so, never "Not loaded yet".
    if (unworkable) return { ...base, needs: unworkableText(undefined, unworkable, words), segments: [], columnClass: 'column column_unloaded', note: unworkableShort(unworkable) };
    if (!plan) {
        return { ...base, needs: 'Not loaded yet', segments: [], columnClass: 'column column_unloaded', note: 'Not loaded yet' };
    }
    // On a closed day with only special programs running (R30) the room isn't planned: it is closed.
    const planned = plan.rooms.find((r) => r.roomId === room.id) ?? { roomId: room.id, kind: 'room', hours: null };
    // Past a day with no rooms listed (all of them), its roomIds are there.
    const special = specialDaysOn(data.center?.specialDays, date).find((d) => !(d.roomIds ?? []).length || (d.roomIds as Id[]).includes(room.id));
    const label = special?.label?.trim() ?? '';
    const roomName = `${name}, ${said}`;
    const column = coverageColumn({ planned, room, roomName, range, words });
    if (!planned.hours) {
        // The center closed (D104's sentence), or only this room (its special day's name, or the word).
        const sentence = dayStatus(plan) !== 'open' ? closedDayText(data, date, today) : `${roomName}: ${label || Word('closedDay', words)}.`;
        const segments = column.segments.map((s: Drawn) => ({ ...s, label: Word('closedDay', words), title: sentence, ariaLabel: sentence }));
        return { ...base, needs: '', listLabel: `${said}, ${Word('closedDay', words)}`, special: label, segments, columnClass: 'column' };
    }
    const usual = usualRoomBlocks(data, date).filter((b) => b.roomId === room.id);
    // Only a day with such a time is planned twice. It planned with those times, so it plans without them.
    const asPlanned = plannedAway(plan, data).length ? (heldDay(allHere, date).plan ?? plan) : plan;
    const segments = column.segments.map((s: Drawn & Stretch) => (s.className.includes('kv-mark-closed') ? s : withWho(s, whoIn(plan, asPlanned, usual, room.id, s, data))));
    return { ...base, needs: '', listLabel: `${said}, ${column.needs}`, special: label, segments, columnClass: 'column' };
}

const overlap: (a: Stretch, from: number, to: number) => number = (a, from, to) => Math.max(0, Math.min(toMinutes(a.end), to) - Math.max(toMinutes(a.start), from));

/**
 * Who is in the room during a stretch, by name, with covers marked and any part of the stretch
 * they miss given as times; and who usually in the room is absent then (never why, D25): a teacher
 * whose usual room block for this room overlaps both the stretch and their absence, so a teacher
 * split between rooms is missed where they'd have been, and nobody is missed after their usual
 * hours; and who is planned in the room then while they aren't available (ROOMS-820, R61): `asPlanned` is the day
 * planned by the rules without those times, which says where each of them would be. Only these three: Kvell never names anyone as a choice to cover (D23).
 */
function whoIn(plan: Frozen<DayPlan>, asPlanned: Frozen<DayPlan>, usual: readonly Frozen<UsualRoomBlock>[], roomId: Id, seg: Stretch, data: Records): Who {
    const words = data.words;
    const from = toMinutes(seg.start);
    const to = toMinutes(seg.end);
    const names = new Map((data.teachers ?? []).map((t) => [t.id, nameOf(t)]));
    const present: { name: string, text: string }[] = [];
    const absent: { name: string, text: string }[] = [];
    for (const teacher of plan.teachers) {
        // The plan's teachers are the records' own (planDay lists them from the data), so each has a name.
        const name = names.get(teacher.teacherId) as string;
        const here = teacher.segments.filter((s) => s.place === 'room' && s.roomId === roomId && overlap(s, from, to));
        if (here.length) {
            const covering = here.some((s) => s.coverId);
            const whole = here.reduce((sum, s) => sum + overlap(s, from, to), 0) === to - from;
            const times = whole ? '' : ` ${here.map((s) => spoken(s.start < seg.start ? seg.start : s.start, s.end > seg.end ? seg.end : s.end)).join(' and ')}`;
            present.push({ name, text: `${name}${covering ? ` (${word('cover', words)})` : ''}${times}` });
        }
        const blocks = usual.filter((b) => b.teacherId === teacher.teacherId);
        const away = teacher.segments.filter((s) => s.place === 'absent' && overlap(s, from, to));
        const missed = away.some((a) => blocks.some((b) => overlap(b, Math.max(from, toMinutes(a.start)), Math.min(to, toMinutes(a.end)))));
        if (missed) absent.push({ name, text: name });
    }
    // Once each, however many of their times it is.
    // The rules give a stretch's rooms together, so the room at this time is read from the day as planned.
    const inHere = (id: Id, start: number, end: number) => (asPlanned.teachers.find((t) => t.teacherId === id)?.segments ?? [])
        .some((s) => (s.roomId === roomId || Boolean(s.roomIds?.includes(roomId))) && overlap(s, start, end) > 0);
    const awayIds = new Set(plannedAway(plan, data)
        .filter((p) => overlap(p, from, to) && inHere(p.teacherId, Math.max(from, toMinutes(p.start)), Math.min(to, toMinutes(p.end))))
        .map((p) => p.teacherId));
    const away = [...awayIds].map((id) => ({ name: names.get(id) as string, text: names.get(id) as string }));
    const list = (items: { name: string, text: string }[]) => items.sort((a, b) => compareNames(a.name, b.name)).map((p) => p.text).join(', ');
    return {
        present: present.length ? `In the ${word('room', words)}: ${list(present)}` : `In the ${word('room', words)}: nobody`,
        absent: absent.length ? `${Word('absent', words)}: ${list(absent)}` : '',
        away: away.length ? `${NOT_AVAILABLE}: ${list(away)}` : ''
    };
}

/**
 * A stretch with who is in it: in its title (hover) and spoken name only. The cell itself shows its
 * count alone, as the day grid does (D61, D70): names never drawn on the grid.
 */
function withWho(seg: Drawn, who: Who) {
    const said = `${who.present}.${who.absent ? ` ${who.absent}.` : ''}${who.away ? ` ${who.away}.` : ''}`;
    const title = `${seg.title} ${said}`;
    const ariaLabel = seg.actionable ? `${title}${seg.ariaLabel.slice(seg.title.length)}` : title;
    return { ...seg, title, ariaLabel };
}
