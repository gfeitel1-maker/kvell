/**
 * The strange sheet (step 4.6), what is answered and written rather than shown: every door answer the shared cases
 * reach, every answer of the connector's tools, and every message Kvell words, on a made-up department whose every
 * word is nonsense (lib/strangeSheet.js). No early childhood word may be left but those listed here, each with why.
 * The screens, pop-ups and printed pages are opened by skills/test/screen-check/words.mjs.
 */
import fs from 'fs';
import path from 'path';
import { memoryDoor } from '../core/door/memoryDoor';
import { rustDoor } from '../core/door/rustDoor.ts';
import table from '../core/door/cases/staticresources/KvellDoorCases.json';
import accessTable from '../core/door/cases/staticresources/KvellAccessDoorCases.json';
import { wordsFor } from 'c/kvellWords';
import { kvellWording, WORDING_KINDS, fieldLabel, FIELDS, draftsFor } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { KvellSession } from '../salesforce/connect/session.ts';
import { TOOLS, callTool } from '../salesforce/connect/tools.ts';
import { fakeOrg, centerRecords, CODE, NOW } from '../salesforce/connect/__tests__/fakeOrg';
import { retell } from '../skills/test/screen-check/retell';
import { STRANGE, EARLY } from './lib/strangeSheet';

// Every location's sheet is the strange one, as in the words check's preview.
jest.mock('c/kvellKinds', () => {
    const real = jest.requireActual('c/kvellKinds');
    return { ...real, sheetOf: () => require('./lib/strangeSheet').STRANGE };
});

const clone = (x) => JSON.parse(JSON.stringify(x));
const WORDS = wordsFor({}, STRANGE);

/** Where early childhood's words may stand, each with why. Every entry must be met, so the list only gets shorter. */
const LEFT = [
    { says: /Please set up your center first, in Setup\./g, why: 'said before there is a center, so before there are words (KIND-13)' },
    { says: /A ratio must be at least 1 child per teacher\./g, why: "Salesforce's validation rule, fixed words every keeper says the same (KIND-13)" },
    { says: /\{Center\}|\{Center contact\}|\{Covers in their room\}/g, why: "a fill-in field's name as stored in centers' own wording (KIND-14)" },
    { says: /This teacher has no email address\./g, why: "kept on the message when a send fails; a send carries no words, so it stays (the plan's hard parts)" },
    { says: /Their name is still in the name of a room, program or age group\./g, why: "of a department the person may not open, whose words may not be told (KIND-13)" }
];
const met = new Set();
function left(texts) {
    return [...new Set(texts)].filter((text) => {
        const rest = LEFT.reduce((t, { says }, i) => t.replace(says, () => (met.add(i), ' ')), text);
        return EARLY.test(rest);
    });
}

/** The lines still holding one of those words. */
const lines = (texts) => [...new Set(texts.flatMap((t) => left(t.split('\n'))))];

// ---------- the door ----------

/** What a door's answer says in words. */
const saidBy = (answer) => [answer.message, answer.said, answer.warning, ...(answer.results ?? []).map((r) => r.result)].filter((t) => typeof t === 'string' && t);

/** One case of the shared table played with the strange words on every change, and what each answer said. */
function play(shared, make) {
    const c = retell(shared); // the change's own names too
    const records = retell(c.empty ? {} : clone(table.records));
    if (c.also && !c.empty) {
        for (const list of ['ageGroups', 'rooms', 'teachers', 'programs', 'programDays', 'specialDays']) for (const r of records[list]) r.Center__c = 'c1';
        for (const [list, more] of Object.entries(retell(clone(table.also)))) records[list] = [...(records[list] ?? []), ...more];
    }
    for (const [list, byId] of Object.entries(c.set ?? {})) {
        for (const [id, fields] of Object.entries(byId)) {
            const r = records[list].find((x) => x.Id === id);
            for (const [field, value] of Object.entries(retell(fields))) {
                if (value === null) delete r[field];
                else r[field] = value;
            }
        }
    }
    const removed = (c.gone ?? []).map((id) => {
        const [list, r] = Object.entries(records).flatMap(([l, rs]) => rs.filter((x) => x.Id === id).map((x) => [l, x]))[0];
        records[list] = records[list].filter((x) => x !== r);
        return [id, r.Center__c ?? null];
    });
    const idLast = c.startLast ?? (c.empty ? 0 : c.also ? table.alsoLast : table.last);
    const door = make(records, { me: 'u1', users: table.users, overseers: c.overseers ?? [], saved: { idLast, ...(removed.length ? { removed } : {}) } });
    const startSeen = door.now();
    const made = [];
    const refs = {};
    const resolve = (x) => JSON.parse(JSON.stringify(x), (k, v) => (typeof v === 'string' && v.startsWith('$made.') ? refs[v.slice(6)] : v));
    const entry = (n) => (n === '$last' ? made.at(-1) : n === '$first' ? made[0] : made[Number(n.slice(1)) - 1]);
    const said = [];
    const send = (change, seen, by) => {
        const answer = change.send
            ? door.send(change.send, change.label, { by })
            : door.apply({ ...(change.undo ? { ...change, undo: entry(change.undo) } : { seen, ...change }), words: WORDS }, { by });
        said.push(...saidBy(answer));
        return answer;
    };
    for (const e of c.earlier ?? []) {
        const answer = send(resolve(e.change), door.now(), e.by);
        made.push(answer.entryId);
        Object.assign(refs, answer.ids);
    }
    send(resolve(c.change), c.seen === 'start' ? startSeen : c.seen === 'same' ? door.history.at(-1).at : door.now(), 'u1');
    return said;
}

const wasm = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '../core/door/kvellDoor.wasm')));
const KEEPERS = [
    ['the in-memory door', memoryDoor],
    ['the keeper in Rust, as built', (records, options) => rustDoor(records, { wasm, ...options })]
];

describe('KIND-13 KIND-15 on the strange sheet, a door answers in its words', () => {
    test.each(KEEPERS)('every case of the shared table: %s', (name, make) => {
        const said = table.cases.flatMap((c) => play(c, make));
        expect(table.cases.length).toBeGreaterThan(100);
        expect(said.length).toBeGreaterThan(50);
        expect(said.join(' ')).toMatch(/zorp/);
        expect(lines(said)).toEqual([]);
    });

    test.each(KEEPERS)('a send to a teacher with no address, and an erasure in a department that may not be opened: %s', (name, make) => {
        const records = retell(clone(table.records));
        const teacher = records.teachers[0];
        delete teacher.Email__c;
        records.messages = [{ Id: 'm-none', Center__c: teacher.Center__c, Teacher__c: teacher.Id, Date__c: '2026-12-07', Channel__c: 'Email', Status__c: 'Draft', Subject__c: 'A change to your day', Body__c: 'Hello' }];
        const sent = make(records, { me: 'u1', users: table.users }).send(['m-none'], 'Sent a message', { by: 'u1' });
        expect(saidBy(sent)).toContain('This teacher has no email address.');

        const c = accessTable.cases.find((x) => x.name.startsWith('elsewhere, no room or program is named'));
        const base = retell(clone(accessTable.bases[c.base]));
        const door = make(base.records, { me: null, users: base.users, emails: base.emails ?? {}, overseers: base.overseers ?? [], left: base.left ?? [], saved: base.state });
        const erased = door.apply({ ...c.call.with, words: WORDS }, { by: c.call.by });
        expect(saidBy(erased).join(' ')).toContain('Someone who opens that department can rename it.');

        expect(lines([...saidBy(sent), ...saidBy(erased)])).toEqual([]);
    });
});

// ---------- the connector ----------

describe('KIND-13 KIND-15 on the strange sheet, the connector answers in its words', () => {
    test('every tool, its refusals, its changes and the messages they draft', async () => {
        const records = retell(centerRecords());
        // One that failed before, as Kvell keeps it: its result is Kvell's sentence, which the connector repeats.
        records.messages = [{ Id: 'm-none', Teacher__c: 't-dov', Date__c: '2026-12-07', Channel__c: 'Email', Status__c: 'Failed', Result__c: 'This teacher has no email address.', Subject__c: 'A change to your day', Body__c: 'Hello' }];
        const org = fakeOrg(records);
        const session = new KvellSession(org.api, { now: () => NOW });
        const said = [];
        const called = new Set();
        const call = async (name, args = {}, ctx) => {
            const answer = await callTool(session, name, args, ctx);
            called.add(name);
            said.push(answer.text ?? [answer.ask.message, ...(answer.ask.would ?? [])].join('\n'));
            return answer;
        };
        for (const date of [undefined, '2026-12-12', 'someday']) await call('read_day', { date });
        for (const teacher of ['Ana Example', 'Ben Sample', 'Eve Gone', 'Nobody Here']) await call('read_teacher_week', { teacher });
        for (const room of ['Hollows 1', 'Old Plim', 'Nowhere']) await call('read_room_week', { room });
        for (const [room, start, end] of [['Hollows 1', '09:00', '10:00'], ['Old Plim', '09:00', '10:00'], ['Hollows 1', '10:00', '09:00'], ['Hollows 1', '9', '10:00']]) {
            await call('read_cover_options', { room, date: '2026-12-08', start, end });
        }
        for (const show of [undefined, 'all', 'what']) await call('read_time_off', { show });
        await call('read_history', {});
        await call('record_absence', { teacher: 'Ana Example', date: '2026-12-08' });
        await call('record_absence', { teacher: 'Ana Example', date: '2026-12-08' });
        await call('record_absence', { teacher: 'Ben Sample', date: '2026-12-09', start: '09:00', end: '10:00', reason: 'Whim' });
        await call('assign_cover', { teacher: 'Cara Drifter', room: 'Hollows 1', date: '2026-12-08', start: '07:00', end: '12:00' });
        await call('assign_cover', { teacher: 'Cara Drifter', room: 'Hollows 1', date: '2026-12-08', start: '07:00', end: '12:00' });
        await call('assign_cover', { teacher: 'Eve Gone', room: 'Hollows 1', date: '2026-12-08', start: '07:00', end: '12:00' });
        await call('read_day', { date: '2026-12-08' });
        await call('read_messages_to_send', {});
        await call('send_messages', {});
        await call('send_messages', {}, { confirm: CODE });
        await call('remove_cover', { teacher: 'Cara Drifter', room: 'Hollows 1', date: '2026-12-08', start: '07:00' });
        await call('remove_cover', { teacher: 'Cara Drifter', room: 'Hollows 1', date: '2026-12-08', start: '07:00' });
        await call('accept_request', { teacher: 'Ana Example', first_day: '2026-12-09' });
        await call('accept_request', { teacher: 'Cara Drifter', first_day: '2026-12-10' });
        await call('accept_request', { teacher: 'Dov Test', first_day: '2026-12-14' });
        await call('set_aside_request', { teacher: 'Cara Drifter', first_day: '2026-12-10' });
        await call('not_approve_request', { teacher: 'Ben Sample', first_day: '2026-12-11' });
        await call('not_approve_request', { teacher: 'Ben Sample', first_day: '2026-12-30' });
        await call('read_history', {});
        await call('read_messages_to_send', {});
        await call('read_day', { location: 'Nowhere' });
        expect([...called].sort()).toEqual(TOOLS.map((t) => t.name).sort());
        expect(said.length).toBeGreaterThan(30);
        expect(said.join(' ')).toMatch(/plim/);
        expect(said.join(' ')).toMatch(/This teacher has no email address\./);
        // The history's lines are saved, and stay as written (KIND-13); made here on this sheet, they use its words.
        expect(lines(said)).toEqual([]);
    });
});

// ---------- the messages ----------

test('KIND-14 KIND-15 on the strange sheet, every message Kvell words and the name on every fill-in field are in its words', () => {
    const texts = WORDING_KINDS.flatMap((kind) => {
        const wording = kvellWording(WORDS)[kind];
        return [wording.subject, wording.body];
    });
    expect(texts).toHaveLength(WORDING_KINDS.length * 2);
    const labels = Object.values(FIELDS).map((field) => fieldLabel(field, WORDS));
    expect(labels).toEqual(expect.arrayContaining(['Plimworks', 'Covers in their plim', 'Plimworks contact']));
    expect(left([...texts, ...labels])).toEqual([]);
    // On early childhood with nothing renamed each button reads as the field it puts in.
    expect(Object.values(FIELDS).map((field) => fieldLabel(field, {}))).toEqual(Object.values(FIELDS));
});

// The drafted texts that are not a whole wording: the message about who is in a room, what it says once the room is
// back to how it was, and the lines for a closed day and for standing in.
test('KIND-15 on the strange sheet, the messages Kvell drafts about a room, a closed day and standing in are in its words', () => {
    const SUNDAY = '2026-12-06';
    const base = retell(smallCenter());
    // One with no name, so what Kvell calls them instead is said too.
    const data = {
        ...base, words: WORDS, messages: [],
        center: { ...base.center, channels: ['email', 'copy'], defaultChannel: 'email', tellRoom: true },
        teachers: base.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid`, name: ['t-cara', 't-ana'].includes(t.id) ? '' : t.name }))
    };
    const draft = (before, after, change) => draftsFor({ before, after, change, today: SUNDAY }).map((d) => d.record);
    const cover = { id: 'v1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '11:00' };
    const covered = { ...data, covers: [...data.covers, cover] };
    const room = draft(data, covered, { type: 'addCover', cover }).find((m) => m.kind === 'room');
    expect(room.body).toMatch(/ will be in .+ from 9:00 to 11:00 AM\./);

    const edited = { ...covered, messages: [{ ...room, id: 'n1', edited: true }] };
    const back = draft(edited, { ...edited, covers: data.covers }, { type: 'removeRecord', kind: 'cover', id: 'v1' }).find((m) => m.id === 'n1');
    expect(back.kvellText).toContain('is back to how it was.');

    const shut = { ...data, center: { ...data.center, specialDays: [{ id: 's1', date: MONDAY, closed: true }] } };
    const closed = draft(data, shut, { type: 'saveRecord', kind: 'specialDay', record: { date: MONDAY, closed: true } });
    expect(closed[0].body).toContain('is closed that day.');

    const standIn = { ...cover, roomId: 'r-tod', start: '07:00', end: '18:00', standsInFor: 't-ana' };
    const away = { ...data, absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: null, end: null }] };
    const standing = draft(away, { ...away, covers: [...away.covers, standIn] }, { type: 'addCover', cover: standIn }).find((m) => m.teacherId === 't-cara');
    expect(standing.body).toContain("You're in for ");

    const texts = [room, closed[0], standing].flatMap((m) => [m.subject, m.body]).concat(back.kvellText);
    expect(lines(texts)).toEqual([]);
});

afterAll(() => expect([...met].sort()).toEqual(LEFT.map((x, i) => i)));
