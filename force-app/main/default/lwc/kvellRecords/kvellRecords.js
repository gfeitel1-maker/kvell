import { parseWords } from 'c/kvellWords';

/**
 * Salesforce records to the center data the coverage rules take (docs/data.md, "Rules input").
 * The one place that knows Kvell's object and field names, picklist values and how Salesforce
 * sends times. Plain JavaScript with no Apex import, so it's tested without an org; the Apex
 * loader only queries.
 *
 * Nothing is dropped or fixed here: an odd value passes through as it came, so the rules show it
 * as a problem (a weekday that isn't a day, a time with seconds, two records with one id).
 */

const WEEKDAYS = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 };
const KINDS = { Room: 'room', Break: 'break', Planning: 'planning', 'On Shift': 'onShift' };
const ROLES = { Lead: 'lead', Assistant: 'assistant', Float: 'float' };

/**
 * raw: the record lists as the Apex loader returns them:
 * { centers, ageGroups, rooms, roomAgeGroups, dailyCounts, teachers, usualBlocks, absences, covers,
 *   specialDays, specialDayRooms }. Any list may be missing.
 * Returns { center, ageGroups, rooms, dailyCounts, teachers, usualBlocks, absences, covers, words }.
 * With more than one center record, the first by id is used (docs/data.md).
 */
export function toCenterData(raw = {}) {
    const list = (key) => raw[key] ?? [];
    const center = [...list('centers')].sort((a, b) => (a.Id < b.Id ? -1 : a.Id > b.Id ? 1 : 0))[0] ?? {};
    const linked = (links, parentField, childField, parentId) =>
        links.filter((l) => l[parentField] === parentId).map((l) => l[childField]);
    return {
        center: {
            openTime: wallClock(center.Open_Time__c),
            closeTime: wallClock(center.Close_Time__c),
            openWeekdays: center.Open_Weekdays__c ? center.Open_Weekdays__c.split(';').map(weekdayNumber) : undefined,
            timeZone: center.Time_Zone__c,
            specialDays: list('specialDays').map((d) => ({
                id: d.Id,
                date: d.Date__c,
                label: d.Name,
                closed: Boolean(d.Closed__c),
                openTime: wallClock(d.Open_Time__c),
                closeTime: wallClock(d.Close_Time__c),
                roomIds: linked(list('specialDayRooms'), 'Special_Day__c', 'Room__c', d.Id)
            }))
        },
        words: parseWords(center.Words__c),
        ageGroups: list('ageGroups').map((g) => ({
            id: g.Id,
            name: g.Name,
            childrenPerTeacher: g.Children_Per_Teacher__c,
            napChildrenPerTeacher: g.Nap_Children_Per_Teacher__c
        })),
        rooms: list('rooms').map((r) => ({
            id: r.Id,
            name: r.Name,
            displayOrder: r.Display_Order__c,
            active: r.Active__c,
            childCount: r.Child_Count__c,
            napStart: wallClock(r.Nap_Start__c),
            napEnd: wallClock(r.Nap_End__c),
            ageGroupIds: linked(list('roomAgeGroups'), 'Room__c', 'Age_Group__c', r.Id)
        })),
        dailyCounts: list('dailyCounts').map((c) => ({ id: c.Id, roomId: c.Room__c, date: c.Date__c, count: c.Count__c, source: c.Source__c })),
        teachers: list('teachers').map((t) => ({ id: t.Id, name: t.Name, role: ROLES[t.Role__c] ?? t.Role__c, active: t.Active__c })),
        usualBlocks: list('usualBlocks').map((b) => ({
            id: b.Id,
            teacherId: b.Teacher__c,
            kind: KINDS[b.Kind__c] ?? b.Kind__c,
            roomId: b.Room__c,
            weekday: weekdayNumber(b.Weekday__c),
            start: wallClock(b.Start_Time__c),
            end: wallClock(b.End_Time__c),
            effectiveFrom: b.Effective_From__c,
            effectiveUntil: b.Effective_Until__c
        })),
        // The reason travels only for the absences table; the rules never read it (D25).
        absences: list('absences').map((a) => ({
            id: a.Id,
            teacherId: a.Teacher__c,
            date: a.Date__c,
            start: wallClock(a.Start_Time__c),
            end: wallClock(a.End_Time__c),
            reason: a.Reason__c
        })),
        covers: list('covers').map((c) => ({
            id: c.Id,
            teacherId: c.Teacher__c,
            roomId: c.Room__c,
            date: c.Date__c,
            start: wallClock(c.Start_Time__c),
            end: wallClock(c.End_Time__c)
        }))
    };
}

function weekdayNumber(value) {
    return WEEKDAYS[value] ?? value;
}

/**
 * A Salesforce Time as "HH:MM". It may arrive as "07:30:00.000Z" (no time zone is meant: a Time
 * field has none), "07:30:00", "07:30", or milliseconds after midnight. Blank stays null. A time
 * with seconds isn't trimmed to fit: it passes through so the rules refuse it (R11).
 */
export function wallClock(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value === 'number') {
        if (!Number.isInteger(value) || value < 0 || value % 60000) return value;
        const minutes = value / 60000;
        return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    }
    const match = /^(\d{2}):(\d{2})(?::00(?:\.0{1,3})?)?Z?$/.exec(value);
    return match ? `${match[1]}:${match[2]}` : value;
}
