/**
 * The demo center's Salesforce records: read back through kvellRecords (as if Salesforce had saved
 * them), they plan exactly the same day as the demo center itself.
 */
import { demoCenter, DEMO_DATE } from '../preview/syntheticCenter';
import { demoTreeFiles, demoDayProblem, refOf, RECORDS_PER_FILE, KVELL_OBJECTS } from '../preview/demoRecords';
import { toCenterData } from '../force-app/main/default/lwc/kvellRecords/kvellRecords';
import { planDay } from '../force-app/main/default/lwc/coverageRules/coverageRules';

const LISTS = {
    Kvell_Center__c: 'centers',
    Kvell_Age_Group__c: 'ageGroups',
    Kvell_Room__c: 'rooms',
    Kvell_Room_Age_Group__c: 'roomAgeGroups',
    Kvell_Teacher__c: 'teachers',
    Kvell_Usual_Block__c: 'usualBlocks',
    Kvell_Daily_Count__c: 'dailyCounts',
    Kvell_Absence__c: 'absences',
    Kvell_Cover__c: 'covers',
    Kvell_Special_Day__c: 'specialDays',
    Kvell_Special_Day_Room__c: 'specialDayRooms',
    Kvell_Program__c: 'programs',
    Kvell_Program_Day__c: 'programDays'
};

/** What the Apex loader would return once Salesforce saved these records: the reference is the Id. */
function asLoaded(files) {
    const raw = {};
    for (const f of files) {
        for (const { attributes, ...fields } of f.records) {
            const record = { Id: attributes.referenceId };
            for (const [k, v] of Object.entries(fields)) {
                if (v !== null) record[k] = typeof v === 'string' && v.startsWith('@') ? v.slice(1) : v;
            }
            (raw[LISTS[f.sobject]] ??= []).push(record);
        }
    }
    return raw;
}

/** The demo center with its ids written the way the import writes references. */
function withRefIds(data) {
    const ids = (list, keys) => list.map((x) => {
        const out = { ...x };
        for (const k of keys) if (out[k] !== undefined && out[k] !== null) out[k] = Array.isArray(out[k]) ? out[k].map(refOf) : refOf(out[k]);
        return out;
    });
    return {
        ...data,
        center: { ...data.center, specialDays: ids(data.center.specialDays, ['id', 'roomIds']) },
        ageGroups: ids(data.ageGroups, ['id']),
        rooms: ids(data.rooms, ['id', 'ageGroupIds']),
        teachers: ids(data.teachers, ['id']),
        usualBlocks: ids(data.usualBlocks, ['id', 'teacherId', 'roomId']),
        absences: ids(data.absences.filter((a) => !a.requestId), ['id', 'teacherId']),
        covers: ids(data.covers, ['id', 'teacherId', 'roomId', 'programId']),
        programs: ids(data.programs ?? [], ['id', 'roomId', 'ageGroupId']),
        programDays: ids(data.programDays ?? [], ['id', 'programId'])
    };
}

describe('demo records', () => {
    const files = demoTreeFiles(demoCenter());

    test('DATA-1 read back, they plan the demo day and a usual day exactly as the demo center does', () => {
        const loaded = toCenterData(asLoaded(files));
        const expected = withRefIds(demoCenter());
        for (const date of [DEMO_DATE, '2026-12-08']) {
            expect(planDay(expected, date).rooms.filter((r) => r.kind === 'room')).toHaveLength(30);
            expect(planDay(loaded, date)).toEqual(planDay(expected, date));
        }
    });

    test('DATA-21 the center\'s words, absence reasons and channels, and each teacher\'s mobile and preferred channel, arrive as the center has them', () => {
        const data = demoCenter();
        data.words = { room: 'classroom', rooms: 'classrooms' };
        data.teachers[0].mobile = '555-0199';
        const loaded = toCenterData(asLoaded(demoTreeFiles(data)));
        expect(loaded.words).toEqual(data.words);
        expect(loaded.center).toMatchObject({ absenceReasons: data.center.absenceReasons, channels: ['email', 'copy'], defaultChannel: 'email' });
        const sent = (list) => list.map((t) => [t.name, t.mobile ?? null, t.preferredChannel ?? null]);
        expect(sent(loaded.teachers)).toEqual(sent(data.teachers));
        expect(sent(data.teachers).filter(([, mobile, channel]) => mobile || channel)).toHaveLength(2);
    });

    test('every record arrives, parents before children, at most 200 to a file', () => {
        const count = (type) => files.filter((f) => f.sobject === type).reduce((n, f) => n + f.records.length, 0);
        const data = demoCenter();
        expect([count('Kvell_Teacher__c'), count('Kvell_Usual_Block__c'), count('Kvell_Absence__c')]).toEqual([
            data.teachers.length, data.usualBlocks.length, data.absences.filter((a) => !a.requestId).length
        ]);
        // The preview's example of a changed request (LEAVE-27) stays in the preview: requests aren't loaded.
        expect(data.absences.some((a) => a.requestId)).toBe(true);
        expect(files.every((f) => f.records.length <= RECORDS_PER_FILE)).toBe(true);
        const seen = new Set();
        for (const f of files) {
            for (const r of f.records) {
                for (const v of Object.values(r)) if (typeof v === 'string' && v.startsWith('@')) expect(seen.has(v.slice(1))).toBe(true);
            }
            for (const r of f.records) seen.add(r.attributes.referenceId);
        }
        expect(seen.size).toBe(files.reduce((n, f) => n + f.records.length, 0));
        expect([...seen].every((ref) => /^[A-Za-z0-9]+$/.test(ref))).toBe(true);
    });

    test('the demo day can be moved to another date, and plans the same there', () => {
        const moved = demoTreeFiles(demoCenter(), { date: '2027-01-04' });
        const dates = moved.filter((f) => f.sobject !== 'Kvell_Program_Day__c').flatMap((f) => f.records.map((r) => r.Date__c)).filter(Boolean);
        expect(dates.length).toBeGreaterThan(0);
        expect(new Set(dates)).toEqual(new Set(['2027-01-04']));
        // DATA-32: a special program's days move with it, whole weeks: the family gym stays on that week's Saturday and the next.
        const days = moved.filter((f) => f.sobject === 'Kvell_Program_Day__c').flatMap((f) => f.records).map((r) => [r.Date__c, r.Repeat_Until__c]);
        expect(days).toEqual([['2027-01-09', '2027-01-16'], ['2027-01-04', null]]);
        const there = planDay(toCenterData(asLoaded(moved)), '2027-01-04').rooms;
        expect(there).toEqual(planDay(withRefIds(demoCenter()), DEMO_DATE).rooms);
    });

    test('only a real date on a day the center is open can be the demo day', () => {
        const data = demoCenter();
        expect(demoDayProblem('2027-01-04', data)).toBeNull();
        expect(demoDayProblem('2026-02-30', data)).toMatch(/^Not a date/);
        expect(demoDayProblem('2026-13-01', data)).toMatch(/^Not a date/);
        expect(demoDayProblem('next monday', data)).toMatch(/^Not a date/);
        expect(demoDayProblem('2026-12-06', data)).toBe('2026-12-06 is a Sunday, when the demo center is closed. Choose a weekday.');
    });

    test('the loader checks every Kvell object before it adds anything', () => {
        expect([...new Set(files.map((f) => f.sobject))].sort()).toEqual([...KVELL_OBJECTS].sort());
    });
});
