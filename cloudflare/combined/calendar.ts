// The assignment engine addresses eight weeks of five open days by slot.
const standard = [1, 2, 3, 4, 5] as const;
const shifted = [2, 3, 4, 5, 6] as const;
export type Weekdays = typeof standard | typeof shifted;

export function openWeekdays(input: Weekdays = standard): Weekdays {
    for (const pattern of [standard, shifted]) {
        if (Array.isArray(input) && input.length === pattern.length &&
            pattern.every((value, i) => input[i] === value)) return Object.freeze(pattern);
    }
    throw new Error('Invalid assignment weekdays');
}

const width = standard.length;
const seasonWeeks = Array.from({ length: 8 }, (_, w) => w);
const offsets = standard.map((_, i) => i);
const slot = (week: number, day = 0) => week * width + day;
export const weekOf = (index: number) => Math.floor(index / width);
const dayOf = (index: number) => index % width;

export function seasonFrom(firstUTC: number) {
    return seasonWeeks.flatMap(w => offsets.map(day => new Date(firstUTC + (w * 7 + day) * 86400000)));
}

export function departmentCalendar(weekdays: Weekdays, local = new Date()) {
    // Start on the local week's first open date, advancing on closed days.
    // UTC arithmetic keeps the dates stable across daylight-saving changes.
    const elapsed = (local.getDay() - weekdays[0] + 7) % 7;
    const firstDay = elapsed < width ? elapsed : 0;
    const start = local.getDate() - elapsed + (elapsed < width ? 0 : 7);
    const dates = seasonFrom(Date.UTC(local.getFullYear(), local.getMonth(), start));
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
