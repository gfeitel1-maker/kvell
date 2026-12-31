// The engine has room for up to eight five-day weeks. Weekdays use ISO 1–7.
export type Weekdays = readonly [number, number, number, number, number];

export function weekdaysFrom(start: number): Weekdays {
    if (!Number.isInteger(start) || start < 1 || start > 7) throw new Error('Invalid assignment weekdays');
    const day = (offset:number) => (start - 1 + offset) % 7 + 1;
    return Object.freeze([start, day(1), day(2), day(3), day(4)] as const);
}

const standard = weekdaysFrom(1);
export function openWeekdays(input: Weekdays = standard): Weekdays {
    if (Array.isArray(input) && input.length === standard.length) {
        const pattern = weekdaysFrom(input[0]);
        if (pattern.every((value, i) => input[i] === value)) return pattern;
    }
    throw new Error('Invalid assignment weekdays');
}

const width = standard.length;
const offsets = standard.map((_, i) => i);
const slot = (week: number, day = 0) => week * width + day;
export const weekOf = (index: number) => Math.floor(index / width);
const dayOf = (index: number) => index % width;

export function seasonFrom(firstUTC: number, weeks = 8) {
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 8) throw new Error('Invalid assignment season');
    const dates = Array.from({length:weeks}, (_, w) => w).flatMap(w =>
        offsets.map(day => new Date(firstUTC + (w * 7 + day) * 86400000)));
    if (dates[dates.length-1].getUTCFullYear() > 9999) throw new Error('Invalid assignment season');
    return dates;
}

export function departmentCalendar(weekdays: Weekdays, local = new Date(),
    {first, weeks = 8}: {first?:string; weeks?:number} = {}) {
    const [opening] = openWeekdays(weekdays);
    const elapsed = (local.getDay() - opening + 7) % 7;
    const firstDay = first === undefined && elapsed < width ? elapsed : 0;
    const start = local.getDate() - elapsed + (elapsed < width ? 0 : 7);
    let firstUTC = Date.UTC(local.getFullYear(), local.getMonth(), start);
    if (first !== undefined) {
        if (typeof first !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(first)) throw new Error('Invalid assignment season');
        firstUTC = Date.parse(first);
        const date = new Date(firstUTC);
        if (date.getUTCFullYear() < 100 || date.getUTCDay() !== opening % 7 || date.toISOString().slice(0,10) !== first)
            throw new Error('Invalid assignment season');
    }
    const dates = seasonFrom(firstUTC, weeks);
    const seasonWeeks = Array.from({length:weeks}, (_, w) => w);
    const seasonDates = dates.map(date => date.toISOString().slice(0, 10));
    const weekDates = (w: number) => seasonDates.slice(slot(w), slot(w + 1));
    const format = (index:number, options:Intl.DateTimeFormatOptions) =>
        dates[index].toLocaleDateString('en-US', { ...options, timeZone:'UTC' });
    const shortDate = { month:'short', day:'numeric' } as const;
    const labelDay = (index:number) => format(index, {...shortDate, weekday:'short'});
    const weekDays = (w:number) => offsets.map(day => {
        const index = slot(w, day);
        return format(index, {weekday:'short'}) + ' ' + dates[index].getUTCDate();
    });
    const lastSlot = (w: number) => slot(w + 1) - 1;
    const weekRange = (w:number) => format(slot(w), shortDate) + '–' + format(lastSlot(w), shortDate);
    const weekdayName = (day:number) => format(day, {weekday:'long'});
    function adjacent(index:number, view:string, direction:1|-1) {
        if (view!=='month') return index + direction * (view==='week' ? width : 1);
        const month = seasonDates[index].slice(0,7);
        let next = index + direction;
        while (seasonDates[next]?.startsWith(month)) next += direction;
        return seasonDates[next] ? next : -1;
    }
    return { seasonWeeks, offsets, adjacent, slot, weekOf, dayOf, firstDay, seasonDates, weekDates,
        labelDay, weekDays, lastSlot, weekRange, weekdayName };
}

export const validClock = (value:unknown) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
