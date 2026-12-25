// A teacher with a job at another location too, through the connector (docs/engineering/access-taken.md): when they can't be here reaches
// the rules, the times a change marks are worked out again after it, and a change at the other job is noticed. Every name is invented.
import { KvellSession } from '../session.ts';
import { callTool } from '../tools.ts';
import { centerRecords, fakeOrg, NOW } from './fakeOrg';

const TODAY = '2026-12-07';
const weekdays = (start, end) => ({ version: 1, stretches: [{ from: '2026-12-01', to: null, weeks: [[...Array(5).fill([{ start, end }]), [], []]] }], days: [] });

/** Cara and Dov each have a job here, which Lee opens, and one at the Summer Camp, which Pat does, joined on December 1; the camp has both from 1 to 3 on weekdays. */
function open() {
    const records = centerRecords();
    records.centers.push({ ...records.centers[0], Id: 'camp', Name: 'Summer Camp' });
    for (const list of ['ageGroups', 'rooms', 'teachers', 'requests']) for (const r of records[list]) r.Center__c = 'c1';
    for (const [id, Name] of [['camp-cara', 'Cara Float'], ['camp-dov', 'Dov Test']]) records.teachers.push({ Id: id, Name, Center__c: 'camp', Role__c: 'Lead', Active__c: true });
    const letIn = (User, Part) => ({ Id: `${User}-in`, User, Part, From: '2026-12-01', To: null });
    const access = {
        zone: 'America/New_York', parts: [{ Id: 'top', Under: null, Name: 'Kids Center' }, { Id: 'c1', Under: 'top' }, { Id: 'camp', Under: 'top' }],
        users: ['lee', 'pat'].map((Id) => ({ Id, Person: Id })), positions: [], letIns: [letIn('lee', 'c1'), letIn('pat', 'camp')], requests: [], record: []
    };
    const job = (Person, Job, Number, Taken) => ({ Person, Job, By: 'lee', At: '2026-12-01T15:00:00.000Z', Number, Taken });
    const joined = [
        job('p1', 't-cara', '1', weekdays('07:00', '18:00')), job('p1', 'camp-cara', '1', weekdays('13:00', '15:00')),
        job('p2', 't-dov', '2', weekdays('07:00', '18:00')), job('p2', 'camp-dov', '2', weekdays('13:00', '15:00'))
    ];
    const org = fakeOrg(records, { me: 'lee', users: { lee: 'Lee', pat: 'Pat' }, overseers: [], saved: { time: NOW, n: 0, touched: [], chosen: [], removed: [], idLast: 2, access, joined } });
    const session = new KvellSession(org.api, { now: () => NOW });
    return { org, session, call: (name, args) => callTool(session, name, args) };
}
const redo = (org) => org.door.state().joined.map((one) => one.Redo ?? null);
const cover = { teacher: 'Cara Float', room: 'Toddlers 1', date: 'today', start: '09:00', end: '10:00' };
const sentOf = (org) => org.posts().filter((p) => p.action === 'taken').map((p) => p.taken.map((one) => one.teacherId));

test('API-502 DATA-75 when someone can\'t be here is read with the records, and a read alone sends nothing', async () => {
    const { org, session, call } = open();
    expect((await call('read_day', { date: 'today' })).error).toBeUndefined();
    expect(session.data.notHere).toContainEqual({ teacherId: 't-cara', date: TODAY, start: '13:00', end: '15:00' });
    const free = async (start, end) => (await call('read_cover_options', { room: 'Toddlers 1', date: 'today', start, end })).text;
    expect(await free('09:00', '10:00')).toContain('Cara Float');
    expect(org.posts()).toEqual([]);
});

test('API-502 DATA-76 the times a change marked are worked out from the records read after it, and kept', async () => {
    const { org, call } = open();
    expect((await call('assign_cover', cover)).error).toBeUndefined();
    expect(org.door.records.covers).toHaveLength(1);
    expect(sentOf(org)).toEqual([['t-cara']]);
    expect(redo(org)).toEqual([null, null, null, null]);
});

test('API-502 DATA-76 the mark a read gives with someone\'s times goes back with them', async () => {
    const { org, call } = open();
    const { get } = org.api;
    org.api.get = async (...asked) => {
        const answer = await get(...asked);
        for (const job of answer.redo?.jobs ?? []) job.mark = 7; // as KvellApi gives it
        return answer;
    };
    expect((await call('assign_cover', cover)).error).toBeUndefined();
    expect(org.posts().filter((p) => p.action === 'taken').map((p) => p.taken.map((one) => [one.teacherId, one.mark]))).toEqual([[['t-cara', 7]]]);
});

test('API-502 DATA-76 what is refused is sent again person by person, and what is still refused stays marked', async () => {
    const { org, call } = open();
    // Someone else at this location changed both, and closed Kvell before their times were worked out.
    org.door.apply({ label: 'Hours changed', area: 'Setup', action: 'Changed', seen: org.door.now(), location: 'c1', steps: [{ op: 'update', o: 'Kvell_Center__c', id: 'c1', name: 'x', fields: { Open_Time__c: '07:30' } }] }, { by: 'lee' });
    expect(redo(org)).toEqual([TODAY, null, TODAY, null]);
    await call('read_day', { date: 'today' });
    const no = { ok: false, kind: 'refused', message: 'These times couldn\'t be kept. Nothing was saved.' };
    org.next = [null, no, no, null]; // the cover, both, the first alone, the second alone
    expect((await call('assign_cover', cover)).error).toBeUndefined();
    expect(sentOf(org)).toEqual([['t-cara', 't-dov'], ['t-cara'], ['t-dov']]);
    expect(redo(org)).toEqual([TODAY, null, null, null]);
});

test('API-502 DATA-79 a change at someone\'s other job since the read is told, so what changed can\'t be said for sure', async () => {
    const { org, session, call } = open();
    await call('read_day', { date: 'today' });
    const { seen } = session;
    expect(await session.since(seen)).toEqual([]);
    const out = org.door.apply({ label: 'Marked out', area: 'Coverage', action: 'Added', seen: org.door.now(), location: 'camp', steps: [{ op: 'create', o: 'Kvell_Absence__c', ref: 'a', name: 'x', fields: { Teacher__c: 'camp-cara', Date__c: TODAY, Reason__c: 'Sick' } }] }, { by: 'pat' });
    expect(out.ok).toBe(true);
    expect(await session.since(seen)).toBeNull();
});

test('API-820 the day, a week and who could cover say not available, with its times and never why or where', async () => {
    const { org, call } = open();
    const read = async (name, args) => (await call(name, args)).text;
    const day = await read('read_day', { date: 'today' });
    const week = await read('read_teacher_week', { teacher: 'Dov Test', date: 'today' });
    const free = await read('read_cover_options', { room: 'Toddlers 1', date: 'today', start: '13:00', end: '14:00' });
    expect(day).toMatch(/\nNot available\n- .*1:00 PM to 3:00 PM/);
    expect(week).toContain('Not available 1:00 PM to 3:00 PM');
    expect(week).toContain('Not available is all Kvell says of such a time.');
    expect(free).toContain('Not available then');
    expect(free).toContain("Not available then, so this won't count");
    for (const text of [day, week, free]) expect(text).not.toMatch(/camp|may have changed|Kids Center/i);
    expect(org.posts()).toEqual([]);
});
