import { LightningElement, api } from 'lwc';
import { planDay, usualRoomBlocks, addDays, weekdayOf, toMinutes } from 'c/coverageRules';
import { PX_PER_MINUTE, timeRange, hourMarks, coverageColumn, spoken } from 'c/kvellGrid';
import { word, Word } from 'c/kvellWords';
import { nameOf, ageGroupsOf, childText, napText } from 'c/kvellRoomFacts';

const GUTTER_PX = 64;
const DAY_PX = 96; // a day's narrowest column; days share any room left over
const WHO_MIN_PX = 40; // a stretch this tall has room for who is in it as small text
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const longDay = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const monthDay = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
const utc = (date) => new Date(`${date}T00:00:00Z`);

/**
 * One room's week (D42), like Shoresh's group view: Monday to Sunday across the top, time down the
 * left (D69) with the grid's hour lines (D56). Each day is the room's coverage column exactly as the
 * day grid draws it (D67, D70), worked out by the rules (planDay); closed days say so. Unlike the
 * day grid, each stretch also says who is in the room (covers marked) and who from the room is
 * absent, never why (spec 5.2, D25, D67). The header gives the room's age groups and ratios, child
 * count and nap window. Choosing an under (or no-lead) stretch opens that day with Assign cover;
 * Kvell never suggests who (D23): it names only who is in the room or absent from it.
 *
 * Inputs: `data`, `today`, `roomId`.
 * Events: `openday` { date, roomId, start?, end? }; `navigate` { screen: 'rooms' };
 * `needdata` { date } (bubbles out of the frame) with the first day of the week shown that the
 * records don't cover yet, so whatever holds them loads from there (it loads only for a date
 * outside what it holds, so the Monday alone isn't enough when only the week's end is missing).
 */
export default class KvellRoomWeek extends LightningElement {
    input = { data: undefined, today: undefined, roomId: undefined, weeks: 0 };
    view = { ready: false };
    asked = null;

    @api
    get data() {
        return this.input.data;
    }
    set data(value) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value) {
        this.change({ today: value });
    }

    @api
    get roomId() {
        return this.input.roomId;
    }
    set roomId(value) {
        this.change({ roomId: value, weeks: 0 });
    }

    change(changes) {
        this.input = { ...this.input, ...changes };
        this.view = layOut(this.input);
    }

    renderedCallback() {
        const date = this.view.firstUnloaded;
        if (!date || date === this.asked) return;
        this.asked = date;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date }, bubbles: true, composed: true }));
    }

    get isThisWeek() {
        return this.input.weeks === 0;
    }

    previousWeek() {
        this.change({ weeks: this.input.weeks - 1 });
    }

    nextWeek() {
        this.change({ weeks: this.input.weeks + 1 });
    }

    thisWeek() {
        this.change({ weeks: 0 });
    }

    backToRooms() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'rooms' } }));
    }

    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date, roomId: this.input.roomId } }));
    }

    openStretch(event) {
        const { date, start, end } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent('openday', { detail: { date, roomId: this.input.roomId, start, end } }));
    }
}

/** Everything the template draws, from the inputs. */
function layOut({ data, today, roomId, weeks }) {
    if (!data || !today) return { ready: false };
    const words = data.words;
    const backLabel = `‹ All ${word('rooms', words)}`;
    const room = (data.rooms ?? []).find((r) => r.id === roomId);
    if (!room) return { ready: true, backLabel, missing: `This ${word('room', words)} doesn't exist. It may have been removed, or the link is out of date.` };

    const name = nameOf(room);
    const monday = addDays(today, 1 - weekdayOf(today) + 7 * weeks);
    const dates = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));
    const held = (date) => !data.range || (date >= data.range.from && date <= data.range.to);
    const header = {
        ageGroups: ageGroupsOf(room, data.ageGroups, words).map((text, i) => ({ key: `g${i}`, text })),
        children: childText(room.childCount),
        nap: napText(room, words),
        ageGroupsLabel: Word('ageGroup', words),
        napLabel: `${Word('nap', words)} window`
    };
    const base = { ready: true, backLabel, header, monday, weekLabel: weekLabel(dates[0], dates[6]) };
    if (room.active === false) {
        return { ...base, inactive: `This ${word('room', words)} is inactive, so it isn't planned. Make it active on the ${Word('rooms', words)} screen to see its week.` };
    }

    const plans = dates.map((date) => (held(date) ? planDay(data, date) : null));
    // The span of the open days; closed and unloaded days take it as it is. With none open, the center's hours.
    const ranges = plans.filter((p) => p && !p.closed).map(timeRange);
    const range = ranges.length
        ? { start: Math.min(...ranges.map((r) => r.start)), end: Math.max(...ranges.map((r) => r.end)) }
        : timeRange({ hours: { open: data.center?.openTime ?? '07:00', close: data.center?.closeTime ?? '18:00' } });
    const columns = dates.map((date, i) => dayColumn({ date, plan: plans[i], room, name, range, today, data }));
    const marks = hourMarks(range);
    const gridStyle = `grid-template-columns:${GUTTER_PX}px repeat(7, minmax(${DAY_PX}px, 1fr));min-width:${GUTTER_PX + 7 * DAY_PX}px`;
    return {
        ...base,
        firstUnloaded: dates.find((date, i) => !plans[i]),
        columns,
        hourLabels: marks.labels,
        hourLines: marks.lines,
        gridStyle,
        bodyStyle: `${gridStyle};height:${(range.end - range.start) * PX_PER_MINUTE}px`
    };
}

/** One day of the room: its heading, what it needs, and its coverage column (or why there's none). */
function dayColumn({ date, plan, room, name, range, today, data }) {
    const words = data.words;
    const isToday = date === today;
    const said = longDay.format(utc(date));
    const base = {
        date,
        weekday: SHORT_DAYS[weekdayOf(date) - 1],
        number: String(Number(date.slice(8))),
        isToday,
        current: isToday ? 'date' : null,
        headClass: isToday ? 'day-head day-head_today' : 'day-head',
        // The name starts with the words shown (WCAG 2.5.3), so "click Mon 7" works by voice.
        openLabel: `${SHORT_DAYS[weekdayOf(date) - 1]} ${Number(date.slice(8))}${isToday ? ' Today' : ''}: open ${said} on the grid`
    };
    if (!plan) {
        return { ...base, needs: 'Not loaded yet', segments: [], columnClass: 'column column_unloaded', note: 'Not loaded yet' };
    }
    const planned = plan.rooms.find((r) => r.roomId === room.id);
    const special = (data.center?.specialDays ?? []).find((d) => d.date === date && (!(d.roomIds ?? []).length || d.roomIds.includes(room.id)));
    const label = special?.label?.trim() ?? '';
    const roomName = `${name}, ${said}`;
    const column = coverageColumn({ planned, roomName, range, words });
    if (!planned.hours) {
        const closed = label || Word('closedDay', words);
        const segments = column.segments.map((s) => ({ ...s, label: closed, title: `${roomName}: ${closed}.`, ariaLabel: `${roomName}: ${closed}.` }));
        return { ...base, needs: closed, special: label, segments, columnClass: 'column' };
    }
    const usual = usualRoomBlocks(data, date).filter((b) => b.roomId === room.id);
    const segments = column.segments.map((s) => (s.className.includes('kv-mark-closed') ? s : withWho(s, whoIn(plan, usual, room.id, s, data))));
    return { ...base, needs: column.needs, special: label, segments, columnClass: 'column' };
}

const overlap = (a, from, to) => Math.max(0, Math.min(toMinutes(a.end), to) - Math.max(toMinutes(a.start), from));

/**
 * Who is in the room during a stretch, by name, with covers marked and any part of the stretch
 * they miss given as times; and who usually in the room is absent then (never why, D25): a teacher
 * whose usual room block for this room overlaps both the stretch and their absence, so a teacher
 * split between rooms is missed where they'd have been, and nobody is missed after their usual
 * hours. Only these two: Kvell never names anyone as a choice to cover (D23).
 */
function whoIn(plan, usual, roomId, seg, data) {
    const words = data.words;
    const from = toMinutes(seg.start);
    const to = toMinutes(seg.end);
    const names = new Map((data.teachers ?? []).map((t) => [t.id, nameOf(t)]));
    const byName = (a, b) => a.name.localeCompare(b.name);
    const present = [];
    const absent = [];
    for (const teacher of plan.teachers) {
        const name = names.get(teacher.teacherId);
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
    const list = (items) => items.sort(byName).map((p) => p.text).join(', ');
    return {
        present: present.length ? `In the ${word('room', words)}: ${list(present)}` : `In the ${word('room', words)}: nobody`,
        absent: absent.length ? `${Word('absent', words)}: ${list(absent)}` : '',
        tall: (to - from) * PX_PER_MINUTE >= WHO_MIN_PX
    };
}

/** A stretch with who is in it: in its title and spoken name always, as small text when it fits. */
function withWho(seg, who) {
    const said = `${who.present}.${who.absent ? ` ${who.absent}.` : ''}`;
    const title = `${seg.title} ${said}`;
    const ariaLabel = seg.actionable ? `${title}${seg.ariaLabel.slice(seg.title.length)}` : title;
    return { ...seg, title, ariaLabel, whoPresent: who.tall ? who.present : '', whoAbsent: who.tall ? who.absent : '' };
}

/** "December 7 to 13, 2026"; across months "November 30 to December 6, 2026"; across years both. */
function weekLabel(first, last) {
    const [y1, m1] = first.split('-');
    const [y2, m2] = last.split('-');
    const end = Number(last.slice(8));
    if (y1 !== y2) return `${monthDay.format(utc(first))}, ${y1} to ${monthDay.format(utc(last))}, ${y2}`;
    if (m1 !== m2) return `${monthDay.format(utc(first))} to ${monthDay.format(utc(last))}, ${y2}`;
    return `${monthDay.format(utc(first))} to ${end}, ${y2}`;
}
