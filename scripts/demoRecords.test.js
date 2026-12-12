/**
 * The demo center's Salesforce records: read back through kvellRecords (as if Salesforce had saved
 * them), they plan exactly the same day as the demo center itself.
 */
import { demoCenter, DEMO_DATE } from '../core/preview/syntheticCenter';
import { demoTreeFiles, demoDayProblem, RECORDS_PER_FILE, KVELL_OBJECTS } from '../core/preview/demoRecords';
import { asLoaded, withRefIds } from '../core/preview/testRecords';
import { toCenterData } from '../core/screens/lwc/kvellRecords/kvellRecords';
import { planDay } from '../core/screens/lwc/coverageRules/coverageRules';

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

    test('DATA-42 the substitute\'s rotation and chosen dates arrive as the demo center has them (D154)', () => {
        const loaded = toCenterData(asLoaded(files));
        const expected = withRefIds(demoCenter());
        const subId = loaded.teachers.find((t) => t.name === demoCenter().teachers.at(-1).name).id;
        const sub = (plan) => plan.teachers.find((t) => t.teacherId === subId)?.segments ?? [];
        for (const date of ['2026-12-11', '2026-12-18', '2026-12-25']) expect(planDay(loaded, date)).toEqual(planDay(expected, date));
        expect([sub(planDay(loaded, '2026-12-11')).length, sub(planDay(loaded, '2026-12-18')).length, sub(planDay(loaded, '2026-12-25')).length]).toEqual([1, 0, 1]);
        const subBlocks = loaded.usualBlocks.filter((b) => b.repeats !== 'weekly');
        expect(subBlocks.map((b) => [b.kind, b.repeats, b.firstDate, b.dates])).toEqual([
            ['room', 'every2', DEMO_DATE, []],
            ['available', 'dates', null, ['2026-12-10', '2026-12-17']]
        ]);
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

describe('DATA-40 a loaded center\'s records name its location', () => {
    test('the center first, then everything that names its location, by reference to it', () => {
        const files = demoTreeFiles(demoCenter());
        expect([files[0].sobject, files[0].records[0].attributes.referenceId]).toEqual(['Kvell_Center__c', 'center']);
        const named = new Set(['Kvell_Age_Group__c', 'Kvell_Room__c', 'Kvell_Teacher__c', 'Kvell_Special_Day__c', 'Kvell_Program__c', 'Kvell_Program_Day__c', 'Kvell_Message_Template__c']);
        for (const f of files) for (const r of f.records) expect([f.sobject, r.Center__c]).toEqual([f.sobject, named.has(f.sobject) ? '@center' : undefined]);
    });
});
