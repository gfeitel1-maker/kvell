/**
 * The twin run (step 4, piece E, D177): the record keeper in JavaScript (core/door/memoryDoor.js) and the
 * one in Rust (core/engine/door) given the same random calls, from fixed seeds, and held to give the same
 * answers and keep the same records, history and state after every call.
 *
 *   node core/door/compare/twin.mjs [--seeds 1,2,3] [--runs 150] [--calls 50] [--seed S --run R [--moved] [--show]] [--driver path | --wasm]
 *
 * Each run starts a door from the door cases' records (one location or two, or none at all), with made-up
 * admins (some overseers, some gone), and makes `--calls` calls on both: changes of every kind the keeper
 * in Rust has built (MAKERS, below), Undo, files, sending, loads and reads, the clock moving on, and
 * changes that must be refused (read too long ago, pointing at what was removed, at another location's
 * records, or at nothing). What each call says is drawn from the random stream and the JavaScript door's
 * records, so the same seed and run make the same calls. After every call both answers (or what was
 * thrown) and both doors' kept records, history and state must be the same, byte for byte as JSON.
 *
 * Each run is made twice: over a center as every center is now, then over one moved over (`--moved`: only
 * those), whose saved state holds made-up access records, now and then broken, and whose calls are also
 * accessPage, changeAccess and findToErase (docs/engineering/access-door.md), nameSuperAdmin and triedToName, and
 * changePerson and jobsOf (docs/engineering/access-one-person.md), some with teachers joined from the start, and the times a job takes
 * someone, kept, marked and sent (docs/engineering/access-taken.md). Now and then a center is moved over in the middle of a
 * run (moveLook, moveOver, moveCheck: docs/engineering/access-move.md), with answers mostly to what is asked, and goes on so.
 *
 * Allowed: an error JavaScript throws by itself (a TypeError, a RangeError) may be any error in Rust, and
 * a field the keeper in Rust refuses (piece D) where memoryDoor saves it ends that run, counted, as
 * memoryDoor doesn't check fields (D177). A user's fields in the access records may be in another order: removing
 * someone who had neither `Super` nor `Removed` adds both, and each keeper has its own order for them. Anything else that differs is printed with the line that runs
 * that run again, and the run fails.
 *
 * The Rust side is the keeper's test driver (core/engine/door/examples/twin.rs), built with
 *   cd core/engine && cargo build -p kvell-door --example twin
 * and found in $CARGO_TARGET_DIR (else core/engine/target) at debug/examples/twin unless --driver or
 * KVELL_TWIN_DRIVER says where. With --wasm, the Rust side is instead the built core/door/kvellDoor.wasm
 * through core/door/rustDoor.ts, as Cloudflare runs it (records and state read as only what changed since,
 * CLOUD-7): run it after `npm run door:build`.
 * Its host knows UTC and the United States' zones, and puts names in plain order, so the centers here
 * keep to those zones and to names in plain letters. Every name is invented.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { memoryDoor } from '../memoryDoor.js';
import { rustDoor } from '../rustDoor.ts';
import { randomFrom } from '../../engine/compare/centers.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const table = JSON.parse(fs.readFileSync(path.join(root, 'core/door/cases/staticresources/KvellDoorCases.json'), 'utf8'));
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const DAY = 86400000;

// ---------- the Rust side ----------

/** The keeper in Rust through its test driver: one JSON line out, one back. */
function driver(file) {
    const child = spawn(file, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const ask = async (message) => {
        child.stdin.write(`${JSON.stringify(message)}\n`);
        const { value, done } = await lines.next();
        if (done) throw new Error('The keeper in Rust stopped.');
        return JSON.parse(value);
    };
    return {
        open: (records, options) => ask({ open: { records, options } }),
        call: (call, args, by) => ask({ call, args, ...(by === undefined ? {} : { by }) }),
        kept: () => ask({ kept: true }),
        close: () => child.stdin.end()
    };
}

/**
 * The keeper in Rust as a place runs it (`--wasm`): the built core/door/kvellDoor.wasm through
 * core/door/rustDoor.ts, records and state read as only what changed since (CLOUD-7), as Cloudflare reads them.
 */
function wasmDriver() {
    const wasm = new WebAssembly.Module(fs.readFileSync(path.join(root, 'core/door/kvellDoor.wasm')));
    let door = null;
    return {
        open: async (records, options) => {
            try {
                door = rustDoor(clone(records), { wasm, ...clone(options) });
                return {};
            } catch (e) {
                return { error: e.message };
            }
        },
        call: (call, args, by) => onJs(door, { call, args, by }),
        kept: async () => clone({ records: door.records, history: door.history, state: door.state() }),
        close: () => {}
    };
}

// ---------- the JavaScript side ----------

/** Cloudflare's way to send (cloudflare/place.ts, CLOUD-5), as the driver gives it too. */
const cloud = (m) => (m.Channel__c === 'Copy' ? { status: 'Sent', result: 'Copied and sent by the admin.' } : { status: 'Failed', result: "This Kvell can't send email yet." });

const CALLS = {
    apply: (door, [change], by) => door.apply(change, { by }),
    load: (door, args, by) => door.load(...args, { by }),
    whoCanOpen: (door, [location], by) => door.whoCanOpen(location, { by }),
    send: (door, [ids, label, how], by) => door.send(ids, label, { by, deliver: how === 'cloud' ? cloud : undefined }),
    filePart: (door, [location, list], by) => door.file.part(location, list, null, { by }),
    fileLook: (door, [location, since], by) => door.file.look(location, since, { by }),
    fileSoFar: (door, [group], by) => door.file.soFar(group, { by }),
    accessPage: (door, args, by) => door.accessPage({ by }),
    changeAccess: (door, [change], by) => door.changeAccess(change, { by }),
    nameSuperAdmin: (door, [user]) => door.nameSuperAdmin(user),
    triedToName: (door) => door.triedToName(),
    findToErase: (door, [name, number], by) => door.findToErase(name, number, { by }),
    changePerson: (door, [change], by) => door.changePerson(change, { by }),
    jobsOf: (door, [job], by) => door.jobsOf(job, { by }),
    moveLook: (door, [answers, from], by) => door.moveLook(answers, { ...from, by }),
    moveOver: (door, [answers, from], by) => door.moveOver(answers, { ...from, by }),
    moveCheck: (door, [kept], by) => door.moveCheck(kept, { by }),
    wait: (door, [ms]) => door.wait(ms)
};

/** One call on memoryDoor: { answer } or { error, own } (own: thrown by the door in its words, not by JavaScript). */
async function onJs(door, { call, args, by }) {
    try {
        return { answer: clone(await CALLS[call](door, clone(args), by)) ?? null }; // nothing answered is null, as JSON carries it
    } catch (e) {
        return { error: e.message, own: e.constructor === Error };
    }
}

// ---------- what may differ ----------

/**
 * How the keeper in Rust words a field it refuses (piece D, D177), each naming the field. None yet: D
 * adds them.
 */
const FIELD_REFUSALS = [/^"[^"]*" doesn't work for [A-Za-z ]+\. /, /^"[^"]*" isn't a time\. /, /^Kvell doesn't keep [A-Za-z ]+ on this record\. /];

/**
 * The values in a change that their fields don't hold, judged here from the contract (core/door/fields.json)
 * and the records as they were before the call, not by either keeper: a field the record doesn't have, a
 * value the twin sends only as a bad one (BAD, a name of 81 letters), and a link that names no record of its
 * kind, or a user whose name was taken out (the keeper in Rust knows them no more). A link to a removed record is left out (HIST-21 refuses it first, in both keepers), as are `Id`, a
 * location the record has, which the keepers set themselves, and any location in an update (D126).
 */
function badValues(call, before) {
    if (call.call !== 'apply') return [];
    let change = call.args[0];
    try {
        if (typeof change === 'string') change = JSON.parse(change);
    } catch {
        return [];
    }
    if (!Array.isArray(change?.steps)) return [];
    const refs = {}; // what a step made, by its ref, so "@ref" reads as a record of that kind
    for (const step of change.steps) {
        if (step?.ref) refs[step.ref] = step.o;
        for (const x of Array.isArray(step?.records) ? step.records : []) if (x?.ref) refs[x.ref] = step.o;
    }
    const bad = [];
    for (const step of change.steps) {
        const sets = [step?.fields, ...(Array.isArray(step?.records) ? step.records.map((x) => x?.fields) : [])].filter((f) => f && typeof f === 'object');
        for (const fields of sets) {
            for (const [field, value] of Object.entries(fields)) {
                const spec = FIELDS[step.o]?.[field];
                if (field === 'Id' || !(step.o in FIELDS) || (field === 'Center__c' && step.op === 'update')) continue; // an update never moves a record (D126)
                if (!spec) {
                    if (!(field === 'Center__c' && step.o !== 'Kvell_Center__c' && 'Center__c' in (FIELDS[step.o] ?? {}))) bad.push([field, undefined]);
                    continue;
                }
                if (field === 'Center__c') continue;
                const blank = value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
                if (blank) continue;
                if (value === BAD[spec.type] || (field === 'Name' && value === 'A'.repeat(81))) bad.push([field, value]);
                else if (spec.type === 'lookup' && spec.to === 'User') {
                    if (before.forgotten.has(value)) bad.push([field, value]);
                } else if (spec.type === 'lookup') {
                    const kind = typeof value === 'string' && value.startsWith('@') ? refs[value.slice(1)] : null;
                    const fine = kind ? kind === spec.to : before.ids[PLAIN[spec.to]]?.has(value) || before.removed.has(value);
                    if (!fine) bad.push([field, value]);
                }
            }
        }
    }
    return bad;
}

/** The ids of each list and the removed ones, as they are before a call. */
const idsNow = (door) => ({
    ids: Object.fromEntries(Object.entries(door.records).map(([list, rows]) => [list, new Set(rows.map((x) => x.Id))])),
    removed: new Set(door.state().removed.map(([id]) => id)),
    forgotten: forgottenBy(door)
});
/** The users whose names were taken out since the run began: each door was told every name it knows, and forgets those. */
function forgottenBy(door) {
    const users = door.state().access?.users;
    return new Set((Array.isArray(users) ? users : []).filter((u) => u?.Erased === true).map((u) => u.Id));
}

/**
 * A field the keeper in Rust refuses where memoryDoor saved the change (piece D): the only difference
 * allowed, and only for a value `badValues` finds. Rust's words must name that field (as people read
 * it: Child Count for Child_Count__c) and quote that value when they quote one. A good value refused is a
 * difference like any other.
 */
function fieldRefusal(rust, js, bad, made) {
    const message = rust.answer?.ok === false && rust.answer.kind === 'refused' && js.answer?.ok === true ? rust.answer.message : null;
    if (!message || !FIELD_REFUSALS.some((words) => words.test(message))) return false;
    const label = (field) => field.replace(/__c$/, '').replaceAll('_', ' ');
    const quoted = /^"([^"]*)"/.exec(message)?.[1];
    return bad.some(([field, raw]) => {
        const value = typeof raw === 'string' && raw.startsWith('@') ? (made[raw.slice(1)] ?? raw) : raw; // a record made earlier in the change
        const named = message.includes(` ${label(field)} `) || message.includes(` ${label(field)}.`);
        return quoted === undefined ? named && raw === undefined : String(value) === quoted && (named || / isn't a time\. /.test(message));
    });
}

/**
 * What memoryDoor keeps, as the keeper in Rust keeps it where CLOUD-7 lets them differ: a blank number is
 * null, a number or yes/no sent as text is that number or yes/no, and a number or yes/no in a field of text
 * is its text. Only these; anything else stays as memoryDoor keeps it. (The records a run starts from
 * hold none of these, so only what the run sent is changed.)
 */
function asRustKeeps(o, fields) {
    if (!fields || typeof fields !== 'object') return fields;
    const out = { ...fields };
    for (const [field, value] of Object.entries(out)) {
        const type = FIELDS[o]?.[field]?.type;
        if (type === 'number' && typeof value === 'string') out[field] = value.trim() === '' ? null : Number(value);
        else if (type === 'yesNo' && (value === 'true' || value === 'false')) out[field] = value === 'true';
        else if (['text', 'email', 'choice', 'choices'].includes(type) && (typeof value === 'number' || typeof value === 'boolean')) out[field] = String(value);
    }
    return out;
}
const OBJECT_OF = (list) => Object.keys(PLAIN).find((o) => PLAIN[o] === list);
const listsAsRust = (lists) => Object.fromEntries(Object.entries(lists).map(([list, rows]) => [list, Array.isArray(rows) ? rows.map((x) => asRustKeeps(OBJECT_OF(list), x)) : rows]));
const entryAsRust = (e) => ({ ...e, records: (e.records ?? []).map((x) => ({ ...x, before: asRustKeeps(x.o, x.before), after: asRustKeeps(x.o, x.after) })) });
/** Access records, or the page that shows them: a location's name in them is text too. */
const accessAsRust = (access) => {
    const named = (x) => (typeof x?.Name === 'number' || typeof x?.Name === 'boolean' ? { ...x, Name: String(x.Name) } : x);
    return Array.isArray(access?.parts) || Array.isArray(access?.record) ? { ...access, ...Object.fromEntries(['parts', 'record'].filter((l) => Array.isArray(access[l])).map((l) => [l, access[l].map(named)])) } : access;
};
/** Either keeper's access records, or its page, with each user's fields in one order. */
const usersInOrder = (access) => (Array.isArray(access?.users) ? { ...access, users: access.users.map((u) => (u && typeof u === 'object' ? Object.fromEntries(Object.entries(u).sort(([a], [b]) => (a < b ? -1 : 1))) : u)) } : access);
const stateInOrder = (state) => ('access' in state ? { ...state, access: usersInOrder(state.access) } : state);
/** memoryDoor's answer to a call, with what it keeps as the keeper in Rust keeps it. */
function answerAsRust(call, answer) {
    if (!answer || typeof answer !== 'object') return answer;
    // A load's locations carry each center's Name, kept as the center is (CLOUD-7).
    const named = (l) => ({ ...l, name: asRustKeeps('Kvell_Center__c', { Name: l?.name }).Name });
    if (answer.records && !Array.isArray(answer.records)) return { ...answer, records: listsAsRust(answer.records), ...(Array.isArray(answer.locations) ? { locations: answer.locations.map(named) } : {}) };
    if (call.call === 'filePart' && Array.isArray(answer.records) && OBJECT_OF(call.args[1])) return { ...answer, records: answer.records.map((x) => asRustKeeps(OBJECT_OF(call.args[1]), x)) };
    if (Array.isArray(answer.entries)) return { ...answer, entries: answer.entries.map(entryAsRust) };
    if (call.call === 'accessPage') return accessAsRust(answer);
    if (Array.isArray(answer.touched)) return { ...answer, touched: entryAsRust({ records: answer.touched }).records };
    return answer;
}

// ---------- the calls ----------

const USERS = { u1: 'Dana', u2: 'Jordan', u3: 'Sam', u4: 'Lee' };
const ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Pacific/Honolulu', 'Asia/Tokyo', 'UTC', '', 'Mars/Base'];
const REAL_ZONES = ZONES.slice(0, 7);

/** How long (ms) from `now` until the clock in `zone` next reads `hh:mm`. */
function until(now, zone, hhmm) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
    const at = Number(parts.hour) * 3600000 + Number(parts.minute) * 60000 + Number(parts.second) * 1000;
    const [h, m] = hhmm.split(':').map(Number);
    const wanted = h * 3600000 + m * 60000;
    return (wanted - at + DAY) % DAY || DAY;
}
const NAMES = ['Birch', 'Maple', 'Oak', 'Robins', 'Bees', 'Twos 2', 'Ana Example', 'Cara Float', 'Story Hour', 'Field trip', 'Kim Sample', 'Lee Test'];
const WORDS = [{}, {}, { location: 'site', cover: 'shift', messages: 'notes', message: 'note' }, { location: '  ' }];
// What a step may make or change, by list. Covers are made only by a cover step (HIST-19), and are
// changed only to see that refused; special programs, their days and age groups are removed with what
// hangs off them (B3: ACT-68, ACT-75, ROOMS-47), as any record is.
const PLAIN = {
    Kvell_Teacher__c: 'teachers', Kvell_Room__c: 'rooms', Kvell_Age_Group__c: 'ageGroups', Kvell_Absence__c: 'absences', Kvell_Usual_Block__c: 'usualBlocks',
    Kvell_Special_Day__c: 'specialDays', Kvell_Special_Day_Room__c: 'specialDayRooms', Kvell_Room_Age_Group__c: 'roomAgeGroups', Kvell_Override__c: 'overrides', Kvell_Request__c: 'requests',
    Kvell_Message__c: 'messages', Kvell_Daily_Count__c: 'dailyCounts', Kvell_Program__c: 'programs', Kvell_Program_Day__c: 'programDays', Kvell_Message_Template__c: 'messageTemplates',
    Kvell_Calendar_Event__c: 'calendarEvents', Kvell_Center__c: 'centers', Kvell_Cover__c: 'covers', Kvell_Day_Change__c: 'dayChanges', Kvell_Meeting__c: 'meetings'
};
const REMOVED_WITH_OTHERS = []; // none since B3
// The text fields an admin edits, by kind of record (their objects' field files), and what they are set to.
const TEXT = {
    Kvell_Absence__c: ['Reason__c'], Kvell_Override__c: ['Note__c'], Kvell_Program__c: ['Place__c'], Kvell_Request__c: ['Text__c', 'From__c'],
    Kvell_Teacher__c: ['Email__c', 'Mobile__c', 'Role__c', 'Preferred_Channel__c', 'Employee_Number__c'], Kvell_Message__c: ['Subject__c', 'Body__c'],
    Kvell_Message_Template__c: ['Subject__c', 'Body__c'], Kvell_Center__c: ['Words__c', 'Absence_Reasons__c', 'Kvell_Email__c', 'Default_Channel__c'],
    Kvell_Special_Day__c: ['Skipped_Dates__c'], Kvell_Usual_Block__c: ['Kind__c']
};
for (const o of ['Kvell_Teacher__c', 'Kvell_Room__c', 'Kvell_Program__c', 'Kvell_Special_Day__c', 'Kvell_Center__c', 'Kvell_Message_Template__c']) TEXT[o] = [...(TEXT[o] ?? []), 'Name', 'Name'];
TEXT.Kvell_Room__c = TEXT.Kvell_Room__c.concat('Name');
const TEXTS = ['Out sick', 'Field trip', '', ' ', 'Line one\nLine two', 'lead', 'Email', 'Copy', '2026-12-08', 'kim@example.com', '555-0100', 'Kim ', ' Notes', '  Bees  ', 'Twos\t2', 'Ana Example'];
// The field contract (DATA-47), and a value each kind of field doesn't hold.
const FIELDS = JSON.parse(fs.readFileSync(path.join(root, 'core/door/fields.json'), 'utf8')).objects;
const BAD = { yesNo: 'maybe', number: 2.5, choice: 'Chef', date: 'soon', time: '9am', email: 'not an email', lookup: 'zz' };

const date = (r) => `2026-12-${String(r.int(1, 28)).padStart(2, '0')}`;

/** What a run draws from: the stream, the JavaScript door, and what the run has made and answered. */
function context(r, door, got, queue, kinds) {
    const ids = (list) => (door.records[list] ?? []).map((x) => x.Id);
    const all = () => Object.values(door.records).flat().map((x) => x.Id);
    const removedIds = () => door.state().removed.map(([id]) => id);
    /** The location a record belongs to, as memoryDoor reads it (with one location, that one). */
    const placeOf = (record) => {
        if (door.records.centers.length < 2) return door.records.centers[0]?.Id;
        if (record.Center__c) return record.Center__c;
        const parent = ['teachers', 'rooms', 'specialDays'].flatMap((l) => door.records[l]).find((x) => [record.Teacher__c, record.Room__c, record.Special_Day__c].includes(x.Id));
        return parent?.Center__c ?? (door.records.centers.some((x) => x.Id === record.Id) ? record.Id : undefined);
    };
    /** An id for a lookup: mostly one at the call's location, sometimes one elsewhere, one removed, one nowhere, or another list's. */
    const idIn = (list) => {
        const here = (door.records[list] ?? []).filter((x) => placeOf(x) === c.here).map((x) => x.Id);
        if (here.length && r.chance(0.85)) return r.pick(here);
        const there = ids(list);
        if (there.length && r.chance(0.8)) return r.pick(there);
        if (r.chance(0.4) && removedIds().length) return r.pick(removedIds());
        return r.chance(0.5) && all().length ? r.pick(all()) : r.pick(['t9', 'r9', '']);
    };
    const centers = () => ids('centers');
    // Mostly the first location, where most of the table's records are; sometimes another, none, or one that isn't there.
    const location = () => {
        const there = centers();
        if (there.length && r.chance(0.9)) return there.includes('c1') && r.chance(0.7) ? 'c1' : r.pick(there);
        return r.pick([undefined, 'c9', '']);
    };
    const moved = door.state().access !== undefined;
    const by = () => (r.chance(0.97) ? r.pick(Object.keys(moved ? PEOPLE : USERS)) : undefined);
    const seen = () => {
        const now = door.now();
        const roll = r.next();
        if (roll < 0.8) return now;
        if (roll < 0.9) return new Date(Date.parse(now) - r.int(1, 10) * 1000).toISOString();
        if (roll < 0.97) return new Date(Date.parse(now) - r.pick([1, 1, 3]) * DAY).toISOString();
        return r.pick(['', 'soon', now.slice(0, 10), undefined]);
    };
    const entries = () => got.filter((a) => a?.entryId).map((a) => a.entryId);
    const c = { r, door, moved, ask: [], got, ids, idIn, centers, location, by, seen, entries, queue, kinds };
    c.here = location(); // the location the call is at, which the records it names mostly belong to
    return c;
}

/**
 * An ID number to type (DATA-64, DATA-65): one a teacher holds, in another letter case or with spaces about it, a
 * plain number, a number that reads as another ("007"), text, or nothing at all.
 */
function idNumber(c) {
    const held = c.door.records.teachers.map((t) => t.Employee_Number__c).filter(Boolean);
    const one = held.length ? c.r.pick(held) : '1';
    return c.r.pick([one, ` ${one} `, String(one).toUpperCase(), String(one).toLowerCase(), '1', '2', '007', '7', 'A-7', 'a-7', '', '   ', null, 12]);
}

/** Fields for a record of `o`: a name, some lookups, sometimes odd ones (an Id, a location, who can open). */
function fieldsFor(c, o) {
    const { r } = c;
    const contract = FIELDS[o] ?? {};
    const f = {};
    if ('Name' in contract && r.chance(0.8)) f.Name = r.pick(NAMES);
    for (const [field, spec] of Object.entries(contract)) {
        if (field !== 'Name' && field !== 'Center__c' && r.chance(0.25)) f[field] = field === 'Employee_Number__c' ? idNumber(c) : valueFor(c, spec);
    }
    const mailed = c.door.records.teachers.filter((t) => t.Email__c?.trim()).map((t) => t.Id);
    if (o === 'Kvell_Message__c') Object.assign(f, { Teacher__c: mailed.length && r.chance(0.5) ? r.pick(mailed) : c.idIn('teachers'), Status__c: r.pick(['Draft', 'Draft', 'Failed', 'Sent', 'Discarded']), Channel__c: r.pick(['Salesforce Email', 'Copy']), Date__c: date(r) });
    if (o === 'Kvell_Teacher__c' && r.chance(0.6)) f.Email__c = r.chance(0.04) ? BAD.email : r.pick(['ana@example.com', ' ', '']);
    if (o === 'Kvell_Center__c' && r.chance(0.8)) f.Time_Zone__c = r.pick(ZONES);
    if (r.chance(0.05)) f.Id = 'x1';
    if (r.chance(0.05)) f.Center__c = c.idIn('centers');
    if (o === 'Kvell_Center__c' && r.chance(0.05)) f.OwnerId = 'u2';
    // Now and then a value its field doesn't hold, which the keeper in Rust refuses (DATA-47) and
    // memoryDoor saves: the one difference allowed, and the end of that run.
    if (r.chance(0.01)) {
        const [field, value] = r.pick([['Shoe_Size__c', '9'], ['Name', 'A'.repeat(81)], ...Object.entries(contract).map(([x, spec]) => [x, BAD[spec.type]]).filter(([, v]) => v !== undefined)]);
        f[field] = value;
    }
    return f;
}

/**
 * A value a field of this kind holds (DATA-47, core/door/fields.json), now and then in a form the keepers
 * keep differently (CLOUD-7: a blank number, a number or yes/no as text, a number in a text field).
 */
function valueFor(c, spec) {
    const { r } = c;
    switch (spec.type) {
        case 'text':
            if (r.chance(0.05)) return r.pick([12, 7.5, true, false]);
            if (r.chance(0.05)) return 'B'.repeat(spec.length); // as long as the field holds
            return r.pick(TEXTS.filter((x) => x.length <= spec.length));
        case 'email':
            return r.pick(['kim@example.com', '', 'lee.test@example.org']);
        case 'choice':
            return r.pick(spec.values);
        case 'choices':
            return spec.values.filter(() => r.chance(0.4)).join(';') || spec.values[0];
        case 'number': {
            const n = r.int(0, Math.min(12, 10 ** spec.digits - 1));
            // A number written with an exponent, that fits the field (10 doesn't fit one digit, R45's Cycle Weeks).
            return r.pick([n, n, n, n, '', String(n), spec.digits > 1 ? '1e1' : '1e0']);
        }
        case 'date':
            return date(r);
        case 'time':
            return r.pick(['07:30', '09:00', '12:15', '15:45', '18:00', '09:30:00.000Z']);
        case 'moment':
            return c.door.now();
        case 'yesNo':
            return r.pick([true, false, true, false, 'true', 'false']);
        case 'lookup': {
            if (spec.to === 'User') return r.pick(Object.keys(USERS));
            const list = PLAIN[spec.to];
            const here = (c.door.records[list] ?? []).map((x) => x.Id);
            if (here.length && r.chance(0.97)) return r.pick(here);
            return c.idIn(list); // sometimes one removed, another kind's, or none
        }
        default:
            return null;
    }
}

const plainObject = (c, { making = false } = {}) => {
    const choices = Object.keys(PLAIN).filter((o) => o !== 'Kvell_Center__c' && (making || !REMOVED_WITH_OTHERS.includes(o)));
    return c.r.chance(0.03) ? 'Kvell_Nothing__c' : c.r.pick(choices);
};

/** One step of a change, of a kind B1 and B2 built. */
function step(c, refs) {
    const { r } = c;
    const kind = r.pick(['create', 'create', 'update', 'update', 'delete', 'links']);
    if (kind === 'create') {
        const o = plainObject(c, { making: true });
        const ref = `n${Object.keys(refs).length}`;
        refs[ref] = o;
        const fields = fieldsFor(c, o);
        // A link to a teacher made earlier in the change, where the record links to a teacher.
        const earlier = Object.keys(refs).filter((x) => x !== ref && refs[x] === 'Kvell_Teacher__c');
        if (earlier.length && FIELDS[o]?.Teacher__c && r.chance(0.5)) fields.Teacher__c = `@${r.pick(earlier)}`;
        if (r.chance(0.03)) fields.Room__c = '@nothing';
        return { op: 'create', o, ref, ...(r.chance(0.5) ? { name: r.pick(NAMES) } : {}), fields, ...(r.chance(0.1) ? { from: 'row 2' } : {}) };
    }
    if (kind === 'update') {
        const o = r.chance(0.08) ? r.pick(['Kvell_Center__c', 'Kvell_Cover__c']) : plainObject(c);
        const list = PLAIN[o];
        const fields = fieldsFor(c, o);
        if (o === 'Kvell_Center__c' && r.chance(0.3)) fields.Only_People_Chosen__c = false;
        return { op: 'update', o, id: list ? c.idIn(list) : 't9', ...(r.chance(0.6) ? { name: r.pick(NAMES) } : {}), fields };
    }
    if (kind === 'delete') {
        const o = r.chance(0.05) ? 'Kvell_Center__c' : plainObject(c);
        return { op: 'delete', o, id: PLAIN[o] ? c.idIn(PLAIN[o]) : 't9', ...(r.chance(0.6) ? { name: r.pick(NAMES) } : {}) };
    }
    const rooms = r.chance(0.5);
    const kind2 = r.chance(0.03) ? 'nonsense' : rooms ? 'specialDayRooms' : 'roomAgeGroups';
    const wanted = Array.from({ length: r.int(0, 3) }, () => (r.chance(0.9) ? c.idIn(rooms ? 'rooms' : 'ageGroups') : r.pick([5, null, 'g1'])));
    return { op: 'links', kind: kind2, parent: c.idIn(rooms ? 'specialDays' : 'rooms'), ...(r.chance(0.5) ? { name: r.pick(NAMES) } : {}), wanted };
}

const change = (c, fields) => ({
    seen: c.seen(),
    location: c.here,
    label: c.r.pick(['Changed something', 'Added Ana', '', undefined]),
    area: c.r.pick(['Setup', 'Rooms', undefined]),
    action: c.r.pick(['Added', 'Changed', undefined]),
    ...(c.r.chance(0.2) ? { words: c.r.pick(WORDS) } : {}),
    ...fields
});

/** The clock of the call's location (UTC when it has none the host knows). */
function zoneOf(c) {
    const zone = c.door.records.centers.find((x) => x.Id === c.here)?.Time_Zone__c ?? c.door.records.centers[0]?.Time_Zone__c;
    return REAL_ZONES.includes(zone) ? zone : 'UTC';
}

/**
 * A change read before someone else's, late in the center's day (HIST-3's "changed … at" and "on … at"):
 * the clock moves to the center's evening (or early morning), one admin saves a record, an hour or a few
 * pass (often past UTC's midnight, or the center's), and another admin, who read it before, changes it.
 */
function late(c) {
    const { r } = c;
    const [first, second] = [r.pick(Object.keys(USERS)), r.pick(Object.keys(USERS))];
    const [o, list] = r.pick([['Kvell_Room__c', 'rooms'], ['Kvell_Teacher__c', 'teachers'], ['Kvell_Absence__c', 'absences']]);
    const id = c.idIn(list);
    const here = c.here;
    let read = null;
    const save = (by, fields, seen) => (d) => ({ call: 'apply', by, args: [{ seen: seen(d), location: here, steps: [{ op: 'update', o, id, name: d.r.pick(NAMES), fields }] }] });
    c.queue.push(
        (d) => {
            read = d.door.now();
            return save(first, o === 'Kvell_Teacher__c' ? { Name: 'Kim Sample' } : o === 'Kvell_Room__c' ? { Child_Count__c: d.r.int(1, 12) } : { Reason__c: 'Out sick' }, () => read)(d);
        },
        (d) => ({ call: 'wait', args: [d.r.pick([1, 2, 4, 6, 13]) * 3600000 + d.r.int(0, 59) * 60000] }),
        (d) => save(second, o === 'Kvell_Room__c' ? { Child_Count__c: 3 } : { Name: 'Lee Test' }, () => read)(d)
    );
    return { call: 'wait', args: [until(Date.parse(c.door.now()), zoneOf(c), r.pick(['17:45', '18:30', '20:00', '23:15', '06:30']))] };
}

/**
 * Erasing a person's details (HIST-25 to HIST-34, D282): a teacher is made inactive and given an email address and a
 * mobile, a note names them (and longer names holding theirs), another teacher shares their mobile or address or a
 * request linked to nobody comes from it, a room, program or age group is named after them (and sometimes renamed
 * again), a request from someone else names them and their mobile written another way, a request linked to nobody may
 * be removed, then they are erased by whoever it is (an overseer, or not), and the erased person is
 * changed, undone and written to after it, each of which both doors must refuse alike.
 */
function erasing(c) {
    const { r } = c;
    const here = c.here;
    // Mostly someone who may erase here (an overseer who can open the location), sometimes anyone.
    const may = Object.keys(USERS).filter((u) => {
        try {
            return c.door.load(null, null, here, null, { by: u }).canErase === true;
        } catch {
            return false;
        }
    });
    const by = may.length && r.chance(0.85) ? r.pick(may) : c.by();
    const twin = r.chance(0.5) ? 'Erin Twin' : 'Kim Sample';
    // A teacher made for it has nothing planned; Kim Sample may be a teacher of the table, with plans or another of the same name.
    const mine = (d) => d.door.records.teachers.filter((t) => t.Name === twin).at(-1);
    const nameOf = (d) => mine(d)?.Name ?? twin;
    const send = (d, steps, seen) => ({ call: 'apply', by, args: [{ seen: seen ?? d.door.now(), location: here, label: 'Changed a teacher', area: 'Teachers', action: 'Changed', steps }] });
    // HIST-30, HIST-34: a room, program or age group here, named after them now or before.
    let place = { o: 'Kvell_Room__c', id: 'r9' };
    const placeHere = (d) => {
        const [list, o] = r.pick([['rooms', 'Kvell_Room__c'], ['programs', 'Kvell_Program__c'], ['ageGroups', 'Kvell_Age_Group__c']]);
        const p = d.door.records[list].find((x) => (x.Center__c ?? here) === here);
        return p ? { o, id: p.Id } : place;
    };
    const request = (d, from, text) => send(d, [{ op: 'create', o: 'Kvell_Request__c', ref: 'q', name: 'A request', fields: { Status__c: 'Set aside', Start_Date__c: '2020-03-01', End_Date__c: '2020-03-01', From__c: from, Text__c: text } }]);
    c.queue.push(
        (d) => send(d, [{ op: 'update', o: 'Kvell_Teacher__c', id: mine(d)?.Id ?? 't9', fields: { Email__c: 'kim.erase@example.com', Mobile__c: '555-0100', Active__c: false } }]),
        (d) => send(d, [{ op: 'update', o: 'Kvell_Override__c', id: 'o1', fields: { Note__c: `Call ${nameOf(d)} on 555-0100 or kim.erase@example.com; ${nameOf(d)} Jones, Mary-${nameOf(d)}, ${nameOf(d).toUpperCase()}'s, kim.erase@example.com.au` } }]),
        // HIST-26, HIST-32: another teacher here with the same mobile or address (left where written), or a request linked to nobody from theirs.
        (d) => (r.chance(0.4)
            ? send(d, [{ op: 'update', o: 'Kvell_Teacher__c', id: d.door.records.teachers.find((t) => t.Id !== mine(d)?.Id && (t.Center__c ?? here) === here)?.Id ?? 't2', fields: r.chance(0.5) ? { Mobile__c: '555-0100' } : { Email__c: 'kim.erase@example.com' } }])
            : request(d, `${nameOf(d)} <KIM.ERASE@example.com>`, `From ${nameOf(d)}`)),
        (d) => {
            place = placeHere(d);
            return send(d, [{ op: 'update', o: place.o, id: place.id, fields: { Name: `${nameOf(d)} Room` } }]);
        },
        (d) => (r.chance(0.5)
            ? send(d, [{ op: 'update', o: place.o, id: place.id, fields: { Name: `Sunny ${r.int(1, 99)}` } }])
            : request(d, 'Pat <pat@example.com>', `About ${nameOf(d)}: call 555 0100 or 1-555-0100`)),
        (d) => {
            const q = d.door.records.requests.filter((x) => !x.Teacher__c).at(-1);
            return q && r.chance(0.5) ? send(d, [{ op: 'delete', o: 'Kvell_Request__c', id: q.Id }]) : { call: 'wait', args: [60000] };
        },
        (d) => ({ call: 'apply', by, args: [{ erase: mine(d)?.Id ?? 't9', name: r.chance(0.9) ? nameOf(d) : r.pick(NAMES), seen: r.chance(0.9) ? d.door.now() : d.seen(), ...(r.chance(0.3) ? { elsewhere: r.chance(0.95) || 'yes' } : { location: here }) }] }),
        (d) => send(d, [{ op: 'update', o: 'Kvell_Teacher__c', id: mine(d)?.Id ?? 't9', fields: { Name: 'Lee Test' } }]),
        (d) => ({ call: 'apply', by, args: [{ undo: d.entries().at(r.int(0, Math.max(0, d.entries().length - 1))) ?? 'e999', location: here }] }),
        null
    );
    return send(c, [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: twin, Role__c: 'Lead', Active__c: true } }], c.door.now());
}

/**
 * A whole file opening, in order (FILE-5, FILE-10): one admin makes a location as group `file:…`, then
 * fills it two or three times with records that point only inside it (what the earlier fills made), and
 * reads what is there so far; now and then another call comes between, as another admin may.
 */
function opening(c) {
    const { r } = c;
    const by = r.pick(Object.keys(USERS));
    const group = `file:${r.int(1, 1e6)}`;
    const first = c.got.length; // where the location's answer will be
    const place = (d) => d.got[first]?.ids?.center ?? 'c9';
    const made = (d, kind) => Object.values(d.got.find((a, i) => i >= first && d.kinds[i] === kind && a?.ok)?.ids ?? {});
    const fill = (kind, o, record) => (d) => {
        const records = Array.from({ length: d.r.int(1, 3) }, (_, i) => ({ ref: `${kind}${i}`, ...(d.r.chance(0.7) ? { name: d.r.pick(NAMES) } : {}), fields: record(d, i) }));
        return { call: 'apply', by, args: [{ seen: d.door.now(), location: place(d), group, label: 'Opened a Kvell file', ...(d.r.chance(0.5) ? { from: 'center.kvell' } : {}), steps: [{ op: 'fill', o, records, ...(d.r.chance(0.3) ? { from: 'center.kvell' } : {}) }] }], kind };
    };
    const rooms = fill('room', 'Kvell_Room__c', (d, i) => ({ Name: `Room ${i + 1}`, Child_Count__c: d.r.int(4, 12), Active__c: true }));
    const teachers = fill('teacher', 'Kvell_Teacher__c', (d) => ({ Name: d.r.pick(NAMES), Role__c: d.r.pick(['Lead', 'Assistant']), Active__c: true, ...(d.r.chance(0.5) ? { Email__c: 'kim@example.com' } : {}), ...(d.r.chance(0.5) ? { Employee_Number__c: idNumber(d) } : {}) }));
    const pick = (d, kind) => {
        const there = made(d, kind);
        return there.length ? d.r.pick(there) : null;
    };
    const blocks = fill('block', 'Kvell_Usual_Block__c', (d) => ({ Teacher__c: pick(d, 'teacher'), Room__c: pick(d, 'room'), Weekday__c: 'Monday', Start_Time__c: '08:00', End_Time__c: '12:00', Kind__c: 'Room' }));
    const absences = fill('absence', 'Kvell_Absence__c', (d) => ({ Teacher__c: pick(d, 'teacher'), Date__c: date(d.r) }));
    const between = () => (r.chance(0.15) ? [null] : []);
    c.queue.push(...between(), rooms, ...between(), teachers, ...between(), ...(r.chance(0.7) ? [r.pick([blocks, absences])] : []));
    c.queue.push(...r.pick([[], [() => ({ call: 'fileSoFar', by, args: [group] })], [(d) => ({ call: 'filePart', by, args: [place(d), d.r.pick(['rooms', 'teachers', 'changes', 'idLast'])] })], [(d) => ({ call: 'fileLook', args: [place(d), null] })]]));
    if (r.chance(0.3)) c.queue.push((d) => ({ call: 'apply', by: d.r.pick(Object.keys(USERS)), args: [{ seen: d.door.now(), location: place(d), steps: [{ op: 'removeLocation', id: place(d), name: 'Maple' }] }] }));
    const create = { Name: r.pick(NAMES), Time_Zone__c: r.pick(ZONES.slice(0, 5)) };
    const from = c.centers().includes('c1') ? 'c1' : c.centers()[0]; // a new location is made from one there is
    return { call: 'apply', by, args: [{ seen: c.door.now(), location: from, group, label: 'Opened a Kvell file', steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'center', fields: create, ...(r.chance(0.5) ? { idLast: r.pick([0, 5, 20, 999999999999999, 1000000000000000, -1, 2.5, '9', null]) } : {}) }] }], kind: 'center' };
}

const TIMES = ['07:00', '09:00', '09:30', '10:00', '12:00', '13:00', '15:00', '18:00'];
const ODD_TIMES = ['9:30', '24:00', '09:60', '09:30:00.000Z', '09:30:01', 930, ''];

/** One cover step (ACT-7): a teacher in a room or a special program for a time, sometimes odd. */
function coverStep(c, more = {}) {
    const { r } = c;
    const [a, b] = [r.pick(TIMES), r.pick(TIMES)];
    const program = r.chance(0.25);
    return {
        op: 'cover',
        teacherId: r.chance(0.97) ? c.idIn('teachers') : undefined,
        ...(program ? { programId: c.idIn('programs') } : { roomId: c.idIn('rooms') }),
        ...(r.chance(0.03) ? { roomId: c.idIn('rooms'), programId: c.idIn('programs') } : {}),
        date: r.chance(0.97) ? date(r) : r.pick(['', '2026-13-45', '2026-0.5-07']),
        start: r.chance(0.95) ? (a < b ? a : b) : r.pick(ODD_TIMES),
        end: r.chance(0.95) ? (a < b ? b : '18:00') : r.pick(ODD_TIMES),
        ...(r.chance(0.3) ? { ref: `c${r.int(0, 3)}` } : {}),
        ...(r.chance(0.3) ? { name: r.pick(NAMES) } : {}),
        ...more
    };
}

/**
 * Someone in an absent teacher's place for a day (ACT-76 to ACT-82): the absence recorded (mostly the
 * whole day), one or two covers standing in for them, then often another put in over it, some taken off,
 * all taken off (Take out), and that undone; now and then the absence changes between.
 */
function standIn(c) {
    const { r } = c;
    const by = r.pick(Object.keys(USERS));
    const absent = c.idIn('teachers');
    const day = date(r);
    const whole = r.chance(0.85);
    const theirs = (d) => d.door.records.covers.filter((x) => x.Stands_In_For__c === absent && x.Date__c === day).map((x) => x.Id);
    const inPlace = (d, who, start, end) => ({ call: 'apply', by, args: [change(d, { seen: d.door.now(), steps: [coverStep(d, { teacherId: who, date: day, start, end, standsInFor: d.r.chance(0.95) ? absent : d.idIn('teachers'), standInBlocks: d.r.chance(0.8) ? [] : [d.idIn('usualBlocks')] })] })] });
    let takeOut = -1;
    c.queue.push(
        (d) => {
            const who = d.idIn('teachers');
            return { call: 'apply', by, args: [change(d, { seen: d.door.now(), steps: [coverStep(d, { teacherId: who, date: day, start: '07:00', end: '12:00', standsInFor: absent, standInBlocks: [] }), coverStep(d, { teacherId: who, date: day, start: '12:00', end: '18:00', standsInFor: absent, standInBlocks: [] })] })] };
        },
        ...(r.chance(0.5) ? [(d) => inPlace(d, d.idIn('teachers'), '09:00', '10:00')] : []),
        ...(r.chance(0.2) ? [(d) => ({ call: 'apply', by: d.r.pick(Object.keys(USERS)), args: [change(d, { seen: d.door.now(), steps: [{ op: 'update', o: 'Kvell_Absence__c', id: d.door.records.absences.find((a) => a.Teacher__c === absent && a.Date__c === day)?.Id ?? 'a9', fields: { Start_Time__c: '08:00:00.000Z', End_Time__c: '09:00:00.000Z' } }] })] })] : []),
        ...(r.chance(0.4) ? [(d) => ({ call: 'apply', by, args: [change(d, { seen: d.door.now(), steps: theirs(d).slice(0, 1).map((id) => ({ op: 'delete', o: 'Kvell_Cover__c', id })) })] })] : []),
        (d) => {
            takeOut = d.got.length;
            return { call: 'apply', by, args: [change(d, { seen: d.door.now(), label: 'Took them out', area: 'Coverage', steps: theirs(d).map((id) => ({ op: 'delete', o: 'Kvell_Cover__c', id })) })] };
        },
        ...(r.chance(0.4) ? [(d) => inPlace(d, d.idIn('teachers'), '09:00', '10:00')] : []),
        (d) => ({ call: 'apply', by: d.r.chance(0.9) ? by : d.r.pick(Object.keys(USERS)), args: [{ undo: d.got[takeOut]?.entryId ?? 'e999', location: d.here }] })
    );
    return { call: 'apply', by, args: [change(c, { seen: c.door.now(), steps: [{ op: 'create', o: 'Kvell_Absence__c', fields: { Teacher__c: absent, Date__c: day, ...(whole ? {} : { Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z' }) } }] })] };
}

/**
 * A special program's placed days changing under its covers (ACT-75): covers on a placed day's dates, then
 * the day stops repeating, skips a date, moves, or is removed; sometimes undone, sometimes a step names a
 * cover it took with it.
 */
function placedDays(c) {
    const { r } = c;
    const by = r.pick(Object.keys(USERS));
    const days = c.door.records.programDays;
    const pd = days.length && r.chance(0.9) ? r.pick(days) : { Id: 'pd9', Program__c: 'p9', Date__c: '2026-12-12' };
    // Its dates, a week apart from its first (one the random edits made odd counts from Dec 12).
    const first = Date.parse(`${pd.Date__c}T00:00:00Z`);
    const on = (n) => new Date((Number.isNaN(first) ? Date.UTC(2026, 11, 12) : first) + n * 7 * DAY).toISOString().slice(0, 10);
    const covers = Array.from({ length: r.int(1, 3) }, (_, i) => coverStep(c, { programId: pd.Program__c, roomId: undefined, date: on(i), start: '09:00', end: '10:00', ref: `p${i}` }));
    let changed = -1;
    const how = r.pick([
        { op: 'update', fields: { Repeat_Until__c: null } },
        { op: 'update', fields: { Repeat_Until__c: on(1) } },
        { op: 'update', fields: { Skipped_Dates__c: on(1) } },
        { op: 'update', fields: { Date__c: on(1), Repeat_Until__c: on(3) } },
        { op: 'update', fields: { Program__c: c.idIn('programs') } },
        { op: 'delete' }
    ]);
    c.queue.push(
        (d) => {
            changed = d.got.length;
            const steps = [{ o: 'Kvell_Program_Day__c', id: pd.Id, name: d.r.pick(NAMES), ...how }];
            // A later step naming a cover taken with it is done already (ACT-75).
            const taken = d.door.records.covers.filter((x) => x.Program__c === pd.Program__c).map((x) => x.Id);
            if (taken.length && d.r.chance(0.3)) steps.push({ op: 'delete', o: 'Kvell_Cover__c', id: d.r.pick(taken) });
            return { call: 'apply', by, args: [change(d, { seen: d.door.now(), area: 'Setup', steps })] };
        },
        ...(r.chance(0.5) ? [(d) => ({ call: 'apply', by, args: [{ undo: d.got[changed]?.entryId ?? 'e999', location: d.here }] })] : []),
        ...(r.chance(0.3) ? [(d) => ({ call: 'apply', by: d.r.pick(Object.keys(USERS)), args: [change(d, { seen: d.r.chance(0.5) ? d.door.now() : new Date(Date.parse(d.door.now()) - 5000).toISOString(), steps: [coverStep(d, { programId: pd.Program__c, roomId: undefined, date: on(0) })] })] })] : [])
    );
    return { call: 'apply', by, args: [change(c, { seen: c.door.now(), steps: covers.slice(0, 1).concat(r.chance(0.5) ? covers.slice(1) : []) })] };
}

/**
 * The makers of calls, each with how often it is chosen (B3's: covers, stand-ins, Take out and its Undo,
 * placed days changing, and the removals that take others with them, through `step`).
 */
const MAKERS = [
    [3, opening],
    [12, (c) => ({ call: 'apply', by: c.by(), args: [change(c, { steps: [step(c, {})] })] })],
    [5, (c) => {
        const refs = {};
        return { call: 'apply', by: c.by(), args: [change(c, { steps: Array.from({ length: c.r.int(2, 4) }, () => step(c, refs)) })] };
    }],
    [2, (c) => ({ call: 'apply', by: c.by(), args: [JSON.stringify(change(c, { steps: [step(c, {})] }))] })],
    [1, (c) => ({ call: 'apply', by: c.by(), args: [c.r.pick(['{not json', 'null', '[]', '5'])] })],
    [5, (c) => {
        const entries = c.entries();
        const undo = entries.length && c.r.chance(0.9) ? c.r.pick(entries) : 'e999';
        return { call: 'apply', by: c.by(), args: [{ undo, location: c.location() }] };
    }],
    [3, (c) => {
        const from = c.r.chance(0.8) ? c.location() : undefined;
        const group = c.r.chance(0.3) ? `file:${c.r.int(1, 2)}` : undefined;
        return { call: 'apply', by: c.by(), args: [change(c, { location: from, ...(group ? { group } : {}), steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'center', fields: fieldsFor(c, 'Kvell_Center__c') }] })] };
    }],
    [4, (c) => {
        const group = `file:${c.r.int(1, 2)}`;
        const o = c.r.pick(['Kvell_Teacher__c', 'Kvell_Room__c', 'Kvell_Age_Group__c', 'Kvell_Absence__c', 'Kvell_Center__c']);
        const records = Array.from({ length: c.r.int(0, 3) }, (_, i) => ({ ref: `f${i}`, ...(c.r.chance(0.5) ? { name: c.r.pick(NAMES) } : {}), fields: fieldsFor(c, o) }));
        const steps = [{ op: 'fill', o, records, ...(c.r.chance(0.2) ? { from: 'file.kvell' } : {}) }];
        if (c.r.chance(0.1)) steps.push(step(c, {}));
        return { call: 'apply', by: c.by(), args: [change(c, { group, steps })] };
    }],
    [4, (c) => {
        const id = c.r.chance(0.9) ? c.location() : 'c9';
        // Sometimes several in one change, so a removal can come before a step refused (u9 is no admin)
        // and be put back in its place.
        const several = c.r.chance(0.3);
        const steps = Array.from({ length: several ? c.r.int(2, 3) : 1 }, () => c.r.pick([{ everyone: c.r.chance(0.5) }, { add: c.r.pick([...Object.keys(USERS), 'u9']) }, { remove: c.r.pick(Object.keys(USERS)) }]));
        if (several && c.r.chance(0.5)) steps.splice(0, 1, { remove: c.r.pick(Object.keys(USERS)) }, { add: 'u9' });
        return { call: 'apply', by: c.by(), args: [change(c, { location: id, steps: steps.map((how) => ({ op: 'whoOpens', id, ...(c.r.chance(0.5) ? { name: 'Maple' } : {}), ...how })) })] };
    }],
    [2, (c) => {
        const id = c.location();
        const steps = [{ op: 'removeLocation', id, name: c.r.pick(NAMES) }];
        if (c.r.chance(0.1)) steps.push(step(c, {}));
        return { call: 'apply', by: c.by(), args: [change(c, { location: c.r.chance(0.9) ? id : c.location(), steps })] };
    }],
    [4, (c) => ({ call: 'load', by: c.by(), args: [
        ...(c.r.chance(0.7) ? [date(c.r), `2026-12-${c.r.int(20, 31)}`] : [null, null]),
        c.location(),
        c.r.chance(0.2) ? c.r.pick(['2026-12-01', '2027-01-04']) : null
    ] })],
    [4, (c) => {
        // The text a center edits on its records (salesforce/force-app/main/default/objects): one or two
        // fields of one record, mostly at the call's location, to plain, blank or several-line text.
        const o = c.r.pick(Object.keys(TEXT));
        const fields = {};
        for (let i = c.r.int(1, 2); i > 0; i--) {
            const field = c.r.pick(TEXT[o]);
            fields[field] = field === 'Employee_Number__c' ? idNumber(c) : valueFor(c, FIELDS[o][field]);
        }
        return { call: 'apply', by: c.by(), args: [change(c, { steps: [{ op: 'update', o, id: c.idIn(PLAIN[o]), ...(c.r.chance(0.6) ? { name: c.r.pick(NAMES) } : {}), fields }] })] };
    }],
    [2, (c) => {
        // Messages to send: a teacher given an email address, and drafts for teachers here.
        const teacher = c.idIn('teachers');
        const steps = [{ op: 'update', o: 'Kvell_Teacher__c', id: teacher, fields: { Email__c: c.r.pick(['kim@example.com', ' ']) } }];
        for (let i = c.r.int(1, 3); i > 0; i--) {
            steps.push({ op: 'create', o: 'Kvell_Message__c', ref: `m${i}`, fields: { Teacher__c: c.r.chance(0.6) ? teacher : c.idIn('teachers'), Date__c: date(c.r), Status__c: c.r.pick(['Draft', 'Draft', 'Failed', 'Sent']), Channel__c: c.r.pick(['Salesforce Email', 'Salesforce Email', 'Copy']) } });
        }
        return { call: 'apply', by: c.by(), args: [change(c, { steps })] };
    }],
    [3, (c) => {
        const messages = c.ids('messages');
        const ids = Array.from({ length: c.r.int(0, 3) }, () => (messages.length && c.r.chance(0.9) ? c.r.pick(messages) : 'm9'));
        return { call: 'send', by: c.by(), args: [ids, c.r.pick(['Sent 2 messages', '']), c.r.chance(0.5) ? 'cloud' : null] };
    }],
    [2, (c) => ({ call: 'whoCanOpen', by: c.by(), args: [c.location()] })],
    [2, (c) => ({ call: 'filePart', by: c.by(), args: [c.location(), c.r.pick(['rooms', 'teachers', 'changes', 'covers', 'requests'])] })],
    [1, (c) => ({ call: 'fileLook', ...(c.moved ? { by: c.by() } : {}), args: [c.location(), c.r.chance(0.8) ? new Date(Date.parse(c.door.now()) - c.r.int(0, 20) * 1000).toISOString() : null] })],
    [1, (c) => ({ call: 'fileSoFar', by: c.by(), args: [`file:${c.r.int(1, 2)}`] })],
    [2, (c) => ({ call: 'wait', args: [c.r.pick([1000, 60000, 3 * 3600000, 6 * 3600000, 10 * 3600000, DAY, 2 * DAY])] })],
    [2, (c) => ({ call: 'wait', args: [until(Date.parse(c.door.now()), zoneOf(c), c.r.pick(['18:30', '21:00', '23:30', '08:30']))] })],
    [3, late],
    [6, (c) => ({ call: 'apply', by: c.by(), args: [change(c, { steps: Array.from({ length: c.r.int(1, 2) }, () => coverStep(c)) })] })],
    [2, (c) => ({ call: 'apply', by: c.by(), args: [change(c, { steps: [coverStep(c, { standsInFor: c.idIn('teachers'), ...(c.r.chance(0.5) ? { standInBlocks: [] } : {}) })] })] })],
    [3, standIn],
    [3, placedDays],
    [3, erasing]
];
const TOTAL = MAKERS.reduce((n, [w]) => n + w, 0);

function makeCall(c) {
    // A maker that plays several calls in order (opening a file) leaves the rest here; null is any call.
    while (c.queue.length) {
        const next = c.queue.shift();
        if (next) return next(c);
    }
    if (c.r.chance(0.03)) return moveCall(c);
    if (c.moved && c.r.chance(0.5)) return accessCall(c);
    let roll = c.r.next() * TOTAL;
    for (const [weight, make] of MAKERS) {
        roll -= weight;
        if (roll < 0) return make(c);
    }
    return MAKERS.at(-1)[1](c);
}

// ---------- a center moved over (docs/engineering/access-door.md) ----------

// The admins, and three the sign-in lets through since: the last is never in the access records at the start.
const PEOPLE = { ...USERS, u5: 'Kai Example', u6: 'Riley', u7: 'Robin' };
const dayFrom = (now, days) => new Date(Date.parse(now) + days * DAY).toISOString().slice(0, 10);
/** A time for a holder or a let-in, mostly one that is on. */
const span = (r, now) => ({ From: dayFrom(now, r.pick([-9, -2, -1, 0, 1, 4])), ...(r.chance(0.8) ? { To: r.pick([null, dayFrom(now, r.pick([-1, 0, 0, 0, 1, 2, 5]))]) } : {}) });

/** Access records made up for a run's records, now and then with something in them that can't be read. */
function accessFor(r, records) {
    const now = '2026-12-07T14:00:00.000Z'; // when a run starts
    const places = records.centers.map((x) => x.Id);
    const part = () => r.pick(['top', 'mid', ...places, ...places, ...places]);
    const people = Object.keys(PEOPLE);
    const parts = [{ Id: 'top', Under: null, Name: 'Whole center' }, { Id: 'mid', Under: 'top', ...(r.chance(0.5) ? { Name: 'Kids' } : {}) }];
    for (const Id of places) if (r.chance(0.95)) parts.push({ Id, Under: r.pick([null, null, 'top', 'mid', r.chance(0.2) ? 'gone' : 'mid', r.chance(0.3) ? r.pick(places) : null]) });
    const access = {
        parts,
        users: people.slice(0, 6).filter(() => r.chance(0.85)).map((Id) => ({ Id, Person: r.chance(0.85) ? `p${Id}` : r.pick(['pu1', 'pu1', 'new-2']), ...(r.chance(0.85) ? { Super: r.chance(0.45) } : {}), ...(r.chance(0.85) ? { Removed: r.chance(0.15) } : {}) })),
        positions: ['h1', 'h2', 'h3'].map((Id) => ({ Id, Part: part(), Title: `Head ${Id}`, Holders: people.filter(() => r.chance(0.25)).map((User) => ({ User, ...span(r, now) })) })),
        letIns: people.filter(() => r.chance(0.5)).map((User, i) => ({ Id: `l${i}`, User, Part: part(), ...span(r, now) })),
        requests: [], record: [],
        zone: r.pick(REAL_ZONES)
    };
    if (r.chance(0.4)) access.requests.push({ Id: 'q1', Want: r.pick(['hold', 'letIn', 'super', 'place']), Position: 'h1', Part: part(), Under: part(), User: r.pick(people), ...(r.chance(0.3) ? { SameAs: r.pick(people) } : {}), From: '2026-12-07', AskedBy: r.pick(people), AskedAt: now });
    if (r.chance(0.4)) access.record.push({ At: '2026-12-01T10:00:00.000Z', By: 'u1', What: 'removed', User: r.pick(people) }, { At: '2026-12-02T10:00:00.000Z', By: 'u1', What: 'approved', Want: 'super', User: 'u2', Alone: true });
    if (r.chance(0.85)) return access;
    const list = r.pick(['parts', 'users', 'positions', 'letIns', 'requests', 'record']);
    return r.pick([
        null, 'odd', 7, [], {},
        { ...access, zone: r.pick([null, '', 'Mars/Base', 5]) },
        { ...access, [list]: r.pick([null, 'odd', 4, {}]) },
        { ...access, [list]: [...access[list], null, 5, 'odd', {}, ...access[list].slice(0, 1)] },
        { ...access, users: access.users.map((u) => ({ ...u, [r.pick(['Person', 'Super', 'Removed'])]: r.pick([null, '', 1, 'true']) })) },
        { ...access, parts: [...parts, { Id: 'round', Under: 'round' }, { Id: 'new-2', Under: 'round' }] },
        Object.fromEntries(Object.entries(access).filter(([name]) => name !== list))
    ]);
}

/** Adding a location, giving and asking for access to it, then removing it with all of that. */
function addedAndRemoved(c) {
    const { r } = c;
    const by = r.pick(c.ask.length ? c.ask : Object.keys(PEOPLE));
    const first = c.got.length;
    const place = (d) => d.got[first]?.ids?.c ?? 'c9';
    const change = (d, from, steps) => ({ call: 'apply', by, args: [{ seen: d.door.now(), location: from, label: 'A location', steps }] });
    const access = (what) => (d) => ({ call: 'changeAccess', by: r.chance(0.7) ? by : r.pick(Object.keys(PEOPLE)), args: [what(d)] });
    c.queue.push(
        ...[
            access((d) => ({ do: 'addPosition', part: place(d), title: 'Lead' })),
            access((d) => ({ do: 'ask', want: 'letIn', part: place(d), user: r.pick(Object.keys(PEOPLE)), from: dayFrom(d.door.now(), 0) })),
            access((d) => ({ do: 'ask', want: 'hold', position: d.door.state().access?.positions?.at?.(-1)?.Id, user: r.pick(Object.keys(PEOPLE)), from: dayFrom(d.door.now(), 0) })),
            access((d) => ({ do: 'ask', want: 'place', part: r.chance(0.5) ? place(d) : 'c1', under: r.chance(0.5) ? place(d) : 'c1' })),
            (d) => accessCall(d)
        ].filter(() => r.chance(0.6)),
        (d) => change(d, place(d), [{ op: 'removeLocation', id: place(d), name: 'Birch' }])
    );
    return change(c, c.here ?? null, [{ op: 'create', o: 'Kvell_Center__c', ref: 'c', fields: { Name: r.pick(NAMES) } }]);
}

/** One of the calls about access, or an erasure from People and access, mostly from someone it answers and about something that is there. */
/** Up to two more departments, each with a teacher or two, so someone may have three jobs or four. */
function moreDepartments(r, records) {
    if (!records.centers.length) return;
    for (const Id of ['c8', 'c9'].slice(0, r.int(0, 2))) {
        records.centers.push({ Id, Name: `Department ${Id}`, Time_Zone__c: r.pick(['America/New_York', 'America/Los_Angeles']) });
        for (let i = 1; i <= r.int(1, 2); i++) records.teachers.push({ Id: `${Id}t${i}`, Name: r.pick(NAMES), Center__c: Id, Active__c: r.chance(0.5), Employee_Number__c: `${Id}${i}` });
    }
}
/** When someone is taken from a day on, as the rules write it (R63), now and then not quite. */
function takenFor(r, from) {
    const times = () => r.pick([[], [['09:00', '12:00']], [['09:00', '12:00'], ['13:00', '17:30']], [['00:00', '24:00']], [['00:00', '01:15'], ['22:45', '24:00']]]).map(([start, end]) => ({ start, end }));
    const weeks = () => Array.from({ length: r.pick([1, 1, 2, 3]) }, () => Array.from({ length: 7 }, times));
    const second = dayFrom(`${from}T00:00:00.000Z`, r.int(1, 20));
    const stretches = r.chance(0.6) ? [{ from, to: null, weeks: weeks() }] : [{ from, to: dayFrom(`${second}T00:00:00.000Z`, -1), weeks: weeks() }, { from: second, to: null, weeks: weeks() }];
    const days = [0, 3, 9].filter(() => r.chance(0.4)).map((n) => ({ date: dayFrom(`${from}T00:00:00.000Z`, n), times: times() }));
    const kept = { version: 1, stretches, days };
    if (r.chance(0.85)) return kept;
    return r.pick([{ ...kept, version: r.pick([0, 2, '1', null]) }, { ...kept, stretches: [] }, { ...kept, days: null }, { ...kept, days: [...days, ...days] }, { ...kept, more: 1 }, null, 'odd', [],
        { ...kept, stretches: [{ from, to: from, weeks: weeks() }] }, { ...kept, stretches: [{ from, to: null, weeks: [[[]]] }] }, { ...kept, stretches: [{ from, to: null, weeks: [Array(7).fill([{ start: r.pick(['9:00', '25:00', '12:00', '10:61']), end: '11:00' }])] }] }]);
}
/** What a row of someone joined holds of when that job takes them, and whether it is marked: often nothing yet. */
function takenOf(r) {
    if (r.chance(0.3)) return {};
    return {
        Taken: takenFor(r, r.pick(['2026-12-01', '2026-12-07', '2026-12-10'])),
        ...(r.chance(0.4) ? { Redo: r.pick(['2026-11-20', '2026-12-08', '2026-12-09', '2026-12-15', '2026-02-30', '', null, 5]) } : {}),
        ...(r.chance(0.4) ? { Told: r.pick(['2026-12-07T14:00:05.000Z', '2026-12-07T15:00:00.000Z', '2026-12-07', 'odd', null]) } : {})
    };
}
/** The times worked out again, mostly the ones asked for and by someone who may, or a look at whether anything changed at the other job. */
function takenCall(c) {
    const { r, door } = c;
    const rows = (Array.isArray(door.state().joined) ? door.state().joined : []).filter((x) => x && typeof x === 'object');
    const place = door.records.teachers.find((t) => t.Id === (rows.length ? r.pick(rows).Job : null))?.Center__c ?? c.location();
    const openers = Object.keys(PEOPLE).filter((who) => door.load(null, null, null, null, { by: who }).locations.some((l) => l.id === place));
    const by = openers.length && r.chance(0.9) ? r.pick(openers) : c.by();
    const today = dayFrom(door.now(), 0);
    if (r.chance(0.25)) return { call: 'fileLook', by, args: [place, r.pick([door.now(), '2026-12-07T14:00:05.000Z', '2026-12-07T00:00:00.000Z', null])] };
    if (r.chance(0.3)) return { call: 'load', by, args: [dayFrom(door.now(), -r.int(0, 9)), dayFrom(door.now(), r.int(0, 30)), place, r.pick([null, null, dayFrom(door.now(), 20)])] };
    const asked = (by && door.load(today, today, place, null, { by }).redo?.jobs) || [];
    const taken = (asked.length ? asked : [{ teacherId: r.pick(rows.concat({ Job: 'none' })).Job, from: today }]).filter(() => r.chance(0.9))
        .map(({ teacherId, from }) => { const made = takenFor(r, r.chance(0.95) ? from : today); return made && typeof made === 'object' && !Array.isArray(made) ? { teacherId, ...made } : made; });
    return { call: 'apply', by, args: [{ taken: r.chance(0.95) ? taken : r.pick(['odd', 5, {}, [...taken, ...taken]]), seen: r.chance(0.9) ? door.now() : c.seen(), location: r.chance(0.95) ? place : c.location() }] };
}
/** Teachers of different departments joined before the run, their number the same, now and then in a way that can't be read. */
function joinedFor(r, records) {
    const rows = [];
    for (const Person of ['pj1', 'new-3']) {
        const places = records.centers.map((x) => x.Id).filter(() => r.chance(0.7));
        const jobs = places.map((id) => r.pick(records.teachers.filter((t) => t.Center__c === id && !t.Erased__c && !rows.some((x) => x.Job === t.Id)).concat(null))).filter(Boolean);
        if (jobs.length < 2) continue;
        const moved = r.chance(0.3); // joined with some of the others since, while the run goes on
        const before = () => (r.chance(0.9) ? { Before: [{ Person: r.pick(['new-7', 'new-7', 'new-8']), At: r.pick(['2026-12-01T10:00:00.000Z', '2026-12-07T14:00:03.000Z']) }] } : r.pick([{}, { Before: null }, { Before: 'odd' }, { Before: [null, 5, { Person: 'new-7' }, { At: '2026-12-01T10:00:00.000Z' }] }]));
        rows.push(...jobs.map((t) => ({ Person, Job: t.Id, By: r.pick(Object.keys(PEOPLE)), At: r.pick(['2026-12-01T10:00:00.000Z', moved ? '2026-12-07T14:00:20.000Z' : '2026-12-07T14:00:05.000Z']), Number: String(t.Employee_Number__c ?? 'x'), ...takenOf(r), ...(moved ? before() : {}) })));
        for (const t of jobs) t.Employee_Number__c = `j${Person}`;
    }
    if (r.chance(0.8)) return rows;
    return r.pick([null, 'odd', 5, {}, [], [...rows, null], rows.slice(1), [...rows, ...rows.slice(0, 1)], rows.map((x) => ({ ...x, [r.pick(['Person', 'Job', 'By', 'At', 'Number'])]: r.pick([null, '', 4, 'none']) }))]);
}
/** Two teachers joined, one job taken apart, or who is joined asked for: mostly by someone who may, of what is there. */
function personCall(c) {
    const { r, door } = c;
    const { teachers } = door.records;
    const rows = (Array.isArray(door.state().joined) ? door.state().joined : []).filter((x) => x && typeof x === 'object');
    const some = r.pick(teachers.filter((t) => r.chance(0.3) || !t.Erased__c).concat(teachers.length ? [] : [{ Id: 'none' }]).concat({ Id: 'none' }));
    const others = teachers.filter((t) => t.Center__c !== some.Center__c);
    const other = others.length && r.chance(0.9) ? r.pick(others) : some;
    const opened = Object.keys(PEOPLE).map((by) => [by, door.load(null, null, null, null, { by }).locations.map((l) => l.id)]);
    const mostly = (places) => {
        const may = opened.filter(([, ids]) => places.every((id) => ids.includes(id)));
        return may.length && r.chance(0.85) ? r.pick(may)[0] : c.by();
    };
    const seen = r.chance(0.9) ? door.now() : c.seen();
    const job = rows.length && r.chance(0.85) ? r.pick(rows).Job : some.Id;
    const placesOf = (id) => {
        const person = rows.find((x) => x.Job === id)?.Person;
        return rows.filter((x) => x.Person === person).map((x) => teachers.find((t) => t.Id === x.Job)?.Center__c);
    };
    /** Every job of whoever has these, as someone saw them: now and then one is missing or another is there, or it isn't said. */
    const jobsOf = (...ids) => {
        const theirs = [...new Set(ids.flatMap((id) => [id, ...rows.filter((x) => x.Person === rows.find((y) => y.Job === id)?.Person).map((x) => x.Job)]))];
        return r.chance(0.92) ? theirs : r.pick([null, theirs.slice(1), [...theirs, 'none'], [...theirs.slice(1), 'none'], theirs.map(() => theirs[0])]);
    };
    const what = rows.length || r.chance(0.2) ? r.next() : 1; // nobody joined yet: mostly join two
    if (what < 0.03) return { call: 'changePerson', by: c.by(), args: [r.pick([null, 'odd', 5, [], {}, { do: 'fly', seen }, { do: 'join', jobs: [], seen }, { do: 'apart', jobs: [], seen }])] };
    if (what < 0.25) return { call: 'jobsOf', by: mostly(placesOf(job)), args: [r.chance(0.97) ? job : r.pick([null, '', 5])] };
    if (what < 0.5) return { call: 'changePerson', by: mostly(placesOf(job)), args: [{ do: 'apart', job, jobs: jobsOf(job), seen }] };
    const places = [some, other].flatMap((t) => [t.Center__c, ...(rows.some((x) => x.Job === t.Id) ? placesOf(t.Id) : [])]);
    return { call: 'changePerson', by: mostly(places), args: [{ do: 'join', one: some.Id, other: other.Id, keep: r.chance(0.95) ? r.pick([some.Id, other.Id]) : r.pick([null, 't1']), jobs: jobsOf(some.Id, other.Id), seen }] };
}
/** The number, name, email or mobile of someone joined, or of anyone, set to another's or to something new, often by someone who opens every department of theirs. */
function detailCall(c) {
    const { r, door } = c;
    const rows = (Array.isArray(door.state().joined) ? door.state().joined : []).filter((x) => x && typeof x === 'object');
    const theirs = rows.length ? r.pick(rows).Job : null;
    const t = door.records.teachers.find((x) => x.Id === theirs) ?? r.pick([...door.records.teachers, { Id: 'none', Center__c: 'c1' }]);
    const number = r.pick([t.Employee_Number__c, r.pick(door.records.teachers.concat({}))?.Employee_Number__c ?? '', '', ` ${t.Employee_Number__c} `, '77', 'JPJ1']);
    const opened = Object.keys(PEOPLE).map((by) => [by, door.load(null, null, null, null, { by }).locations.map((l) => l.id)]);
    const opener = (opened.find(([, ids]) => r.chance(0.7) && door.records.centers.every((x) => ids.includes(x.Id))) ?? opened.find(([, ids]) => ids.includes(t.Center__c)))?.[0];
    const some = { Employee_Number__c: number, Name: r.pick([t.Name, 'Erin Twin', ...NAMES]), Email__c: r.pick([null, '', t.Email__c, 'kim.erase@example.com']), Mobile__c: r.pick([null, t.Mobile__c, '555-555-0142']), Role__c: 'Float' };
    const fields = Object.fromEntries(Object.entries(some).filter(([, v]) => v !== undefined && r.chance(0.4)));
    // Now and then the number they had is given to someone else there in the same save.
    const beside = 'Employee_Number__c' in fields && r.chance(0.4) ? door.records.teachers.find((x) => x.Id !== t.Id && x.Center__c === t.Center__c) : null;
    return { call: 'apply', by: opener && r.chance(0.85) ? opener : c.by(), args: [{ label: 'Changed a teacher', area: 'Teachers', seen: r.chance(0.9) ? door.now() : c.seen(), location: t.Center__c ?? c.location(), steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: t.Id, name: t.Name, fields: Object.keys(fields).length ? fields : { Employee_Number__c: number } }, ...(beside ? [{ op: 'update', o: 'Kvell_Teacher__c', id: beside.Id, name: beside.Name, fields: { Employee_Number__c: t.Employee_Number__c } }] : [])] }] };
}
/**
 * Someone with two jobs or three erased at every one of them (DATA-82): made at each department, joined, given details (DATA-81), written
 * of there, made inactive, mostly at each, then erased from one or from elsewhere, and one of the changes undone.
 */
function erasedEverywhere(c) {
    const { r, door } = c;
    const opened = Object.keys(PEOPLE).map((by) => [by, door.load(null, null, null, null, { by }).locations.map((l) => l.id)]).sort((a, b) => b[1].length - a[1].length);
    const [by, places] = opened[0];
    if (places.length < 2) return personCall(c);
    const at = places.slice(0, r.pick([2, 3]));
    const names = at.map(() => r.pick(['Erin Twin', 'Erin Twin', 'Erin B. Twin']));
    const first = c.got.length;
    const idAt = (d, i) => d.got[first + i]?.ids?.t ?? 'none';
    const change = (d, i, steps) => ({ call: 'apply', by, args: [{ seen: d.door.now(), location: at[i], label: `Changed ${names[0]}`, area: 'Teachers', action: 'Changed', steps }] });
    const card = (i, fields) => (d) => change(d, i, [{ op: 'update', o: 'Kvell_Teacher__c', id: idAt(d, i), name: names[i], fields }]);
    const made = (i) => (d) => change(d, i, [{ op: 'create', o: 'Kvell_Teacher__c', ref: 't', name: names[i], fields: { Name: names[i], Role__c: 'Lead', Active__c: true } }]);
    const joined = (n) => (d) => ({ call: 'changePerson', by, args: [{ do: 'join', one: idAt(d, 0), other: idAt(d, n), keep: idAt(d, 0), jobs: at.slice(0, n + 1).map((_, i) => idAt(d, i)), seen: d.door.now() }] });
    const others = at.map((_, i) => i).slice(1);
    const anyone = r.pick(at.map((_, i) => i));
    const supers = (d) => Object.keys(PEOPLE).filter((who) => d.door.accessPage({ by: who }).pointOut);
    c.queue.push(
        ...others.map(made),
        ...others.map(joined),
        card(anyone, { Email__c: 'erin.twin@example.com', ...(r.chance(0.5) ? { Mobile__c: '555-555-0142' } : {}), ...(r.chance(0.3) ? { Name: 'Erin Sample' } : {}) }),
        ...at.flatMap((_, i) => [
            (d) => change(d, i, [{ op: 'create', o: 'Kvell_Request__c', ref: 'q', name: 'A request', fields: { Status__c: 'Set aside', Start_Date__c: '2020-03-01', From__c: r.pick(['erin.twin@example.com', 'pat@example.com']), Text__c: `About ${r.pick(names)}, 555-555-0142` } }]),
            ...(r.chance(0.3) ? [(d) => change(d, i, [{ op: 'create', o: 'Kvell_Room__c', ref: 'r', name: 'A room', fields: { Name: `${r.pick(names)} Room`, Child_Count__c: 4 } }])] : []),
            ...(r.chance(0.15) ? [(d) => change(d, i, [{ op: 'create', o: 'Kvell_Teacher__c', ref: 'o', name: 'Another', fields: { Name: r.pick(names), Role__c: 'Lead', Active__c: true } }])] : [])
        ]),
        ...at.flatMap((_, i) => (r.chance(0.95) ? [card(i, { Active__c: false })] : [])),
        ...(r.chance(0.1) ? [(d) => ({ call: 'changePerson', by, args: [{ do: 'apart', job: idAt(d, 0), jobs: at.map((_, i) => idAt(d, i)), seen: d.door.now() }] })] : []),
        (d) => {
            const t = d.door.records.teachers.find((x) => x.Id === idAt(d, anyone));
            const may = supers(d);
            const who = may.length ? r.pick(may) : by;
            const opens = d.door.load(null, null, null, null, { by: who }).locations.map((l) => l.id);
            const all = at.map((_, i) => idAt(d, i));
            const jobs = r.chance(0.85) ? (at.every((place) => opens.includes(place)) ? all : undefined) : r.pick([undefined, null, 'odd', [], [idAt(d, anyone)], [idAt(d, anyone), 't1'], all, all.slice(1), [...all, null]]);
            return { call: 'apply', by: who, args: [{ ...(jobs === undefined ? {} : { jobs }), erase: idAt(d, anyone), name: t?.Name ?? names[anyone], seen: r.chance(0.92) ? d.door.now() : d.seen(), ...(r.chance(0.5) ? { elsewhere: true } : { location: at[anyone] }) }] };
        },
        (d) => ({ call: 'apply', by, args: [{ undo: d.entries().at(-r.int(1, 9)) ?? 'e999', location: r.pick(at) }] })
    );
    return made(0)(c);
}
function accessCall(c) {
    const { r, door } = c;
    const access = door.state().access ?? {};
    const entries = (list) => (Array.isArray(access[list]) ? access[list] : []).filter((x) => x && typeof x === 'object');
    const idOf = (list) => r.pick([...entries(list).map((x) => x.Id), r.chance(0.2) ? 'none' : (entries(list)[0]?.Id ?? 'none')]);
    const people = Object.keys(PEOPLE);
    const someTeacher = () => (door.records.teachers.length ? r.pick(door.records.teachers) : null);
    const someone = () => (r.chance(0.97) ? r.pick(people) : 'u9');
    const pages = people.map((by) => [by, door.accessPage({ by })]).filter(([, page]) => page.ok);
    c.ask = pages.map(([by]) => by); // who may ask for something
    const supers = pages.filter(([, page]) => page.pointOut);
    const from = (some) => (some.length && r.chance(0.85) ? r.pick(some) : c.by());
    const change = (by, what) => ({ call: 'changeAccess', by, args: [{ ...what, ...(r.chance(0.6) ? { sure: true } : {}) }] });
    const now = door.now();
    const when = () => ({ from: r.chance(0.95) ? dayFrom(now, r.pick([0, 0, 1, 3])) : 'soon', ...(r.chance(0.5) ? { to: r.pick([null, dayFrom(now, r.pick([-1, 2, 9]))]) } : {}) });
    const who = () => ({ user: someone(), ...(r.chance(0.25) ? { sameAs: r.pick([null, someone()]) } : {}) });
    const decide = () => {
        const [by, page] = supers.length && r.chance(0.9) ? r.pick(supers) : [c.by(), null];
        const waiting = (page?.requests ?? []).filter((q) => q && typeof q === 'object');
        const able = waiting.filter((q) => q.may !== 'no');
        const q = able.length && r.chance(0.8) ? r.pick(able) : waiting.length ? r.pick(waiting) : { Id: 'none' };
        const shows = r.chance(0.85) ? q.shows : r.pick([undefined, null, Object.fromEntries(Object.entries(q.shows ?? {}).reverse()), { ...q.shows, to: [...(q.shows?.to ?? []), 'u9'] }, { ...q.shows, opens: [] }]);
        const sameAs = r.chance(0.85) ? (q.SameAs ?? null) : r.pick([undefined, null, someone()]);
        return change(by, { do: 'decide', request: q.Id, yes: r.chance(0.95) ? r.chance(0.9) : 'yes', shows, sameAs });
    };
    const makers = [
        [3, () => ({ call: 'accessPage', by: c.by(), args: [] })],
        [4, () => change(from(c.ask), { do: 'ask', want: 'hold', position: idOf('positions'), ...who(), ...when() })],
        [4, () => change(from(c.ask), { do: 'ask', want: 'letIn', part: idOf('parts'), ...who(), ...when() })],
        [2, () => change(from(supers.map(([by]) => by)), { do: 'ask', want: r.chance(0.95) ? 'super' : 'odd', ...who() })],
        [3, () => change(from(c.ask), { do: 'ask', want: 'place', part: idOf('parts'), under: idOf('parts') })],
        [12, decide],
        [1, () => ((q) => change(q?.AskedBy ?? c.by(), { do: 'withdraw', request: q?.Id }))(entries('requests').at(0))],
        [2, () => change(from(supers.map(([by]) => by)), r.chance(0.5) ? { do: 'end', letIn: idOf('letIns') } : { do: 'end', position: idOf('positions'), user: someone() })],
        [2, () => change(from(supers.map(([by]) => by)), { do: 'remove', user: someone() })],
        [3, () => change(from(supers.map(([by]) => by)), { do: 'eraseName', user: r.pick([someone(), ...entries('users').filter((u) => u.Removed === true).map((u) => u.Id)]) })],
        [1, () => change(from(supers.map(([by]) => by)), { do: 'stepDown' })],
        [2, () => change(from(supers.map(([by]) => by)), { do: 'addPosition', part: idOf('parts'), title: r.pick(['Lead', 'Lead', 'For KAI  example\'s room', 'Helps Kim Sample', 'ERIN  twin\'s room', 'Kai Examples', ' ', 'T'.repeat(81), 'Odd \uFFFD', 'Odd \uD800']) })],
        [2, () => ((waits) => change(from(supers.map(([by]) => by)), { do: 'seen', to: r.chance(0.8) ? waits.at(-1) : r.pick([null, 0, waits[0], '0', 99]) }))(supers[0]?.[1].toSee ?? [])],
        [1, () => ({ call: 'nameSuperAdmin', by: c.by(), args: [r.chance(0.95) ? someone() : r.pick([null, '', 5])] })],
        [1, () => ({ call: 'triedToName', by: c.by(), args: [] })],
        [2, () => ({ call: 'findToErase', by: from(supers.map(([by]) => by)), args: [r.chance(0.7) ? someTeacher()?.Name ?? null : r.pick([...NAMES, ' kim  SAMPLE ', 'Kim', '', 5, null]), r.pick([null, null, someTeacher()?.Employee_Number__c ?? null, '1'])] })],
        [2, () => ((t) => ({ call: 'apply', by: from(supers.map(([by]) => by)), args: [{ erase: t?.Id ?? 't9', name: r.chance(0.9) ? t?.Name : 'Kim', seen: r.chance(0.9) ? now : c.seen(), elsewhere: true }] }))(someTeacher())],
        [1, () => ({ call: 'changeAccess', by: c.by(), args: [r.pick([null, 'odd', 5, [], {}, { do: 'fly' }, { do: 'stepDown', '\uDC00': 1 }])] })],
        [10, () => personCall(c)],
        [5, () => detailCall(c)],
        [2, () => erasedEverywhere(c)],
        [10, () => takenCall(c)],
        [3, () => addedAndRemoved(c)]
    ];
    let roll = r.next() * makers.reduce((n, [w]) => n + w, 0);
    for (const [weight, make] of makers) {
        roll -= weight;
        if (roll < 0) return make();
    }
    return makers[0][1]();
}

/** A look at the center's move, the switch, or the check after it, with answers mostly to what is still asked. */
function moveCall(c) {
    const { r, door } = c;
    const by = r.chance(0.97) ? r.pick(Object.keys(USERS)) : 'u9';
    const access = door.state().access;
    const kept = c.got.find((a) => a?.supers !== undefined && a?.entries !== undefined) ?? { opens: door.records.centers.map((x) => ({ User: 'u2', Location: x.Id, After: r.pick(['inCharge', 'letIn', null]) })), supers: ['u1'], entries: r.int(0, 2) };
    if (typeof access === 'object' && access !== null && r.chance(0.7)) return { call: 'moveCheck', by, args: [kept] };
    const from = { old: r.chance(0.4) ? [{ id: 'o1', name: r.pick(['Olive', 'Jordan']), email: 'olive@example.invalid' }] : [], came: Object.keys(USERS).filter(() => r.chance(0.8)) };
    const answers = { Keep: [], Supers: [], Places: [], Same: [], Gains: [], Titles: [], ...(r.chance(0.2) ? { Zone: r.pick(['Mars/Base', '', 5, ...REAL_ZONES]) } : {}) };
    let look = door.moveLook(answers, { ...from, by });
    for (let i = 0; i < 8 && look.answer.Ask?.length && r.chance(0.97); i++) {
        for (const { What, User, Location, Users } of look.answer.Ask) {
            if (What === 'keep') answers.Keep.push({ User, Yes: r.chance(0.8) });
            if (What === 'super') answers.Supers.push({ User, Yes: r.chance(0.7) });
            if (What === 'nameSuper') answers.Supers = look.answer.Center.users.slice(0, 1).map((u) => ({ User: u.Id, Yes: true }));
            if (What === 'one') answers.One = true;
            if (What === 'same') answers.Same.push({ Users, Yes: r.chance(0.3) });
            if (What === 'gain') answers.Gains.push({ User, Location });
            if (What === 'zone') answers.Zone = r.pick(REAL_ZONES);
            if (What === 'name') answers.Name = r.pick(['Whole example', 'Kim Sample room']);
            if (What === 'title') answers.Titles = [];
            if (What === 'comeIn') from.came = [...look.facts.People.map((p) => p.Id)];
        }
        if (r.chance(0.2) && door.records.centers.length) answers.Titles = [{ Location: door.records.centers[0].Id, Title: r.pick(['Lead', 'Kim Sample', 'Caf\u00e9 lead']) }];
        look = door.moveLook(answers, { ...from, by });
    }
    if (r.chance(0.25)) return { call: 'moveLook', by, args: [r.chance(0.95) ? answers : r.pick([null, 5, [], { Keep: 'odd' }]), from] };
    return { call: 'moveOver', by, args: [answers, { ...from, text: r.chance(0.95) ? look.text : 'other' }] };
}

/** The records a run starts from, and its door's options. */
function start(r) {
    const records = clone(table.records);
    const shape = r.pick(['one', 'one', 'one', 'two', 'two', 'none']);
    if (shape === 'two') {
        for (const list of ['ageGroups', 'rooms', 'teachers', 'programs', 'programDays', 'specialDays']) for (const x of records[list]) x.Center__c = 'c1';
        for (const [list, more] of Object.entries(clone(table.also))) records[list] = [...(records[list] ?? []), ...more];
        if (r.chance(0.5)) records.centers[1].Only_People_Chosen__c = true;
    }
    // Centers on clocks far from UTC, so a center's day and UTC's part at its evening or morning.
    for (const x of records.centers) if (r.chance(0.6)) x.Time_Zone__c = r.pick(REAL_ZONES);
    // One of each kind of record whose text a center edits and the table has none of, at the first location.
    const add = (list, record) => (records[list] = [...(records[list] ?? []), record]);
    add('absences', { Id: 'a1', Teacher__c: 't1', Date__c: '2026-12-09', Reason__c: 'Out sick' });
    add('overrides', { Id: 'o1', Room__c: 'r1', Date__c: '2026-12-09', Child_Count__c: 6, Note__c: 'Field trip' });
    add('requests', { Id: 'q1', Teacher__c: 't2', Status__c: 'New', Text__c: 'Out on the 10th', Center__c: 'c1' });
    add('messages', { Id: 'm1', Teacher__c: 't1', Status__c: 'Draft', Channel__c: 'Salesforce Email', Date__c: '2026-12-09', Subject__c: 'Tomorrow' });
    add('messageTemplates', { Id: 'mt1', Kind__c: 'Change', Subject__c: 'Your day', Body__c: 'Hello', Center__c: 'c1' });
    if (shape === 'none') for (const list of Object.keys(records)) records[list] = [];
    const ids = Object.keys(USERS);
    const overseers = ids.filter(() => r.chance(0.4));
    const left = ids.filter((id) => !overseers.includes(id) && r.chance(0.3));
    // Who was chosen to open a location (ACCESS-44), kept as the door's state; someone who has left may
    // still be (whoCanOpen's "gone").
    const chosen = records.centers.flatMap((x) => ids.filter((id) => !overseers.includes(id) && r.chance(left.includes(id) ? 0.7 : 0.3)).map((id) => `${x.Id} ${id}`));
    // The center's last ID number (DATA-64): none, some, near the most there is room for, or not a number at all.
    const idLast = r.pick([undefined, 0, 3, 40, 999999999999995, '12', 'abc', -4, 2.5, null]);
    const saved = { ...(chosen.length ? { chosen } : {}), ...(idLast === undefined ? {} : { idLast }) };
    return { records, options: { me: null, users: { ...USERS }, overseers, left, ...(Object.keys(saved).length ? { saved } : {}) } };
}

// ---------- a run ----------

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** One run: null when both doors agreed throughout, else what differed. */
async function run(rust, seed, n, moved, { calls, show }, tally) {
    const r = randomFrom(Math.imul(seed, 1000003) + n);
    const { records, options } = start(r);
    if (moved) {
        options.users = { ...PEOPLE, ...(r.chance(0.5) ? { u7: 'Riley' } : {}) }; // two of one name, told apart by their emails
        options.emails = { u2: 'jordan@example.invalid', u6: 'riley@example.invalid', ...(r.chance(0.5) ? { u7: 'other@example.invalid' } : {}) };
        moreDepartments(r, records);
        options.saved = { ...options.saved, access: accessFor(r, records), ...(r.chance(0.4) ? { joined: joinedFor(r, records) } : {}) };
        // Someone let in to every department, so that two teachers are joined and taken apart often enough.
        const { letIns, users } = options.saved.access ?? {};
        const someone = Array.isArray(users) ? users.find((u) => u?.Removed !== true && !options.left.includes(u?.Id)) : undefined;
        if (r.chance(0.8) && Array.isArray(letIns) && someone) letIns.push(...records.centers.map(({ Id }, i) => ({ Id: `all${i}`, User: someone.Id, Part: Id, From: '2026-12-01', To: null })));
    }
    const door = memoryDoor(clone(records), clone(options));
    const opened = await rust.open(records, options);
    if (opened.error) return { at: 0, what: `the keeper in Rust didn't open: ${opened.error}` };
    const got = [];
    const queue = [];
    const kinds = []; // what each call of an opening was (its `kind`), by call
    for (let i = 1; i <= calls; i++) {
        const c = makeCall(context(r, door, got, queue, kinds));
        kinds.push(c.kind);
        const bad = badValues(c, idsNow(door));
        const jobsBefore = Array.isArray(door.state().joined) ? door.state().joined.length : 0;
        const js = await onJs(door, c);
        const rs = await rust.call(c.call, clone(c.args), c.by);
        if (show) console.log(i, JSON.stringify(c), '\n  ->', JSON.stringify(js));
        got.push(js.answer);
        const outcome = 'error' in js ? 'thrown' : js.answer?.ok === true ? 'saved' : js.answer?.ok === false ? js.answer.kind : 'answered';
        tally[outcome] = (tally[outcome] ?? 0) + 1;
        if (c.call === 'changeAccess') {
            const what = `${c.args[0]?.do === 'ask' ? c.args[0].want : c.args[0]?.do} ${js.answer?.ok ? (js.answer.alone ? 'alone' : 'saved') : (js.answer?.why ?? 'thrown')}`;
            tally.access = { ...tally.access, [what]: (tally.access?.[what] ?? 0) + 1 };
        }
        if (c.call === 'changePerson' || c.call === 'jobsOf') {
            const what = c.call === 'jobsOf' ? `jobs of ${js.answer?.jobs?.length ? 'told' : 'none'}` : `${c.args[0]?.do} ${js.answer?.ok ? 'saved' : 'refused'}`;
            tally.jobs = { ...tally.jobs, [what]: (tally.jobs?.[what] ?? 0) + 1 };
        }
        for (const what of [c.args[0]?.taken && `times worked out again ${js.answer?.ok ? 'kept' : 'refused'}`, js.answer?.notHere && 'not here told', js.answer?.mayHaveChanged && 'may have changed told', js.answer?.redo && 'asked for again',
            js.answer?.told && 'a look told', / can be here changed since /.test(js.answer?.message ?? '') && 'a stale save refused'].filter(Boolean)) tally.jobs = { ...tally.jobs, [what]: (tally.jobs?.[what] ?? 0) + 1 };
        if (/^This (ID number|person's details) can't be/.test(js.answer?.message ?? '')) tally.jobs = { ...tally.jobs, [js.answer.message]: (tally.jobs?.[js.answer.message] ?? 0) + 1 };
        const jobsNow = Array.isArray(door.state().joined) ? door.state().joined.length : 0;
        for (const what of [c.args[0]?.erase && js.answer?.ok && jobsNow < jobsBefore && 'erased at every job', c.args[0]?.steps && js.answer?.ok && door.history.at(-1)?.id !== js.answer.entryId && / changed$/.test(door.history.at(-1)?.label ?? '') && 'details given to every job',
            / their other jobs keep the change/.test(js.answer?.said ?? '') && 'undone at one job', / while they were joined, /.test(js.answer?.said ?? '') && 'told what stayed the same, taken apart',
            / in text you can't open/.test(js.answer?.said ?? '') && 'told only that something may be left'].filter(Boolean)) tally.jobs = { ...tally.jobs, [what]: (tally.jobs?.[what] ?? 0) + 1 };
        if (c.call === 'moveOver') tally.moves = { ...tally.moves, [js.answer?.why ?? 'moved over']: (tally.moves?.[js.answer?.why ?? 'moved over'] ?? 0) + 1 };
        if (c.call === 'accessPage') [js, rs].forEach((x) => (x.answer = usersInOrder(x.answer)));
        const agree = 'error' in js ? 'error' in rs && (!js.own || rs.error === js.error) : !('error' in rs) && same(rs.answer, answerAsRust(c, js.answer));
        if (!agree && fieldRefusal(rs, js, bad, js.answer?.ids ?? {})) return { at: i, field: rs.answer.message }; // the doors part here, so the run ends
        if (!agree) return { at: i, call: c, js, rust: rs };
        // A value its field doesn't hold, saved by the keeper in Rust: a field check missing (DATA-47).
        if (rs.answer?.ok === true && bad.length) return { at: i, call: c, js, rust: rs, part: `the keeper in Rust saved ${JSON.stringify(bad)}` };
        const kept = await rust.kept();
        const ours = clone({ records: listsAsRust(door.records), history: door.history.map(entryAsRust), state: door.state() });
        if (ours.state.access !== undefined) [ours.state, kept.state] = [stateInOrder({ ...ours.state, access: accessAsRust(ours.state.access) }), stateInOrder(kept.state)];
        for (const part of ['records', 'history', 'state']) {
            if (!same(kept[part], ours[part])) return { at: i, call: c, part, js: ours[part], rust: kept[part] };
        }
    }
    return null;
}

function argsOf(argv) {
    const out = { seeds: [1, 2, 3], runs: 150, calls: 50, run: null, show: false, driver: process.env.KVELL_TWIN_DRIVER ?? path.join(process.env.CARGO_TARGET_DIR ?? path.join(root, 'core/engine/target'), 'debug/examples/twin'), given: false };
    for (let i = 2; i < argv.length; i++) {
        const [name, value] = [argv[i], argv[i + 1]];
        if (name === '--seeds') out.seeds = value.split(',').map(Number);
        else if (name === '--seed') out.seeds = [Number(value)];
        else if (name === '--runs') out.runs = Number(value);
        else if (name === '--calls') out.calls = Number(value);
        else if (name === '--run') out.run = Number(value);
        else if (name === '--driver') Object.assign(out, { driver: value, given: true });
        else if (name === '--wasm' || name === '--moved') {
            out[name.slice(2)] = true;
            continue;
        } else if (name === '--show') {
            out.show = true;
            continue;
        } else throw new Error(`What is ${name}?`);
        i++;
    }
    return out;
}

async function main() {
    const options = argsOf(process.argv);
    if (!options.wasm && !fs.existsSync(options.driver)) {
        console.error(`No keeper in Rust at ${options.driver}. Build it: cd core/engine && cargo build -p kvell-door --example twin`);
        process.exit(2);
    }
    const rust = options.wasm ? wasmDriver() : driver(options.driver);
    let differences = 0;
    let calls = 0;
    let made = 0;
    let fieldStops = 0;
    const fieldsRefused = {};
    const tally = {};
    try {
        for (const seed of options.seeds) {
            const runs = options.run === null ? Array.from({ length: options.runs }, (_, i) => i + 1) : [options.run];
            // One run asked for is of one kind; otherwise each is made as centers are now, then moved over.
            const kinds = options.moved ? [true] : options.run === null ? [false, true] : [false];
            for (const [moved, n] of kinds.flatMap((m) => runs.map((i) => [m, i]))) {
                made++;
                const found = await run(rust, seed, n, moved, options, tally);
                calls += found?.at ?? options.calls;
                if (!found) continue;
                if (found.field) {
                    fieldStops++;
                    const what = found.field.replace(/^"[^"]*"/, '"…"');
                    fieldsRefused[what] = (fieldsRefused[what] ?? 0) + 1;
                    continue;
                }
                differences++;
                if (differences <= 5) {
                    console.log(`\nSeed ${seed}, run ${n}${moved ? ' (moved over)' : ''}, call ${found.at}: the keepers differ${found.part ? ` in what they keep (${found.part})` : ''}.`);
                    if (found.call) console.log(`  call:  ${JSON.stringify(found.call)}`);
                    console.log(`  JavaScript: ${JSON.stringify(found.js)?.slice(0, 1500)}`);
                    console.log(`  Rust:       ${JSON.stringify(found.rust)?.slice(0, 1500)}`);
                    console.log(`  Again: node core/door/compare/twin.mjs --seed ${seed} --run ${n}${moved ? ' --moved' : ''} --calls ${options.calls}${options.wasm ? ' --wasm' : options.given ? ` --driver ${options.driver}` : ''} --show`);
                }
            }
        }
    } finally {
        rust.close();
    }
    console.log(`\nTwin run: ${made} runs, ${calls} calls, seeds ${options.seeds.join(',')}: ${differences} differing${fieldStops ? `, ${fieldStops} ended at a field the keeper in Rust refuses` : ''}.`);
    if (fieldStops) console.log(`Fields refused, most often: ${Object.entries(fieldsRefused).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${v} ${k}`).join(' | ')}`);
    console.log(`Calls by what memoryDoor did: ${Object.entries(tally).filter(([k]) => !['access', 'moves', 'jobs'].includes(k)).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
    if (tally.moves) console.log(`Moves by what memoryDoor answered: ${Object.entries(tally.moves).sort().map(([k, v]) => `${k} ${v}`).join(', ')}.`);
    if (tally.access) console.log(`Changes to access by what memoryDoor did: ${Object.entries(tally.access).sort().map(([k, v]) => `${k} ${v}`).join(', ')}.`);
    if (tally.jobs) console.log(`People with several jobs, by what memoryDoor did: ${Object.entries(tally.jobs).sort().map(([k, v]) => `${k} ${v}`).join(', ')}.`);
    process.exit(differences ? 1 : 0);
}

await main();
