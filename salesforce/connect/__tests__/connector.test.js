// Kvell's connector with Salesforce stood in for (fakeOrg): every name here is invented.
import { KvellSession, windowAround } from '../session.ts';
import { TOOLS, callTool } from '../tools.ts';
import { fullDate as longDate } from 'c/kvellDateTime';
import { salesforce, runSf, NoAnswer } from '../salesforce.ts';
import { fakeOrg, NOW, SEEN } from './fakeOrg';

function setup() {
    const org = fakeOrg();
    const session = new KvellSession(org.api, { now: () => NOW });
    const call = (name, args, ctx) => callTool(session, name, args, ctx);
    return { org, session, call };
}

describe('API-1 the connector acts through the Salesforce CLI\'s own login, never holding a token', () => {
    test('every call is `sf api request rest` for the alias, the body by standard input, and where() names the org without a token', async () => {
        const calls = [];
        const run = jest.fn(async (args, input) => {
            calls.push({ args, input });
            if (args[0] === 'org') return { code: 0, stdout: JSON.stringify({ result: { instanceUrl: 'https://maple.my.salesforce.com', username: 'dana@maple.test', accessToken: '00Dsecret!' } }) };
            return { code: 0, stdout: JSON.stringify({ ok: true }) };
        });
        const api = salesforce({ run });
        await api.get('center', { from: '2026-12-01', to: '2027-01-07', none: undefined });
        await api.post('act', { action: 'send', ids: ['m1'] });
        const where = await api.where();
        expect(calls[0].args).toEqual(['api', 'request', 'rest', '/services/apexrest/kvell/v1/center?from=2026-12-01&to=2027-01-07', '--target-org', 'kvell', '--method', 'GET']);
        expect(calls[1].args).toEqual(['api', 'request', 'rest', '/services/apexrest/kvell/v1/act', '--target-org', 'kvell', '--method', 'POST', '--header', 'Content-Type:application/json', '--body', '-']);
        expect(JSON.parse(calls[1].input)).toEqual({ action: 'send', ids: ['m1'] });
        expect(where).toBe('maple.my.salesforce.com, signed in as dana@maple.test');
        expect(JSON.stringify([calls.map((c) => c.args), where])).not.toContain('00Dsecret');
        await api.get('history');
        expect(calls.at(-1).args[3]).toBe('/services/apexrest/kvell/v1/history');
    });

    test('a CLI that can\'t sign in, isn\'t installed or answers something else is said in words; no answer in time is NoAnswer', async () => {
        const failing = salesforce({ run: async () => ({ code: 1, stdout: '', stderr: ' ›   Warning: update available\nError (1): No authorization information found for kvell.\n' }) });
        expect((await failing.get('center')).message).toBe('Kvell couldn\'t reach Salesforce through the Salesforce CLI\'s login "kvell" (Error (1): No authorization information found for kvell.). Nothing was done. Sign in again with: sf org login web --alias kvell');
        const missing = salesforce({ run: async () => { throw Object.assign(new Error('spawn sf ENOENT'), { code: 'ENOENT' }); } });
        expect((await missing.post('act', {})).message).toContain('(the Salesforce CLI, sf, isn\'t installed here)');
        const odd = salesforce({ alias: 'other', run: async () => { throw new Error('boom'); } });
        expect((await odd.get('center')).message).toBe('Kvell couldn\'t reach Salesforce through the Salesforce CLI\'s login "other". Nothing was done. Sign in again with: sf org login web --alias other');
        const notKvell = salesforce({ run: async () => ({ code: 1, stdout: '[{"errorCode":"NOT_FOUND","message":"Could not find a match for URL"}]', stderr: ' ›   Warning: update available' }) });
        expect((await notKvell.get('center')).message).toBe('Kvell\'s connector isn\'t installed in the Salesforce behind the CLI login "kvell" (Salesforce answered: Could not find a match for URL). Nothing was done.');
        const other = salesforce({ run: async () => ({ code: 1, stdout: '[{"errorCode":"REQUEST_LIMIT_EXCEEDED","message":"TotalRequests Limit exceeded."}]', stderr: '' }) });
        expect((await other.get('center')).message).toBe('Salesforce answered: TotalRequests Limit exceeded. Nothing was done.');
        const expired = salesforce({ run: async () => ({ code: 1, stdout: '[{"errorCode":"INVALID_SESSION_ID","message":"Session expired or invalid"}]', stderr: '' }) });
        expect((await expired.get('center')).message).toContain('Sign in again with: sf org login web --alias kvell');
        const silent = salesforce({ run: async () => ({ code: 0, stdout: 'x', stderr: '' }) });
        expect((await silent.get('center')).message).toContain('"kvell" (x). Nothing was done.');
        const empty = salesforce({ run: async () => ({ code: 1, stdout: '', stderr: '' }) });
        expect((await empty.get('center')).message).toContain('"kvell". Nothing was done.');
        const late = salesforce({ run: async () => { throw new NoAnswer('timeout'); } });
        await expect(late.get('center')).rejects.toBeInstanceOf(NoAnswer);
        expect(await salesforce({ run: async () => ({ stdout: '{}' }) }).where()).toBe('the Salesforce CLI login "kvell"');
        expect(await salesforce({ run: async () => { throw new Error('x'); } }).where()).toBe('the Salesforce CLI login "kvell"');
    });

    test('runSf runs a program without a shell, feeding it standard input, and gives up after its time', async () => {
        const echoed = await runSf(['-e', 'process.stdin.pipe(process.stdout); process.stderr.write("e")'], 'hello', 5000, process.execPath);
        expect(echoed).toEqual({ code: 0, stdout: 'hello', stderr: 'e' });
        await expect(runSf(['-e', 'setTimeout(() => {}, 5000)'], '', 100, process.execPath)).rejects.toBeInstanceOf(NoAnswer);
        await expect(runSf([], '', 1000, 'kvell-no-such-program')).rejects.toMatchObject({ code: 'ENOENT' });
    });

    test('a letter split between two pieces of an answer stays whole', async () => {
        // José, its é (two bytes) sent one byte at a time, on both streams.
        const program = 'const b = Buffer.from("José"); const w = (s) => { s.write(b.subarray(0, 4)); setTimeout(() => s.write(b.subarray(4)), 100); }; w(process.stdout); w(process.stderr);';
        expect(await runSf(['-e', program], '', 5000, process.execPath)).toEqual({ code: 0, stdout: 'José', stderr: 'José' });
    });
});

describe('API-3 API-4 reads are the screens\' own, and every answer names the center and the date', () => {
    test('a read takes Salesforce\'s time and the records around the date, as the screens read them', async () => {
        const { org, session, call } = setup();
        const answer = await call('read_day', {});
        expect(org.calls[0]).toEqual({ get: 'center', params: windowAround('2026-12-07') });
        expect(windowAround('2026-12-07')).toEqual({ from: '2026-11-30', to: '2027-01-07' });
        expect(session.seen).toBe(SEEN);
        expect(answer.text.split('\n')[0]).toBe('Maple Test Center · Mon, Dec 7, 2026 (today at the center)');
        const tomorrow = await call('read_day', { date: 'tomorrow' });
        expect(tomorrow.text.split('\n')[0]).toBe('Maple Test Center · Tue, Dec 8, 2026');
        expect(longDate('2026-12-24')).toBe('Thu, Dec 24, 2026');
    });

    test('SETUP-191 every answer\'s heading says today at the center in its own word for itself', async () => {
        const { org, call } = setup();
        org.records.centers[0].Words__c = '{"center":"co-op"}';
        expect((await call('read_day', {})).text.split('\n')[0]).toBe('Maple Test Center · Mon, Dec 7, 2026 (today at the co-op)');
    });

    test('a center Kvell can\'t read is said in Kvell\'s words, and a time zone it doesn\'t know falls back to the computer\'s', async () => {
        const { org, session, call } = setup();
        org.next = [];
        org.api.get = async () => ({ ok: false, kind: 'refused', message: 'You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.' });
        expect(await call('read_day', {})).toEqual({ text: 'You don\'t have access to Kvell. Ask your Salesforce administrator for the Kvell Admin permission set.', error: true });
        expect(new KvellSession(org.api).today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        session.data = { center: { timeZone: 'Not/AZone' } };
        expect(session.today()).toBe('2026-12-07');
        org.api.get = async () => undefined;
        expect((await call('read_history', {})).text).toBe('Kvell didn\'t answer in words it could read. Nothing was done.');
    });
});

describe('API-5 names and inputs are Kvell\'s exactly, never guessed', () => {
    test('a name not in Kvell is refused with the names that are; letter case and spaces don\'t matter', async () => {
        const { call } = setup();
        expect((await call('read_teacher_week', { teacher: 'Ana' })).text).toBe('No teacher is called "Ana" in Kvell. The teachers are: Ana Example, Ben Sample, Cara Float, Dov Test, Eve Gone.');
        expect((await call('read_room_week', { room: 'Toddlers' })).text).toBe('No room or special program is called "Toddlers" in Kvell. The rooms are: Infants 3, Old Room, Toddlers 1. The special programs are: none yet.');
        expect((await call('read_teacher_week', { teacher: '  ana   EXAMPLE ' })).error).toBeUndefined();
    });

    test('two records with one name, an unknown tool, input, date, time or kind of list are refused in words', async () => {
        const { org, call } = setup();
        org.records.teachers.push({ Id: 't-ana2', Name: 'Ana Example', Active__c: true });
        expect((await call('read_teacher_week', { teacher: 'Ana Example' })).text).toBe('More than one teacher is called "Ana Example". Please rename one in Kvell first.');
        expect((await call('make_coffee', {})).text).toMatch(/^Kvell has no tool called "make_coffee". Its tools are: read_day, /);
        expect((await call('read_day', { day: 'today', room: 'x' })).text).toBe('read_day doesn\'t take "day" and "room". It takes: date, location. Nothing was done.');
        expect((await call('read_messages_to_send', { x: '1' })).text).toBe('read_messages_to_send doesn\'t take "x". It takes: location. Nothing was done.');
        expect((await call('assign_cover', { teacher: 'Ana Example' })).text).toBe('assign_cover needs room, date, start and end. Nothing was done.');
        expect((await call('read_day', { date: 5 })).text).toBe('date must be written as text. Nothing was done.');
        expect((await call('read_day', { date: 'next week' })).text).toBe('"next week" isn\'t a date Kvell can read. Give it like 2026-12-08, or say today or tomorrow.');
        expect((await call('read_day', { date: '2026-02-30' })).error).toBe(true);
        expect((await call('read_cover_options', { room: 'Infants 3', date: 'today', start: '9', end: '10:00' })).text).toBe('"9" isn\'t a time. Use hours and minutes, like 09:30. (start)');
        expect((await call('read_time_off', { show: 'old' })).text).toBe('"old" isn\'t one of the lists Kvell keeps. Choose new, set aside, accepted, not approved or all.');
        expect((await call('remove_cover', { teacher: 'Ana Example', room: 'Infants 3', date: '' })).text).toBe('remove_cover needs date. Nothing was done.');
    });
});

describe('API-6 no absence reason or request words through the connector', () => {
    test('the day, the week and time off never show them, even if Salesforce sent one', async () => {
        const { org, call } = setup();
        org.api.get = (orig => async (...a) => { const r = await orig(...a); if (r.records) r.records.absences[0].Reason__c = 'Private reason 7731'; return r; })(org.api.get);
        const said = [await call('read_day', {}), await call('read_teacher_week', { teacher: 'Ben Sample' }), await call('read_time_off', { show: 'all' })].map((a) => a.text).join('\n');
        expect(said).not.toMatch(/Private reason 7731|Private words 4410/);
        expect(said).toContain('Ben Sample, 1:00 PM to 3:00 PM');
    });
});

describe('API-7 each tool says what its answer is and is not', () => {
    test.each(TOOLS.map((t) => [t.name, t]))('%s', (name, tool) => {
        expect(tool.description.length).toBeGreaterThan(80);
        expect(tool.description).toMatch(/\bIt (is|does|never|records|removes|changes|saves|sends)/);
        expect(tool.description).toMatch(/\b(not|never|nothing|no)\b/);
        expect(tool.description).not.toMatch(/\b(Id|__c|record ID)\b/);
    });
});

describe('API-19 reading a day, a week, who could cover, time off, messages and history', () => {
    test('the day lists rooms short as the home says them, covers, who is absent, setup needs and what waits', async () => {
        const { org, call } = setup();
        org.records.covers.push({ Id: 'cv1', Teacher__c: 't-cara', Room__c: 'r2', Date__c: '2026-12-07', Start_Time__c: '10:00:00.000Z', End_Time__c: '11:00:00.000Z' });
        org.records.covers.push({ Id: 'cv0', Teacher__c: 't-ana', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '09:00:00.000Z', End_Time__c: '09:30:00.000Z' });
        org.records.covers.push({ Id: 'cv2', Teacher__c: 't-cara', Room__c: 'r2', Date__c: '2026-12-07', Start_Time__c: '08:00:00.000Z', End_Time__c: '08:30:00.000Z' });
        org.records.absences.push({ Id: 'a-0', Teacher__c: 't-ana', Date__c: '2026-12-07', Start_Time__c: '16:00:00.000Z', End_Time__c: '17:00:00.000Z' });
        org.records.ageGroups.push({ Id: 'g2', Name: 'Broken', Children_Per_Teacher__c: 0 });
        org.records.messages.push({ Id: 'm1', Teacher__c: 't-ana', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Copy', Body__c: 'Hi Ana' });
        const text = (await call('read_day', {})).text;
        expect(text).toContain('Open 7:00 AM to 6:00 PM.');
        expect(text).toContain('Rooms needing a look · 1 room\n- Toddlers 1: 1 of 2 (1 under), 1:00 PM to 3:00 PM');
        expect(text).toContain('Covers\n- Cara Float covering Infants 3, 8:00 AM to 8:30 AM\n- Cara Float covering Infants 3, 10:00 AM to 11:00 AM\n- Ana Example covering Toddlers 1, 9:00 AM to 9:30 AM');
        expect(text).toContain('Absent\n- Ana Example, 4:00 PM to 5:00 PM\n- Ben Sample, 1:00 PM to 3:00 PM');
        expect(text).toContain('Setup needs\n- Broken: Children per teacher must be 1 or more');
        expect(text).toContain('Messages waiting in To send: 1. Time off requests waiting: 3.');
        expect(text).toMatch(/It is not a suggestion of who should cover: Kvell never suggests\.$/);
    });

    test('a quiet day, a closed day and a weekend say so', async () => {
        const { org, call } = setup();
        const quiet = (await call('read_day', { date: '2026-12-08' })).text;
        expect(quiet).toContain('- Every room is fully staffed.');
        expect(quiet).toContain('Covers\n- None.');
        expect(quiet).toContain('Absent\n- Nobody.');
        org.records.specialDays.push({ Id: 's1', Name: 'Snow day', Date__c: '2026-12-09', Closed__c: true });
        expect((await call('read_day', { date: '2026-12-09' })).text).toContain('Not open on Wed, Dec 9. Snow day. Nobody is planned in.');
        expect((await call('read_day', { date: '2026-12-12' })).text).toContain('Not open on Sat, Dec 12. Nobody is planned in.');
    });

    test('a teacher\'s week says where they are each day; a room\'s week its needs, problems and covers', async () => {
        const { org, call } = setup();
        org.records.covers.push({ Id: 'cv1', Teacher__c: 't-cara', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '13:00:00.000Z', End_Time__c: '15:00:00.000Z' });
        org.records.usualBlocks.push({ Id: 'bx', Teacher__c: 't-dov', Kind__c: 'Break', Weekday__c: 'Tuesday', Start_Time__c: '12:00:00.000Z', End_Time__c: '12:30:00.000Z' });
        org.records.usualBlocks.push({ Id: 'by', Teacher__c: 't-dov', Kind__c: 'Planning', Weekday__c: 'Wednesday', Start_Time__c: '12:00:00.000Z', End_Time__c: '12:30:00.000Z' });
        org.records.usualBlocks.push({ Id: 'bz', Teacher__c: 't-dov', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Thursday', Start_Time__c: '12:00:00.000Z', End_Time__c: '12:30:00.000Z' });
        const cara = (await call('read_teacher_week', { teacher: 'Cara Float', date: '2026-12-09' })).text;
        expect(cara).toContain('Cara Float\'s week');
        expect(cara).toContain('- Mon, Dec 7: On shift, not in a room 7:00 AM to 1:00 PM; Covering Toddlers 1 1:00 PM to 3:00 PM; On shift, not in a room 3:00 PM to 6:00 PM');
        expect(cara).toContain('- Sat, Dec 12: Closed');
        const ben = (await call('read_teacher_week', { teacher: 'Ben Sample' })).text;
        expect(ben).toContain('Absent 1:00 PM to 3:00 PM');
        const dov = (await call('read_teacher_week', { teacher: 'Dov Test' })).text;
        expect(dov).toContain('On break 12:00 PM to 12:30 PM');
        expect(dov).toContain('Planning time 12:00 PM to 12:30 PM');
        expect(dov).toContain('Double-booked (Toddlers 1 and Infants 3) 12:00 PM to 12:30 PM');
        expect((await call('read_teacher_week', { teacher: 'Eve Gone' })).text).toContain('Eve Gone\'s week (no longer an active teacher)\n- Mon, Dec 7: Not scheduled');
        const room = (await call('read_room_week', { room: 'Toddlers 1' })).text;
        expect(room).toContain('- Mon, Dec 7: Needs 2, open 7:00 AM to 6:00 PM. Fully staffed. Cara Float covering 1:00 PM to 3:00 PM.');
        org.records.covers = [];
        const short = (await call('read_room_week', { room: 'Toddlers 1' })).text;
        expect(short).toContain('- Mon, Dec 7: Needs 2, open 7:00 AM to 6:00 PM. 1 of 2 (1 under), 1:00 PM to 3:00 PM.');
        expect(short).toContain('- Sun, Dec 13: Closed');
        expect((await call('read_room_week', { room: 'Old Room' })).text).toContain('Old Room\'s week (not an active room)\n- Mon, Dec 7: Closed');
    });

    test('R14 SHOW-101 who could cover is every active teacher grouped by the facts and alphabetical within each group, with facts and effects as Assign cover, never ranked (D23, D98)', async () => {
        const { org, call } = setup();
        org.records.absences.push({ Id: 'a-2', Teacher__c: 't-dov', Date__c: '2026-12-07', Start_Time__c: '13:00:00.000Z', End_Time__c: '14:00:00.000Z' });
        org.records.usualBlocks.push({ Id: 'bx', Teacher__c: 't-cara', Kind__c: 'Break', Weekday__c: 'Monday', Start_Time__c: '13:00:00.000Z', End_Time__c: '13:30:00.000Z' });
        const text = (await call('read_cover_options', { room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' })).text;
        const rows = text.split('\n').filter((l) => l.startsWith('- '));
        // The groups in Assign cover's order, each headed as the panel heads it, with how many are in it.
        expect(text.split('\n').filter((l) => l.includes(' then · '))).toEqual([
            'On a break or planning time then · 1 teacher',
            'In another room then · 1 teacher',
            'Already in this room then · 1 teacher',
            'Absent then · 1 teacher'
        ]);
        expect(rows.map((r) => r.slice(2).split(':')[0])).toEqual(['Cara Float', 'Dov Test', 'Ana Example', 'Ben Sample']);
        // A partial fit is said part by part, as the screens say it (SHOW-101).
        expect(rows[0]).toBe('- Cara Float: On break 1:00 PM to 1:30 PM, then free');
        expect(rows[1]).toBe('- Dov Test: Absent 1:00 PM to 2:00 PM, then in Infants 3. Infants 3 would be 1 under, 2:00 PM to 3:00 PM; Absent then, so this won\'t count');
        expect(rows[2]).toBe('- Ana Example: Already in this room, 1:00 PM to 3:00 PM');
        expect(rows[3]).toBe('- Ben Sample: Absent, 1:00 PM to 3:00 PM. Absent then, so this won\'t count');
        expect(text).toContain('It is not a ranking or a suggestion');
        org.records.covers.push({ Id: 'cv1', Teacher__c: 't-cara', Room__c: 'r2', Date__c: '2026-12-08', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z' });
        org.records.usualBlocks = org.records.usualBlocks.filter((b) => b.Teacher__c !== 't-ana');
        const next = (await call('read_cover_options', { room: 'Toddlers 1', date: '2026-12-08', start: '09:00', end: '10:00' })).text;
        expect(next).toContain('- Ana Example: Not scheduled, 9:00 AM to 10:00 AM');
        expect(next).toContain('- Cara Float: Covering Infants 3, 9:00 AM to 10:00 AM');
        expect((await call('read_cover_options', { room: 'Toddlers 1', date: 'today', start: '13:02', end: '15:00' })).text).toBe('Use times on 5-minute marks, such as 7:30 or 7:35.');
        expect((await call('read_cover_options', { room: 'Old Room', date: 'today', start: '13:00', end: '15:00' })).text).toBe('Old Room isn\'t an active room, so nobody can cover it.');
        org.records.usualBlocks.push(
            { Id: 'bp', Teacher__c: 't-dov', Kind__c: 'Planning', Weekday__c: 'Wednesday', Start_Time__c: '09:00:00.000Z', End_Time__c: '09:30:00.000Z' },
            { Id: 'bq', Teacher__c: 't-dov', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Wednesday', Start_Time__c: '09:30:00.000Z', End_Time__c: '10:00:00.000Z' }
        );
        const wednesday = (await call('read_cover_options', { room: 'Toddlers 1', date: '2026-12-09', start: '09:00', end: '10:00' })).text;
        expect(wednesday).toContain('- Dov Test: Planning time 9:00 AM to 9:30 AM, then double-booked');
        org.records.teachers.forEach((t) => (t.Active__c = false));
        expect((await call('read_cover_options', { room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' })).text).toContain('- No active teachers.');
    });

    test('a lead the center requires shows as no lead in what choosing someone would do', async () => {
        const { org, call } = setup();
        org.records.centers[0].Words__c = '{"room":"classroom","rooms":"classrooms"}';
        org.records.usualBlocks = org.records.usualBlocks.filter((b) => b.Teacher__c !== 't-cara');
        const text = (await call('read_cover_options', { room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' })).text;
        expect(text).toContain('- Cara Float: Not scheduled');
        expect((await call('read_teacher_week', { teacher: 'Cara Float' })).text).toContain('Not scheduled');
        org.records.usualBlocks.push({ Id: 'bc', Teacher__c: 't-cara', Kind__c: 'On Shift', Weekday__c: 'Monday', Start_Time__c: '07:00:00.000Z', End_Time__c: '18:00:00.000Z' });
        expect((await call('read_teacher_week', { teacher: 'Cara Float' })).text).toContain('On shift, not in a classroom');
    });

    test('MSG-50 time off lists each request\'s teacher, days and status, never its reason (D25, D99); messages their route and text; history its changes', async () => {
        const { org, call } = setup();
        org.records.requests.push({ Id: 'q-5', Teacher__c: null, From__c: 'someone@else.test', Source__c: 'Email', Kind__c: 'Odd', Status__c: 'New' });
        org.records.requests.push({ Id: 'q-6', Teacher__c: null, Source__c: 'Weird', Status__c: 'Accepted', Start_Date__c: '2026-12-01', End_Date__c: '2026-12-02', Start_Time__c: '09:00:00.000Z', End_Time__c: '11:00:00.000Z' });
        const fresh = (await call('read_time_off', {})).text;
        expect(fresh).toContain('Time off requests, new: 4');
        expect(fresh).toContain('- someone@else.test (no teacher matched): No dates yet, whole day. New, forwarded by email.');
        expect(fresh).toContain('- Ana Example: Wed, Dec 9, whole day. New, pasted.');
        expect(fresh).toContain('- Dov Test: Mon, Dec 14 to Fri, Dec 18, whole day. New, the teacher form.');
        expect(fresh).toContain('- Cara Float: Thu, Dec 10, whole day. New, forwarded by email. It changes an earlier request.');
        expect((await call('read_time_off', { show: 'set aside' })).text).toContain('- Ben Sample: Fri, Dec 11, whole day. Set aside, from a file.');
        const accepted = (await call('read_time_off', { show: 'Accepted' })).text;
        expect(accepted).toContain('- No teacher matched: Tue, Dec 1 to Wed, Dec 2, 9:00 AM to 11:00 AM. Accepted, pasted.');
        org.records.requests = [{ Id: 'q-7', Teacher__c: 't-ana', Status__c: 'Odd', End_Date__c: '2026-12-20' }];
        expect((await call('read_time_off', {})).text).toContain('- Ana Example: First day not given, until Sun, Dec 20, whole day. New, pasted.');
        org.records.teachers[3].Email__c = null;
        org.records.messages.push(
            { Id: 'm1', Teacher__c: 't-ana', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email', Body__c: 'Hi Ana,\nYou cover Infants 3.', Kind__c: 'Update', Changed_Since_Edit__c: true },
            { Id: 'm2', Teacher__c: 't-dov', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email', Body__c: 'Hi Dov' },
            { Id: 'm3', Teacher__c: 't-ben', Date__c: '2026-12-07', Status__c: 'Draft', Channel__c: 'Copy' },
            { Id: 'm4', Teacher__c: 't-cara', Date__c: '2026-12-07', Status__c: 'Failed', Channel__c: 'Salesforce Email', Result__c: 'Salesforce didn\'t send it: bad address' },
            { Id: 'm5', Teacher__c: 't-cara', Date__c: '2026-12-06', Status__c: 'Failed', Channel__c: 'Salesforce Email' }
        );
        const msgs = (await call('read_messages_to_send', {})).text;
        expect(msgs).toContain('Messages waiting in To send: 3');
        expect(msgs).toContain('- To Ana Example, Tue, Dec 8, 2026. By email. Update; Changed since you edited.\n    Hi Ana,\n    You cover Infants 3.');
        expect(msgs).toContain('- To Dov Test, Tue, Dec 8, 2026. Can\'t go by email: Dov Test has no email address.');
        expect(msgs).toContain('- To Ben Sample, Mon, Dec 7, 2026. Copy it and send it yourself.');
        expect(msgs).toContain('- Didn\'t go: to Cara Float, Mon, Dec 7, 2026: Salesforce didn\'t send it: bad address');
        expect(msgs).toContain('- Didn\'t go: to Cara Float, Sun, Dec 6, 2026: no reason given');
        // MSG-50: a message the admin wrote about no day says so, never "null"; the list says drafts aren't all from changes.
        org.records.messages.push(
            { Id: 'm6', Teacher__c: 't-dov', Date__c: null, Status__c: 'Draft', Kind__c: 'Written', Channel__c: 'Copy', Body__c: 'Staff meeting' },
            { Id: 'm7', Teacher__c: 't-dov', Date__c: null, Status__c: 'Failed', Kind__c: 'Written', Channel__c: 'Salesforce Email', Result__c: 'bad address' }
        );
        const written = (await call('read_messages_to_send', {})).text;
        expect(written).toContain('- To Dov Test, not about one day. Copy it and send it yourself.\n    Staff meeting');
        expect(written).toContain('- Didn\'t go: to Dov Test, not about one day: bad address');
        expect(written).toContain('and any the person wrote themselves; nothing has been sent.');
        expect(written).not.toContain('null');
        // MSG-501: a room message is marked as one.
        org.records.messages.push({ Id: 'm8', Teacher__c: 't-ben', Date__c: '2026-12-08', Status__c: 'Draft', Kind__c: 'Room', Channel__c: 'Copy', Body__c: 'Cara Float will be in Infants 3.' });
        expect((await call('read_messages_to_send', {})).text).toContain('- To Ben Sample, Tue, Dec 8, 2026. Copy it and send it yourself. About who is in their room.\n    Cara Float will be in Infants 3.');
        // KIND-13: in the center's word for a room.
        const own = org.records.centers[0].Words__c;
        org.records.centers[0].Words__c = '{"room":"studio"}';
        expect((await call('read_messages_to_send', {})).text).toContain('About who is in their studio.');
        org.records.centers[0].Words__c = own;
        org.records.messages = org.records.messages.filter((m) => !['m6', 'm7', 'm8'].includes(m.Id));
        org.history = [
            { id: 'e2', label: 'Added a cover, Cara Float in Infants 3', at: '2026-12-07T14:12:00.000Z', byId: 'u1', by: 'Dana', undone: true },
            { id: 'e1', label: 'Recorded an absence, Ben Sample', at: '2026-12-07T13:05:00.000Z', byId: 'u2', by: 'Jordan' },
            { id: 'e0', label: 'Changed the center\'s settings', at: '2026-12-07T13:00:00.000Z', byId: 'u3' }
        ];
        const history = (await call('read_history', {})).text;
        expect(history).toContain('Changes: 3\n- 9:12 AM, You: Added a cover, Cara Float in Infants 3 (Undone)\n- 8:05 AM, Jordan: Recorded an absence, Ben Sample\n- 8:00 AM, Someone: Changed the center\'s settings');
        org.api.get = (orig => async (r, p) => (r === 'history' ? { ok: true, me: 'u1', more: true, entries: r === 'history' && p.day === '2026-12-08' ? [org.history[1]] : undefined } : orig(r, p)))(org.api.get);
        org.records.centers[0].Time_Zone__c = 'Not/AZone';
        expect((await call('read_history', { date: 'today' })).text).toContain('Changes: 0\nOlder entries not shown.');
        expect((await call('read_history', { date: '2026-12-08' })).text).toMatch(/Changes: 1\n- \d+:05 [AP]M, Jordan: Recorded an absence, Ben Sample/);
    });
});
