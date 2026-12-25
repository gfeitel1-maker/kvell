/**
 * The erasure's seeded check (T24, HIST-26 to HIST-34): made-up centers, from fixed seeds, whose texts are built from
 * pieces each made with what it must become, so the right answer is known before any keeper runs, and never worked out
 * with a keeper's own matching. The pieces: the person's names now and before (in capitals, with other spaces, other
 * apostrophes, "'s"), their addresses and mobiles now and before; and the decoys that must stay: another teacher's longer
 * name holding theirs ("Kim Sample Jones"), a room's, program's or age group's name holding it, now or before ("Kim
 * Sample Room"), names joined to a letter or hyphen ("Mary-Kim Sample"), a first name alone, an address that merely holds
 * theirs ("akim1@example.com", "kim1@example.com.au"), an address or mobile another teacher has or had, a mobile with a
 * digit joined to it or written another way, numbers of fewer than 7 digits. Requests come mine, given to another
 * teacher, given to the person, removed, linked to nobody (with no teacher field at all, or a blank one) from their
 * address or someone else's, live or removed. Each run makes the center's history through the door, erases one
 * inactive person with nothing planned, and holds the keeper to:
 *
 *   1. every live record and every history entry exactly as the pieces say (what the person owned emptied by field,
 *      HIST-26, HIST-27; their details written over in the listed text, HIST-30, HIST-32; nothing else changed);
 *   2. the answer's words exactly as the run's facts say (HIST-30, HIST-34): why their name was left, the rooms,
 *      programs and age groups still holding it, and one sentence of whatever else the generator knowingly left;
 *   3. an Undo of another teacher's or a room's earlier change, after the erasure, still works and puts back exactly
 *      what was there, never "(removed)" or "Former teacher" (HIST-28).
 *
 *   node core/door/compare/eraseFuzz.mjs [--seeds 1,2,3] [--runs 100] [--seed S --run R --show] [--jobs 1|2|3] [--no-rust] [--door file.js]
 *
 * memoryDoor always (or the memoryDoor in --door, such as an older copy kept outside the repository); the keeper in Rust
 * as built (core/door/kvellDoor.wasm, through core/door/rustDoor.ts) too, unless KVELL_FUZZ_RUST=0 (or --no-rust).
 * Nothing here comes from a keeper but the door itself. Every name is invented.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { memoryDoor } from '../memoryDoor.js';
import { rustDoor } from '../rustDoor.ts';
import { randomFrom } from '../../engine/compare/centers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const clone = (x) => JSON.parse(JSON.stringify(x));

// What the protocol says, written here again on purpose (docs/protocol/history.md).
const FORMER = 'Former teacher';
const REMOVED = '(removed)';
const ERASE_LABEL = "Erased a person's details";
const PERSON = ['Name', 'Email__c', 'Mobile__c', 'Employee_Number__c', 'Preferred_Channel__c'];
const OWNED = { Kvell_Absence__c: ['Reason__c'], Kvell_Request__c: ['Text__c', 'From__c'], Kvell_Message__c: ['Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c'] };
const LISTED = {
    Kvell_Message__c: ['Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c'],
    Kvell_Message_Template__c: ['Name', 'Subject__c', 'Body__c'],
    Kvell_Override__c: ['Note__c'],
    Kvell_Program__c: ['Name', 'Place__c'],
    Kvell_Special_Day__c: ['Name', 'From_Calendar__c'],
    Kvell_Room__c: ['Name'],
    Kvell_Age_Group__c: ['Name'],
    Kvell_Meeting__c: ['Label__c'],
    Kvell_Absence__c: ['Reason__c'],
    Kvell_Request__c: ['Text__c', 'From__c', 'Kind__c'],
    Kvell_Daily_Count__c: ['Source__c'],
    Kvell_Calendar_Event__c: ['Name'],
    Kvell_Center__c: ['Center_Contact__c']
};
const OBJECT = {
    centers: 'Kvell_Center__c', ageGroups: 'Kvell_Age_Group__c', rooms: 'Kvell_Room__c', teachers: 'Kvell_Teacher__c', absences: 'Kvell_Absence__c',
    requests: 'Kvell_Request__c', messages: 'Kvell_Message__c', overrides: 'Kvell_Override__c', programs: 'Kvell_Program__c', meetings: 'Kvell_Meeting__c',
    calendarEvents: 'Kvell_Calendar_Event__c', messageTemplates: 'Kvell_Message_Template__c', specialDays: 'Kvell_Special_Day__c', dailyCounts: 'Kvell_Daily_Count__c'
};
const aPlace = (w) => `a ${w.room}, ${w.program} or ${w.ageGroup}`;
/** HIST-34, KIND-13: why a name was left and what else was, in the center's words for a teacher, room, program and age group. */
const whySaid = (w) => ({
    oneWord: "Kvell can't tell a name of one word from other people's",
    otherNow: `another ${w.teacher} here has the same name`,
    otherBefore: `another ${w.teacher} here had the same name`,
    placeNow: `${aPlace(w)} here has the same name`,
    placeBefore: `${aPlace(w)} here had the same name`
});
const keptSaid = (w) => [
    ['earlierName', 'a name they had before'],
    ['earlierPlace', `their name in what ${aPlace(w)} was called before`],
    ['shared', `an email address or mobile another ${w.teacher} also has`],
    ['unknownSender', "requests from senders Kvell can't link to them"],
    ['otherForm', 'their mobile written another way']
];
const GENERAL = "Their name or some of their details may still be in text you can't open. Someone who opens it can look."; // DATA-82
const and = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** A name as the generator compares names it chose itself: apostrophes alike, letter case ignored. */
const same = (a, b) => String(a).replace(/[\u2018\u2019]/g, "'").toLowerCase() === String(b).replace(/[\u2018\u2019]/g, "'").toLowerCase();

const FIRST = ['Kim', 'Ana', 'Zoe'];
const EARLIER_FIRST = ['Bea', 'Tova', 'Rina'];
const LAST = ['Sample', 'Example', 'O\u2019Neil'];
const OTHER_FIRST = ['Lee', 'Cara', 'Dana', 'Jo'];
const OTHER_LAST = ['Float', 'Test', 'Brook'];
const MOBILES = ['555-0142', '5550199', '(555) 010-7788', '555 0101', '12', '-'];
const SEPARATORS = [', ', '; ', ' / ', '. ', ',\n', ' (', ') '];

/**
 * One run's center and the facts the right answer follows from. Every choice is the generator's own: which names are
 * looked for (two words or more, no other teacher's, room's, program's or age group's, now or before), which longer
 * names shield them, which addresses and mobiles are shared.
 */
function makeRun(seed, run) {
    const r = randomFrom(seed * 100003 + run);
    const P = r.chance(0.06) ? r.pick(FIRST) : `${r.pick(FIRST)} ${r.pick(LAST)}`;
    const E = r.chance(0.5) ? (r.chance(0.15) ? r.pick(EARLIER_FIRST) : `${r.pick(EARLIER_FIRST)} ${r.pick(LAST)}`) : null;
    const email = () => `${r.pick(['kim', 'ana', 'zoe'])}${r.int(1, 9)}@example.com`;
    const em1 = email();
    const em2 = r.chance(0.5) ? em1 : email();
    const mo1 = r.pick(MOBILES);
    const mo2 = r.chance(0.5) ? mo1 : r.pick(MOBILES);

    // Other teachers: now, and (by a change) before; names holding the person's, hyphened, plain, now and then the same.
    const others = [];
    for (let i = 0, n = r.int(2, 4); i < n; i++) {
        const now = r.chance(0.04) ? P : E && r.chance(0.05) ? E : r.pick([`${P} Jones`, `${P} Smith`, `Mary-${P}`, `${P}-Lee`, `${r.pick(OTHER_FIRST)} ${r.pick(OTHER_LAST)}`]);
        const before = r.chance(0.3) ? (r.chance(0.1) ? P : r.pick([`${P} Brook`, `${OTHER_FIRST[i]} Test`])) : null; // renamed to `now` by a change
        const shareEmail = r.chance(0.12) ? r.pick([em1, em2]) : null;
        const shareMobile = r.chance(0.12) ? r.pick([mo1, mo2]) : null;
        const hadEmail = r.chance(0.08) ? r.pick([em1, em2]) : null; // had for a while, changed back by a change
        others.push({ Id: `o${i}`, now, before, email: shareEmail ?? `${OTHER_FIRST[i].toLowerCase()}${i}@example.com`, mobile: shareMobile ?? `555-03${10 + i}`, hadEmail });
    }
    // Rooms, programs and age groups: now, and a room renamed (by a change) from a name holding theirs.
    const rooms = ['Toddlers 1', 'Toddlers 12'];
    if (r.chance(0.3)) rooms.push(`${P} Room`);
    if (r.chance(0.3)) rooms.push(`${P} Annex`);
    if (r.chance(0.03)) rooms.push(P);
    const renamedRoom = r.chance(0.3) ? { was: r.chance(0.1) ? P : `${P} Hall`, now: 'Twos 3' } : null;
    const programs = ['Story Hour', ...(r.chance(0.4) ? [`Story Hour with ${P}`] : [])];
    const ageGroups = ['Toddlers', ...(r.chance(0.35) ? [`${P}'s Twos`] : [])];
    const words = r.chance(0.3) ? { teacher: 'educator', room: 'classroom', rooms: 'classrooms', program: 'event', ageGroup: 'class' } : null;

    const othersNow = others.map((o) => o.now);
    const othersBefore = others.filter((o) => o.before).map((o) => o.before);
    const placesNow = [...rooms, ...programs, ...ageGroups];
    const placesBefore = renamedRoom ? [renamedRoom.was] : [];
    const theirs = [...othersNow, ...othersBefore, ...placesNow, ...placesBefore];
    const why = (name) =>
        name.split(' ').length < 2 ? 'oneWord'
            : othersNow.some((o) => same(o, name)) ? 'otherNow'
                : othersBefore.some((o) => same(o, name)) ? 'otherBefore'
                    : placesNow.some((o) => same(o, name)) ? 'placeNow'
                        : placesBefore.some((o) => same(o, name)) ? 'placeBefore' : '';
    const usedP = !why(P);
    const usedE = Boolean(E) && !why(E);
    const sharedEmails = new Set(others.flatMap((o) => [o.email, o.hadEmail]).filter(Boolean));
    const sharedMobiles = new Set(others.map((o) => o.mobile));
    const longEnough = (m) => (m.match(/\d/g) ?? []).length >= 7;
    const usedEmail = (e) => !sharedEmails.has(e);
    const usedMobile = (m) => longEnough(m) && !sharedMobiles.has(m);
    const facts = {
        P, E, em1, em2, mo1, mo2, others, rooms, programs, ageGroups, renamedRoom, words, theirs, usedP, usedE, usedEmail, usedMobile,
        why: why(P),
        // HIST-34, by construction: the places now holding a name looked for (only P is ever written into one), in order.
        stillIn: usedP ? [...rooms.filter((n) => n !== P && n.includes(P)).map((name) => ({ kind: 'room', name })), ...programs.filter((n) => n.includes(P)).map((name) => ({ kind: 'program', name })), ...ageGroups.filter((n) => n.includes(P)).map((name) => ({ kind: 'ageGroup', name }))] : [],
        kept: {
            earlierName: Boolean(E) && !usedE,
            earlierPlace: usedP && Boolean(renamedRoom) && renamedRoom.was !== P,
            shared: [em1, em2].some((e) => !usedEmail(e)) || [mo1, mo2].some((m) => longEnough(m) && !usedMobile(m)),
            unknownSender: false, // set as requests are made
            otherForm: false // worked out from the expected texts
        }
    };
    const records = {
        centers: [{ Id: 'c1', Name: 'Birch Test Center', Time_Zone__c: 'America/New_York', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday' }],
        ageGroups: ageGroups.map((n, i) => ({ Id: `g${i}`, Name: n, Children_Per_Teacher__c: 4 })),
        rooms: [...rooms, ...(renamedRoom ? [renamedRoom.was] : [])].map((n, i) => ({ Id: `r${i}`, Name: n, Active__c: true, Child_Count__c: 8 })),
        programs: programs.map((n, i) => ({ Id: `pg${i}`, Name: n, Active__c: true, Place__c: 'Gym', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z', Staff_Needed__c: 1 })),
        specialDays: [{ Id: 's1', Name: 'Field trip', Date__c: '2020-12-09', Closed__c: false, From_Calendar__c: 'Calendar' }],
        teachers: [
            { Id: 'p', Name: E ?? P, Email__c: em1, Mobile__c: mo1, Employee_Number__c: `EMP-${seed}-${run}`, Active__c: false, Role__c: 'Lead' },
            ...others.map((o, i) => ({ Id: o.Id, Name: o.before ?? o.now, Email__c: o.hadEmail ?? o.email, Mobile__c: o.mobile, Employee_Number__c: String(i + 1), Active__c: true, Role__c: 'Lead' }))
        ]
    };
    return { r, facts, records };
}

/** The pieces texts are made of: each { text, after }, `after` being what the erasure must leave of it. */
function pieces(r, f) {
    const upper = r.chance(0.15);
    const cased = (s) => (upper ? s.toUpperCase() : s);
    /** A name written with other spaces and apostrophes now and then, and what it becomes when looked for. */
    const name = (n, used, post = '') => {
        let t = n;
        if (r.chance(0.25)) t = t.replace(' ', r.pick(['  ', '\n', '\u00a0', '\t']));
        if (r.chance(0.3)) t = t.replace(/['\u2019]/g, () => r.pick(["'", '\u2019', '\u2018']));
        t = cased(t);
        const suffix = cased(r.chance(0.2) ? r.pick(["'s", '\u2019s']) : '') + post;
        return { text: t + suffix, after: (used ? FORMER : t) + suffix };
    };
    /** A longer name around P: kept whole when it is someone's or something's (now or before), else P in it goes. */
    const around = (pre, post) => {
        const whole = `${pre}${f.P}${post}`;
        const t = cased(whole);
        const shield = f.theirs.some((s) => same(s, whole));
        return { text: t, after: shield || !f.usedP ? t : cased(pre) + FORMER + cased(post) };
    };
    const stays = (t) => ({ text: t, after: t });
    const address = (e) => {
        const t = r.chance(0.3) ? e.toUpperCase() : e;
        const out = f.usedEmail(e) ? REMOVED : t;
        return r.pick([{ text: t, after: out }, { text: `<${t}>`, after: `<${out}>` }, { text: `${t}.`, after: `${out}.` }]);
    };
    const mobile = (m) => ({ text: m, after: f.usedMobile(m) ? REMOVED : m });
    const digits = (m) => m.replace(/\D/g, '');
    const all = [
        () => name(f.P, f.usedP),
        () => name(f.P, f.usedP),
        () => (f.E ? name(f.E, f.usedE) : stays('hello')),
        () => around('', ' Jones'),
        () => around('', ' Smith'),
        () => around('', ' Brook'),
        () => around('', ' Room'),
        () => around('', ' Hall'),
        () => around('', ' Annex'),
        () => around('Story Hour with ', ''),
        () => around('', "'s Twos"),
        () => stays(cased(`Mary-${f.P}`)),
        () => stays(cased(`${f.P}-Lee`)),
        () => stays(cased(`O'${f.P}`)),
        () => stays(cased(`${f.P}son`)),
        () => stays(f.P.split(' ')[0]),
        () => address(f.em1),
        () => address(f.em2),
        () => stays(`a${f.em1}`),
        () => stays(`${f.em2}.au`),
        () => stays(`x.${f.em1}`),
        () => mobile(f.mo1),
        () => mobile(f.mo2),
        () => stays(`1${f.mo1}`),
        () => stays(`${f.mo2}9`),
        () => stays(digits(f.mo1).split('').join('.')),
        () => stays(r.pick(f.others).now),
        () => stays(r.pick(f.others).email),
        () => stays(r.pick(f.others).mobile),
        () => stays(r.pick(['2020-12-12', '12:12', 'Toddlers 12', 'hello', '-', '42']))
    ];
    return () => r.pick(all)();
}

/**
 * The same center with one or two departments more, moved over, where the person has a job in each (DATA-82): what the run
 * makes at the first must come out as it does with one job, and what each other keeps of them must be gone, whichever they are erased from.
 * u1 opens only the first, and u3 only the one they are erased from (`from`), so nothing it changes reaches the others (DATA-81): their earlier name, addresses and mobiles are known there alone.
 */
function withJobs(records, jobs, name, from) {
    const places = ['c1', 'c2', 'c3'].slice(0, jobs);
    const p = records.teachers[0];
    const more = clone(records);
    for (const list of ['ageGroups', 'rooms', 'programs', 'specialDays', 'teachers']) for (const x of more[list]) x.Center__c = 'c1';
    for (const id of places.slice(1)) {
        more.centers.push({ ...more.centers[0], Id: id, Name: `Department ${id}` });
        more.rooms.push({ Id: `room-${id}`, Name: 'Blue Room', Center__c: id, Active__c: true, Child_Count__c: 8 });
        more.teachers.push({ Id: `p-${id}`, Name: name, Center__c: id, Employee_Number__c: p.Employee_Number__c, Active__c: false, Role__c: 'Lead' });
    }
    const joined = places.map((id, i) => ({ Person: 'new-1', Job: i ? `p-${id}` : 'p', By: 'u1', At: '2020-01-01T10:00:00.000Z', Number: String(i) }));
    const access = {
        zone: 'America/New_York', parts: [{ Id: 'whole', Under: null, Name: 'Whole center' }, ...places.map((Id) => ({ Id, Under: 'whole' }))], users: [{ Id: 'u1', Person: 'Dana', Super: true }, { Id: 'u2', Person: 'Jordan', Super: true }, { Id: 'u3', Person: 'Sam', Super: true }],
        positions: [], letIns: [...places.map((Part, i) => ({ Id: `let-u3-${i}`, User: 'u3', Part, From: '2020-01-01', To: i === from ? null : '2020-01-02' })), { Id: 'let-1', User: 'u1', Part: 'c1', From: '2020-01-01', To: null }, { Id: 'let-2', User: 'u2', Part: 'whole', From: '2020-01-01', To: null }], requests: [], record: []
    };
    return { records: more, saved: { access, joined }, places };
}

/** The changes making the run's history, through the door, then the erasure: of someone with one job, or two or three. */
export function play(make, seed, run, jobs = 1) {
    const { r, facts: f, records: one } = makeRun(seed, run);
    const { records, saved, places } = jobs > 1 ? withJobs(one, jobs, f.P, run % jobs) : { records: one, places: ['c1'] };
    const door = make(clone(records), { me: 'u1', users: { u1: 'Dana', u2: 'Jordan', u3: 'Sam' }, overseers: ['u1'], ...(saved ? { saved: clone(saved) } : {}) });
    const expected = new Map(); // each text written, and what it must become
    const piece = pieces(r, f);
    const say = (list) => {
        const text = list.map((p) => p.text);
        const after = list.map((p) => p.after);
        let t = '';
        let a = '';
        text.forEach((x, i) => {
            const sep = i ? r.pick(SEPARATORS) : '';
            t += sep + x;
            a += sep + after[i];
        });
        if (expected.has(t) && expected.get(t) !== a) throw new Error(`seed ${seed} run ${run}: "${t}" made two ways`);
        expected.set(t, a);
        return t;
    };
    const text = (min = 2, max = 6) => say(Array.from({ length: r.int(min, max) }, piece));
    const nameOf = (n, used) => say([{ text: n, after: used ? FORMER : n }]);
    const go = (label, steps) => {
        const a = door.apply({ seen: door.now(), location: 'c1', label, area: 'Setup', action: 'Changed', steps });
        if (!a.ok) throw new Error(`seed ${seed} run ${run}: "${label}" was refused: ${a.message}`);
        return a;
    };
    const secrets = [`EMP-${seed}-${run}`];
    const owned = new Set(); // `${o} ${id}` of what is the person's (HIST-26)
    const undoable = [];

    // The person's earlier name, address and mobile (HIST-30, HIST-32): their record says E, em1, mo1, then P, em2, mo2.
    if (f.E || f.em1 !== f.em2 || f.mo1 !== f.mo2 || r.chance(0.5)) {
        const was = f.E ?? f.P;
        go(say([{ text: 'Changed ', after: 'Changed ' }, ...[{ text: was, after: (f.E ? f.usedE : f.usedP) ? FORMER : was }]]), [
            { op: 'update', o: 'Kvell_Teacher__c', id: 'p', name: '(the person)', fields: { Name: f.P, Email__c: f.em2, Mobile__c: f.mo2 } }
        ]);
    }
    // Other teachers' own changes: renamed, an address of the person's had for a while (HIST-27, HIST-32); one undoable each.
    for (const o of f.others) {
        if (o.before) undoable.push({ entry: go(`Renamed teacher ${o.Id}`, [{ op: 'update', o: 'Kvell_Teacher__c', id: o.Id, name: `teacher ${o.Id}`, fields: { Name: o.now, ...(o.hadEmail ? { Email__c: o.email } : {}) } }]).entryId, o: 'Kvell_Teacher__c', id: o.Id });
        else if (o.hadEmail) undoable.push({ entry: go(`Changed teacher ${o.Id}`, [{ op: 'update', o: 'Kvell_Teacher__c', id: o.Id, name: `teacher ${o.Id}`, fields: { Email__c: o.email } }]).entryId, o: 'Kvell_Teacher__c', id: o.Id });
    }
    // A room renamed from a name holding theirs (HIST-30, HIST-34), and a room's count.
    if (f.renamedRoom) {
        const id = `r${f.rooms.length}`;
        undoable.push({ entry: go(`Renamed a room to ${f.renamedRoom.now}`, [{ op: 'update', o: 'Kvell_Room__c', id, name: nameOf(f.renamedRoom.was, false), fields: { Name: f.renamedRoom.now } }]).entryId, o: 'Kvell_Room__c', id });
    }
    if (r.chance(0.5)) undoable.push({ entry: go('Changed Toddlers 1', [{ op: 'update', o: 'Kvell_Room__c', id: 'r0', name: 'Toddlers 1', fields: { Child_Count__c: 9 } }]).entryId, o: 'Kvell_Room__c', id: 'r0' });
    // Notes, with names in their label, record name and text.
    for (let i = r.int(1, 4); i > 0; i--) go(text(1, 3), [{ op: 'create', o: 'Kvell_Override__c', ref: 'n', name: text(1, 2), fields: { Room__c: 'r1', Date__c: '2020-01-06', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z', Note__c: text() } }]);
    // Messages, the person's (emptied whole, HIST-26) and another's.
    for (let i = r.int(1, 3); i > 0; i--) {
        const mine = r.chance(0.5);
        const secret = `secret-message-${i}`;
        if (mine) secrets.push(secret);
        const made = go(`Wrote message ${i}`, [{ op: 'create', o: 'Kvell_Message__c', ref: 'm', name: text(1, 2), fields: { Teacher__c: mine ? 'p' : 'o0', Date__c: '2020-01-06', Status__c: r.pick(['Draft', 'Failed', 'Sent']), Channel__c: 'Copy', Subject__c: text(1, 3), Body__c: mine ? `${secret} ${text()}` : text() } }]).ids.m;
        if (mine) owned.add(`Kvell_Message__c ${made}`);
    }
    // Absences, theirs (reason emptied) and another's (reason is listed text).
    for (let i = r.int(1, 2); i > 0; i--) {
        const secret = `secret-reason-${i}`;
        secrets.push(secret);
        owned.add(`Kvell_Absence__c ${go(`Recorded absence ${i}`, [{ op: 'create', o: 'Kvell_Absence__c', ref: 'a', name: text(1, 2), fields: { Teacher__c: 'p', Date__c: `2020-02-0${i}`, Reason__c: secret } }]).ids.a}`);
    }
    go('Recorded another absence', [{ op: 'create', o: 'Kvell_Absence__c', ref: 'a', name: 'An absence', fields: { Teacher__c: 'o0', Date__c: '2020-02-09', Reason__c: text(1, 3) } }]);
    // Requests of every kind (HIST-26, HIST-27, HIST-34).
    const usedAddresses = [f.em1, f.em2].filter(f.usedEmail);
    for (let i = r.int(2, 5); i > 0; i--) {
        let kind = r.pick(['mine', 'given', 'takenBack', 'gone', 'goneNoTeacher', 'goneNoTeacherOther', 'unlinked', 'unlinkedOther', 'others']);
        if ((kind === 'unlinked' || kind === 'goneNoTeacher') && !usedAddresses.length) kind = 'unlinkedOther';
        const theirs = ['mine', 'takenBack', 'gone', 'goneNoTeacher', 'unlinked'].includes(kind);
        const nobody = ['goneNoTeacher', 'goneNoTeacherOther', 'unlinked', 'unlinkedOther'].includes(kind);
        const secret = `secret-request-${i}`;
        if (theirs) secrets.push(secret);
        const from = (() => {
            if (kind === 'unlinked' || kind === 'goneNoTeacher') {
                const a = r.pick(usedAddresses);
                return say(r.pick([[{ text: a, after: REMOVED }], [{ text: `Someone <${a.toUpperCase()}>`, after: `Someone <${REMOVED}>` }]]));
            }
            if (nobody) return say([r.pick([{ text: `a${f.em1}`, after: `a${f.em1}` }, { text: `${f.em2}.au`, after: `${f.em2}.au` }, { text: 'Jean <jean@example.com>', after: 'Jean <jean@example.com>' }, { text: `${f.P} <jean@example.com>`, after: `${f.usedP ? FORMER : f.P} <jean@example.com>` }])]);
            return say([{ text: 'o0@example.com', after: 'o0@example.com' }]);
        })();
        const body = say([{ text: secret, after: secret }, ...Array.from({ length: r.int(1, 4) }, piece)]);
        const teacher = kind === 'mine' || kind === 'given' || kind === 'gone' ? { Teacher__c: 'p' } : kind === 'takenBack' || kind === 'others' ? { Teacher__c: 'o0' } : r.chance(0.3) ? { Teacher__c: null } : {};
        const made = go(`Added request ${i}`, [{ op: 'create', o: 'Kvell_Request__c', ref: 'q', name: 'A request', fields: { Source__c: 'Paste', ...teacher, Status__c: 'Set aside', Start_Date__c: '2020-03-01', End_Date__c: '2020-03-01', From__c: from, Text__c: body } }]).ids.q;
        if (kind === 'given') go('Gave a request to another teacher', [{ op: 'update', o: 'Kvell_Request__c', id: made, name: 'A request', fields: { Teacher__c: 'o0' } }]);
        if (kind === 'takenBack') go('Gave a request to the person', [{ op: 'update', o: 'Kvell_Request__c', id: made, name: 'A request', fields: { Teacher__c: 'p' } }]);
        if (kind.startsWith('gone')) go('Removed a request', [{ op: 'delete', o: 'Kvell_Request__c', id: made, name: 'A request' }]);
        if (theirs) owned.add(`Kvell_Request__c ${made}`);
        if (nobody && !theirs && (expected.get(from) !== from || expected.get(body) !== body)) f.kept.unknownSender = true;
    }
    if (r.chance(0.5)) go('Added an event', [{ op: 'create', o: 'Kvell_Calendar_Event__c', ref: 'ce', name: 'An event', fields: { Name: text(1, 2), First_Day__c: '2020-01-10', Last_Day__c: '2020-01-10' } }]);
    if (r.chance(0.5)) go('Added wording', [{ op: 'create', o: 'Kvell_Message_Template__c', ref: 'mt', name: 'Wording', fields: { Name: text(1, 2), Subject__c: text(1, 2), Body__c: text(), Kind__c: 'Own' } }]);
    if (r.chance(0.5)) go('Changed the center', [{ op: 'update', o: 'Kvell_Center__c', id: 'c1', name: 'Birch Test Center', fields: { Center_Contact__c: text(1, 3) } }]);
    if (r.chance(0.5)) go('Changed a special day', [{ op: 'update', o: 'Kvell_Special_Day__c', id: 's1', name: 'Field trip', fields: { From_Calendar__c: text(1, 2) } }]);

    // What each other department keeps of them, in words only the first one's records and history explain.
    const holds = [f.P, ...(f.E ? [f.E] : []), f.em1, f.em2, ...[f.mo1, f.mo2].filter((m) => m.replace(/\D/g, '').length >= 7)];
    for (const location of places.slice(1)) {
        const steps = [{ op: 'create', o: 'Kvell_Override__c', ref: 'n', name: 'A note', fields: { Room__c: `room-${location}`, Date__c: '2020-01-06', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z', Note__c: holds.join('; ') } }];
        const a = door.apply({ seen: door.now(), location, label: `Wrote of ${f.P}`, area: 'Setup', action: 'Changed', steps }, { by: 'u2' });
        if (!a.ok) throw new Error(`seed ${seed} run ${run}: a note at ${location} was refused: ${a.message}`);
    }

    // The erasure.
    const before = clone({ records: door.records, history: door.history });
    const from = run % jobs;
    const by = from ? (Math.floor(run / jobs) % 2 ? 'u3' : 'u2') : 'u1';
    const answer = door.apply({ erase: from ? `p-${places[from]}` : 'p', name: f.P, seen: door.now(), location: places[from], ...(by === 'u2' ? { jobs: places.map((id, i) => (i ? `p-${id}` : 'p')) } : {}), ...(f.words ? { words: f.words } : {}) }, jobs > 1 ? { by } : {});
    if (!answer.ok) throw new Error(`seed ${seed} run ${run}: the erasure was refused: ${answer.message}`);
    const after = clone({ records: door.records, history: door.history });
    return { f, door, before, after, answer, expected, owned, secrets, undoable, places, from, by, holds };
}

/** HIST-34: the answer the run's facts call for, in the protocol's words. */
function saidFor(f) {
    const said = [`${ERASE_LABEL}.`];
    const own = { teacher: 'teacher', room: 'room', program: 'program', ageGroup: 'age group', ...(f.words ?? {}) };
    if (f.why) said.push(`Their name was left in messages, notes and history lines: ${whySaid(own)[f.why]}.`);
    if (f.stillIn.length) {
        const w = { room: 'room', rooms: 'rooms', program: 'special program', ageGroup: 'age group', ...(f.words ?? {}) };
        const named = f.stillIn.slice(0, 3).map((p) => `the ${w[p.kind]} ${p.name}`);
        if (f.stillIn.length > 3) named.push(`${f.stillIn.length - 3} more`);
        const screens = [...(f.stillIn.some((p) => p.kind !== 'program') ? [w.rooms[0].toUpperCase() + w.rooms.slice(1)] : []), ...(f.stillIn.some((p) => p.kind === 'program') ? ['Calendar'] : [])];
        said.push(`Their name is still in ${and(named)}. Rename ${f.stillIn.length === 1 ? 'it' : 'them'} in ${and(screens)}. ${f.stillIn.length === 1 ? 'Messages and history that mention it keep the old name.' : 'Messages and history that mention them keep the old names.'}`);
    }
    const kept = keptSaid(own).filter(([k]) => f.kept[k]).map(([, words]) => words);
    if (kept.length) said.push(`Some of their details may still be in other text: ${and(kept)}.`);
    return said.join(' ');
}

/** The records and history the erasure must leave, from the copy taken before it and what each text must become. */
function expectedState({ before, expected, owned }) {
    const become = (v) => (typeof v === 'string' && expected.has(v) ? expected.get(v) : v);
    const records = {};
    for (const [list, rows] of Object.entries(before.records)) {
        const o = OBJECT[list];
        records[list] = rows.map((x) => {
            const y = { ...x };
            if (list === 'teachers' && x.Id === 'p') {
                for (const k of PERSON) y[k] = null;
                Object.assign(y, { Name: FORMER, Erased__c: true });
                return y;
            }
            const mine = owned.has(`${o} ${x.Id}`);
            if (mine) for (const k of OWNED[o]) if (k in y) y[k] = null;
            if (mine && o === 'Kvell_Message__c' && y.Status__c !== 'Sent' && y.Status__c !== 'Discarded') y.Status__c = 'Discarded';
            for (const k of LISTED[o] ?? []) if (k in y) y[k] = become(y[k]);
            return y;
        });
    }
    const history = before.history.map((e) => ({
        ...e,
        label: become(e.label),
        from: become(e.from),
        records: e.records.map((x) => {
            const self = x.o === 'Kvell_Teacher__c' && x.id === 'p';
            const mine = !self && owned.has(`${x.o} ${x.id}`);
            const values = (v) => {
                if (!v || typeof v !== 'object') return v;
                const y = { ...v };
                if (self) for (const k of PERSON) if (k in y) y[k] = null;
                if (mine) for (const k of OWNED[x.o]) if (k in y) y[k] = null;
                for (const k of LISTED[x.o] ?? []) if (k in y) y[k] = become(y[k]);
                return y;
            };
            return { ...x, name: self ? FORMER : become(x.name), before: values(x.before), after: values(x.after) };
        })
    }));
    return { records, history };
}

/** Every listed text of a state, live and in the history: what HIST-34 looks at for a mobile written another way. */
function listedTexts({ records, history }) {
    const out = [];
    for (const [list, rows] of Object.entries(records)) for (const x of rows) for (const k of LISTED[OBJECT[list]] ?? []) out.push(x[k]);
    for (const e of history) {
        out.push(e.label, e.from);
        for (const x of e.records) {
            out.push(x.name);
            for (const v of [x.before, x.after]) for (const k of LISTED[x.o] ?? []) out.push(v?.[k]);
        }
    }
    return out.filter((t) => typeof t === 'string');
}

/** A value with its blank fields left out and its keys in order, so a keeper writing null and one leaving the field out read alike. */
const shape = (v) =>
    Array.isArray(v) ? v.map(shape)
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, shape(x)]))
            : v;

/** One department's own part of what is kept: what check reads of the first. */
const partOf = ({ records, history }, place) => ({
    records: Object.fromEntries(Object.entries(records).map(([list, rows]) => [list, rows.filter((x) => (list === 'centers' ? x.Id : x.Center__c ?? 'c1') === place && !String(x.Room__c ?? '').startsWith('room-'))])),
    history: history.filter((e) => e.location === place)
});

/** The faults of a run of two jobs or three: the first department as with one job, and nothing of them kept at the others. */
function checkJobs(result, seed, run) {
    const { f, door, after, answer, places, from, by, holds } = result;
    const wrong = [];
    const where = (s) => wrong.push(`seed ${seed} run ${run}, ${places.length} jobs: ${s}`);
    if ((door.state().joined ?? []).length) where('they are still joined');
    if (!answer.said.startsWith(from ? `${ERASE_LABEL}.` : saidFor({ ...f, kept: { ...f.kept, otherForm: false } }).split(' Some of their details')[0])) where(`the answer said ${JSON.stringify(answer.said)}`);
    // One who opens that department alone is told only what it held itself, which was a name, and that something may be left (HIST-34).
    const alone = saidFor({ why: f.why === 'oneWord' ? f.why : '', stillIn: [], kept: {} });
    if (by === 'u3' && ![alone, `${alone} ${GENERAL}`].includes(answer.said)) where(`someone who opens one department was told ${JSON.stringify(answer.said)}`);
    for (const place of places.slice(1)) {
        const t = after.records.teachers.find((x) => x.Id === `p-${place}`);
        if (t.Name !== FORMER || t.Erased__c !== true || PERSON.slice(1).some((k) => (t[k] ?? null) !== null)) where(`their job at ${place} is ${JSON.stringify(t)}`);
        const kept = JSON.stringify([after.records.overrides.filter((x) => x.Room__c === `room-${place}`), after.history.filter((e) => e.location === place)]);
        for (const text of holds.filter((x) => (x !== f.P && x !== f.E) || x.includes(' '))) if (kept.includes(text)) where(`${text} is still kept at ${place}: ${kept}`);
        if (after.history.filter((e) => e.location === place && e.label === ERASE_LABEL).length !== 1) where(`${place} has not one line of it`);
    }
    return [...wrong, ...check({ ...result, before: partOf(result.before, 'c1'), after: partOf(after, 'c1'), answer: null }, seed, run)];
}

/** The run's faults, in words; none when it holds. */
function check(result, seed, run) {
    const { f, after, answer, door, secrets, undoable, before } = result;
    const wrong = [];
    const where = (s) => wrong.push(`seed ${seed} run ${run}: ${s}`);
    const want = expectedState(result);
    const digits = (s) => String(s).replace(/[^0-9]/g, '');
    const looked = [f.mo1, f.mo2].filter(f.usedMobile).map(digits);
    f.kept.otherForm = listedTexts(want).some((t) => looked.some((m) => digits(t).includes(m)));

    // 1: every record and entry exactly as the pieces say.
    for (const [list, rows] of Object.entries(want.records)) {
        const got = new Map((after.records[list] ?? []).map((x) => [x.Id, x]));
        if ((after.records[list] ?? []).length !== rows.length) where(`${list} went from ${rows.length} to ${(after.records[list] ?? []).length}`);
        for (const x of rows) {
            const y = got.get(x.Id);
            const a = shape(x);
            const b = shape(y ?? {});
            for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) where(`${list} ${x.Id} ${k} is ${JSON.stringify(b[k])}, not ${JSON.stringify(a[k])}`);
        }
    }
    if (after.history.length !== want.history.length + 1) where(`the history went from ${want.history.length} to ${after.history.length} entries`);
    want.history.forEach((e, i) => {
        const a = JSON.stringify(shape(e));
        const b = JSON.stringify(shape(after.history[i]));
        if (a !== b) where(`entry ${e.id} is ${b}, not ${a}`);
    });
    const last = after.history.at(-1);
    if (!last || last.label !== ERASE_LABEL || last.action !== 'Removed' || last.records.length !== 1 || last.records[0].name !== FORMER) where(`the erasure's own entry is ${JSON.stringify(last)}`);
    const all = JSON.stringify(after).toLowerCase();
    for (const s of secrets) if (all.includes(s.toLowerCase())) where(`${s} is still kept`);

    // 2: the answer.
    const said = saidFor(f);
    if (answer && answer.said !== said) where(`the answer said ${JSON.stringify(answer.said)}, not ${JSON.stringify(said)}`);

    // 3: an Undo of another's change still works, and puts back exactly what was there.
    for (const u of [...undoable].reverse()) {
        const was = before.history.find((e) => e.id === u.entry)?.records[0].before ?? {};
        const a = door.apply({ undo: u.entry, location: 'c1' });
        if (!a.ok) {
            where(`Undo of ${u.o} ${u.id} was refused: ${a.message}`);
            continue;
        }
        const list = Object.keys(OBJECT).find((l) => OBJECT[l] === u.o);
        const x = door.records[list].find((y) => y.Id === u.id);
        for (const [k, v] of Object.entries(was)) if (x?.[k] !== v) where(`Undo put ${JSON.stringify(x?.[k])} in ${u.o} ${u.id} ${k}, not ${JSON.stringify(v)}`);
    }
    for (const t of door.records.teachers) if (!/^p($|-)/.test(t.Id) && /\(removed\)|Former teacher/.test(JSON.stringify(t))) where(`teacher ${t.Id} holds ${JSON.stringify(t)}`);
    for (const list of ['rooms', 'programs', 'ageGroups']) for (const x of door.records[list]) if (String(x.Name).includes(FORMER)) where(`${list} ${x.Id} is called ${JSON.stringify(x.Name)}`);
    return wrong;
}

/** Runs `runs` runs of each seed on each keeper asked for; the faults found, in words, and how many runs were made. */
export function eraseFuzz({ seeds = [1, 2, 3], runs = 100, only = null, jobs = 1, rust = process.env.KVELL_FUZZ_RUST !== '0', door = memoryDoor } = {}) {
    const keepers = [['memoryDoor', (records, options) => door(records, options)]];
    if (rust) {
        const wasm = new WebAssembly.Module(fs.readFileSync(path.join(here, '..', 'kvellDoor.wasm')));
        keepers.push(['rust', (records, options) => rustDoor(records, { ...options, wasm })]);
    }
    const wrong = [];
    const made = {};
    for (const [keeper, make] of keepers) {
        made[keeper] = { runs: 0, faulty: 0 };
        for (const seed of seeds) {
            for (let run = 0; run < runs; run++) {
                if (only && (only.seed !== seed || only.run !== run)) continue;
                made[keeper].runs += 1;
                let found;
                try {
                    found = (jobs > 1 ? checkJobs : check)(play(make, seed, run, jobs), seed, run);
                } catch (e) {
                    found = [e.message];
                }
                if (found.length) made[keeper].faulty += 1;
                wrong.push(...found.map((w) => `${keeper}: ${w}`));
            }
        }
    }
    return { made: Object.values(made).reduce((n, k) => n + k.runs, 0), byKeeper: made, wrong };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const arg = (name) => {
        const i = process.argv.indexOf(`--${name}`);
        return i < 0 ? undefined : process.argv[i + 1];
    };
    const seed = arg('seed');
    const only = seed === undefined ? null : { seed: Number(seed), run: Number(arg('run') ?? 0) };
    const seeds = only ? [only.seed] : (arg('seeds') ?? '1,2,3').split(',').map(Number);
    const door = arg('door') ? (await import(pathToFileURL(path.resolve(arg('door'))).href)).memoryDoor : memoryDoor;
    const rust = !process.argv.includes('--no-rust') && process.env.KVELL_FUZZ_RUST !== '0';
    const jobs = Number(arg('jobs') ?? 1);
    const { made, byKeeper, wrong } = eraseFuzz({ seeds, runs: only ? only.run + 1 : Number(arg('runs') ?? 100), only, jobs, rust, door });
    if (only && process.argv.includes('--show')) console.log(JSON.stringify(play(door, only.seed, only.run, jobs).after, null, 1));
    for (const w of wrong.slice(0, Number(arg('show-faults') ?? 40))) console.log(w);
    for (const [keeper, { runs, faulty }] of Object.entries(byKeeper)) console.log(`${keeper}: ${runs} runs, ${faulty} with faults`);
    console.log(`${made} runs, ${wrong.length} faults${wrong.length ? ' (run one again with --seed S --run R --show)' : ''}`);
    process.exitCode = wrong.length ? 1 : 0;
}
