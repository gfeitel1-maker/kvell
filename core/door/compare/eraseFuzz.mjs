/**
 * The erasure's seeded check (T24, HIST-26, HIST-27, HIST-28, HIST-30, HIST-32): made-up centers, from fixed seeds,
 * whose people have names that hold one another ("Kim Sample", "Kim Sample Jones", "Mary-Kim Sample", "Kim Sample-Lee"),
 * rooms such as "Toddlers 1" and "Toddlers 12", addresses and mobiles shared with other teachers now or before, requests
 * given to another teacher since, earlier names, line breaks and the names written in notes and messages. Each run makes
 * the center's history through the door, erases one inactive person with nothing planned, and holds the keeper to:
 *
 *   1. nothing of anyone else changed: every live record and every history entry, compared with a copy taken before,
 *      changed only in the fields the erasure may change (the person's own record and records by field, HIST-26; the
 *      listed text of each kind of record, HIST-30), only where the text held one of the person's names, addresses or
 *      mobiles, with every other person's, room's and program's name still written as often;
 *   2. none of the person's details left where they go: their own fields empty, their reasons, request text, message
 *      text and ID number nowhere at all, and in the listed text no whole name of theirs (one looked for, outside a longer
 *      name holding it), nor an address or mobile of theirs no other teacher has or had;
 *   3. an Undo of another teacher's or a room's earlier change, after the erasure, still works and puts back what was
 *      theirs, never "(removed)" or "Former teacher".
 *
 *   node core/door/compare/eraseFuzz.mjs [--seeds 1,2,3] [--runs 100] [--seed S --run R --show]
 *
 * memoryDoor always; the keeper in Rust as built (core/door/kvellDoor.wasm, through core/door/rustDoor.js) too, unless
 * KVELL_FUZZ_RUST=0 (or --no-rust). The checks are written apart from the keepers' own matching, as plainly as they can be.
 * Every name is invented.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { memoryDoor } from '../memoryDoor.js';
import { rustDoor } from '../rustDoor.js';
import { randomFrom } from '../../engine/compare/centers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FORMER = 'Former teacher';
const clone = (x) => JSON.parse(JSON.stringify(x));

// What an erasure may change, by field (as docs/protocol/history.md says, written here again on purpose).
const PERSON = ['Name', 'Email__c', 'Mobile__c', 'Employee_Number__c', 'Preferred_Channel__c', 'Erased__c'];
const OWNED = { Kvell_Absence__c: ['Reason__c'], Kvell_Request__c: ['Text__c', 'From__c'], Kvell_Message__c: ['Subject__c', 'Body__c', 'Kvell_Text__c', 'Before__c', 'Result__c', 'Status__c'] };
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

// ---------- the checker's own matching, apart from the keepers' ----------

const plain = (s) => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const letter = (ch) => Boolean(ch) && /[\p{L}\p{N}\p{M}]/u.test(ch);
/** Whether text t (already plain) holds s (plain) whole at i. */
function wholeIn(t, s, i) {
    const b = t[i - 1];
    const a = t[i + s.length];
    if (letter(b) || b === '-' || (b === "'" && letter(t[i - 2]))) return false;
    if (letter(a) || a === '-') return false;
    if (a === "'" && letter(t[i + s.length + 1])) return t[i + s.length + 1] === 's' && !letter(t[i + s.length + 2]) && t[i + s.length + 2] !== '-';
    return true;
}
/** The [start, end) of each whole s in t (both plain). */
function spans(t, s) {
    const out = [];
    if (!s) return out;
    for (let i = t.indexOf(s); i >= 0; i = t.indexOf(s, i + 1)) if (wholeIn(t, s, i)) out.push([i, i + s.length]);
    return out;
}
const holdsName = (longer, name) => plain(longer) !== plain(name) && spans(plain(longer), plain(name)).length > 0;
/** Whether `name` is left whole in `text`, outside every shield holding it. */
function nameLeft(text, name, shields) {
    const t = plain(text);
    const guards = shields.filter((s) => holdsName(s, name)).flatMap((s) => spans(t, plain(s)));
    return spans(t, plain(name)).some(([s, e]) => !guards.some(([gs, ge]) => s < ge && e > gs));
}
const addressChar = (ch) => Boolean(ch) && /[\p{L}\p{N}._%+@-]/u.test(ch);
function addressLeft(text, address) {
    const t = String(text).toLowerCase();
    const a = address.toLowerCase();
    for (let i = t.indexOf(a); i >= 0; i = t.indexOf(a, i + 1)) {
        const after = t[i + a.length];
        if (!addressChar(t[i - 1]) && !(after === '.' ? letter(t[i + a.length + 1]) : addressChar(after))) return true;
    }
    return false;
}
function mobileLeft(text, mobile) {
    const t = String(text);
    for (let i = t.indexOf(mobile); i >= 0; i = t.indexOf(mobile, i + 1)) if (!/\d/.test(t[i - 1] ?? '') && !/\d/.test(t[i + mobile.length] ?? '')) return true;
    return false;
}
const count = (text, s) => String(text).split(s).length - 1;

// ---------- a made-up center ----------

const FIRST = ['Kim', 'Ana', 'Zoe'];
const LAST = ['Sample', 'Example', 'O\u2019Neil'];
const OTHER_FIRST = ['Lee', 'Cara', 'Dana', 'Jo'];
const OTHER_LAST = ['Float', 'Test', 'Brook'];

/** One run's center, its changes and what the checker must know of it. */
function makeRun(seed, run) {
    const r = randomFrom(seed * 100003 + run);
    const name = () => `${r.pick(FIRST)} ${r.pick(LAST)}`;
    const other = () => `${r.pick(OTHER_FIRST)} ${r.pick(OTHER_LAST)}`;
    const P = r.chance(0.05) ? r.pick(FIRST) : name(); // now and then one word: never looked for
    const earlier = r.chance(0.6) ? [name()].filter((n) => n !== P) : [];
    const mobile = () => r.pick(['555-0142', '5550199', '(555) 010-7788', '12', '-', 'c', '555 0101']);
    const email = (n) => `${plain(n).replace(/[^a-z]/g, '')}${r.int(1, 9)}@example.com`;
    const person = { Id: 'p', Name: earlier[0] ?? P, Email__c: email(P), Mobile__c: mobile(), Employee_Number__c: `EMP-${seed}-${run}`, Active__c: false, Role__c: 'Lead' };
    const finalEmail = r.chance(0.5) ? person.Email__c : email(P);
    const finalMobile = r.chance(0.5) ? person.Mobile__c : mobile();
    // Others: longer names holding the person's, hyphened ones, unrelated ones, now and then the very same name.
    const shapes = [`${P} Jones`, `Mary-${P}`, `${P}-Lee`, other(), other(), `${P} Smith`];
    const others = [];
    const count0 = r.int(2, 5);
    for (let i = 0; i < count0; i++) {
        const n = r.chance(0.04) ? P : r.pick(shapes);
        others.push({ Id: `o${i}`, Name: n, Email__c: r.chance(0.15) ? finalEmail : `${OTHER_FIRST[i % 4].toLowerCase()}${i}@example.com`, Mobile__c: r.chance(0.15) ? finalMobile : `555-01${10 + i}`, Employee_Number__c: String(i + 1), Active__c: true, Role__c: 'Lead' });
    }
    const roomNames = ['Toddlers 1', 'Toddlers 12', ...(r.chance(0.3) ? [`${P} Room`] : []), ...(r.chance(0.03) ? [P] : [])];
    const programNames = ['Story Hour', ...(r.chance(0.3) ? [`Story Hour with ${P}`] : [])];
    const records = {
        centers: [{ Id: 'c1', Name: 'Birch Test Center', Time_Zone__c: 'America/New_York', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday', Center_Contact__c: `${P}, ${person.Mobile__c}` }],
        ageGroups: [{ Id: 'g1', Name: 'Toddlers', Children_Per_Teacher__c: 4 }],
        rooms: roomNames.map((n, i) => ({ Id: `r${i}`, Name: n, Active__c: true, Child_Count__c: 8 })),
        programs: programNames.map((n, i) => ({ Id: `pg${i}`, Name: n, Active__c: true, Place__c: 'Gym', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z', Staff_Needed__c: 1 })),
        specialDays: [{ Id: 's1', Name: 'Field trip', Date__c: '2020-12-09', Closed__c: false, From_Calendar__c: r.chance(0.5) ? `${P} farewell` : 'Calendar' }],
        teachers: [person, ...others]
    };
    return { r, P, earlier, person, finalEmail, finalMobile, others, records };
}

/** A piece of text with names, addresses, mobiles, dates and line breaks in it. */
function textFrom(r, words) {
    const parts = [];
    for (let i = r.int(2, 7); i > 0; i--) {
        let piece = r.pick(words);
        if (r.chance(0.2)) piece = piece.toUpperCase();
        if (r.chance(0.2)) piece = piece.replace(' ', r.pick(['  ', '\n', '\u00a0']));
        if (r.chance(0.2)) piece = piece.replace(/['\u2019]/g, () => r.pick(["'", '\u2019', '\u2018']));
        if (r.chance(0.2)) piece += "'s";
        parts.push(piece);
    }
    return parts.join(r.pick([' ', ', ', '\n', '. ', ' - ', '; ']));
}

/** The changes making the run's history, through the door, then the erasure; what to check afterwards. */
function play(make, seed, run) {
    const m = makeRun(seed, run);
    const { r, P, person, others } = m;
    const door = make(clone(m.records), { me: 'u1', users: { u1: 'Dana', u2: 'Jordan' }, overseers: ['u1'] });
    const secrets = [person.Employee_Number__c];
    const go = (label, steps) => {
        const a = door.apply({ seen: door.now(), location: 'c1', label, area: 'Setup', action: 'Changed', steps });
        if (!a.ok) throw new Error(`seed ${seed} run ${run}: "${label}" was refused: ${a.message}`);
        return a;
    };
    const allNames = () => [P, ...m.earlier, ...others.map((o) => o.Name), `${P} Jones`, `Mary-${P}`, `${P}-Lee`, 'Toddlers 1', 'Toddlers 12', 'Story Hour', ...door.records.rooms.map((x) => x.Name)];
    const words = () => [...allNames(), person.Email__c, m.finalEmail, `a${m.finalEmail}`, `${m.finalEmail}.au`, person.Mobile__c, m.finalMobile, `1${m.finalMobile}`, '2020-12-12', '12:12', 'hello', 'O\u2019Kim', '-'];
    // The person's earlier name, address and mobile (HIST-30, HIST-32).
    if (person.Name !== P || r.chance(0.5)) go(`Changed ${person.Name}`, [{ op: 'update', o: 'Kvell_Teacher__c', id: 'p', name: person.Name, fields: { Name: P, Email__c: m.finalEmail, Mobile__c: m.finalMobile } }]);
    // Other teachers' own changes: renamed, an address or mobile of the person's had for a while (HIST-27, HIST-32).
    const undoable = [];
    for (const o of others) {
        if (r.chance(0.4)) go(`Changed ${o.Name}`, [{ op: 'update', o: 'Kvell_Teacher__c', id: o.Id, name: o.Name, fields: { Email__c: r.chance(0.5) ? m.finalEmail : person.Email__c, Mobile__c: m.finalMobile } }]);
        if (r.chance(0.6)) {
            const fields = r.chance(0.5) ? { Name: r.pick([`${P} Jones`, `${P} Smith`, `Mary-${P}`, `${o.Name} Brook`]) } : { Email__c: `${o.Id}.new@example.com`, Mobile__c: `555-02${r.int(10, 99)}` };
            undoable.push({ id: go(`Changed ${o.Name}`, [{ op: 'update', o: 'Kvell_Teacher__c', id: o.Id, name: o.Name, fields }]).entryId, teacher: o.Id });
        }
    }
    if (r.chance(0.5)) undoable.push({ id: go('Changed Toddlers 1', [{ op: 'update', o: 'Kvell_Room__c', id: 'r0', name: 'Toddlers 1', fields: { Child_Count__c: 9 } }]).entryId, room: 'r0' });
    // Notes, messages, requests and absences with names in them, the person's own and others'.
    const note = (i) => ({ op: 'create', o: 'Kvell_Override__c', ref: `n${i}`, name: textFrom(r, words()), fields: { Room__c: 'r1', Date__c: '2020-01-06', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z', Note__c: textFrom(r, words()) } });
    for (let i = r.int(1, 4); i > 0; i--) go(textFrom(r, words()), [note(i)]);
    for (let i = r.int(1, 3); i > 0; i--) {
        const mine = r.chance(0.5);
        const secret = `secret-message-${i}`;
        if (mine) secrets.push(secret);
        go(`Wrote a message to ${mine ? P : others[0].Name}`, [{ op: 'create', o: 'Kvell_Message__c', ref: `m${i}`, name: `A message to ${mine ? P : others[0].Name}`, fields: { Teacher__c: mine ? 'p' : others[0].Id, Date__c: '2020-01-06', Status__c: r.pick(['Draft', 'Failed', 'Sent']), Channel__c: 'Copy', Subject__c: textFrom(r, words()), Body__c: `${mine ? secret : ''} ${textFrom(r, words())}` } }]);
    }
    for (let i = r.int(1, 3); i > 0; i--) {
        const secret = `secret-reason-${i}`;
        secrets.push(secret);
        go(`Recorded ${P} out`, [{ op: 'create', o: 'Kvell_Absence__c', ref: `a${i}`, name: `${P} out`, fields: { Teacher__c: 'p', Date__c: `2020-02-0${i}`, Reason__c: secret } }]);
    }
    go(`Recorded ${others[0].Name} out`, [{ op: 'create', o: 'Kvell_Absence__c', ref: 'ax', name: `${others[0].Name} out`, fields: { Teacher__c: others[0].Id, Date__c: '2020-02-09', Reason__c: textFrom(r, words()).slice(0, 80) } }]);
    const requests = [];
    for (let i = r.int(2, 5); i > 0; i--) {
        const kind = r.pick(['mine', 'given', 'gone', 'unlinked', 'unlinkedOther', 'theirs']);
        const from = kind === 'unlinked' ? r.pick([m.finalEmail, `${P} <${m.finalEmail.toUpperCase()}>`, person.Email__c]) : kind === 'unlinkedOther' ? r.pick([`a${m.finalEmail}`, `${m.finalEmail}.au`, 'Jean <jean@example.com>']) : `${others[0].Id}@example.com`;
        const teacher = ['mine', 'given', 'gone'].includes(kind) ? 'p' : kind === 'theirs' ? others[0].Id : null;
        const text = `request-${i} ${textFrom(r, words())}`;
        const made = go('Added a request', [{ op: 'create', o: 'Kvell_Request__c', ref: 'q', name: 'A request', fields: { ...(teacher ? { Teacher__c: teacher } : {}), Status__c: 'Set aside', Start_Date__c: '2020-03-01', End_Date__c: '2020-03-01', From__c: from, Text__c: text } }]).ids.q;
        if (kind === 'given') go('Gave a request to another teacher', [{ op: 'update', o: 'Kvell_Request__c', id: made, name: 'A request', fields: { Teacher__c: others[0].Id } }]);
        if (kind === 'gone') go('Removed a request', [{ op: 'delete', o: 'Kvell_Request__c', id: made, name: 'A request' }]);
        requests.push({ id: made, kind, from });
    }
    if (r.chance(0.5)) go('Added an event', [{ op: 'create', o: 'Kvell_Calendar_Event__c', ref: 'ce', name: `${P}'s farewell`, fields: { Name: `${P}'s farewell`, First_Day__c: '2020-01-10', Last_Day__c: '2020-01-10' } }]);
    if (r.chance(0.5)) go('Added wording', [{ op: 'create', o: 'Kvell_Message_Template__c', ref: 'mt', name: `About ${P}`, fields: { Name: `About ${P}`, Subject__c: textFrom(r, words()), Body__c: textFrom(r, words()), Kind__c: 'Own' } }]);

    // The erasure.
    const before = clone({ records: door.records, history: door.history });
    const answer = door.apply({ erase: 'p', name: P, seen: door.now(), location: 'c1' });
    if (!answer.ok) throw new Error(`seed ${seed} run ${run}: the erasure was refused: ${answer.message}`);
    const after = clone({ records: door.records, history: door.history });
    return { m, door, before, after, answer, secrets, requests, undoable };
}

/** What the checker knows of the person and the others, from the records and history before the erasure. */
function known({ before }) {
    const entries = before.history;
    const heldOf = (id, field, now) => [now, ...entries.flatMap((e) => e.records.filter((x) => x.o === 'Kvell_Teacher__c' && x.id === id).flatMap((x) => [x.before?.[field], x.after?.[field]]))].filter((v) => typeof v === 'string' && v.trim());
    const others = before.records.teachers.filter((t) => t.Id !== 'p');
    const otherNames = others.flatMap((t) => heldOf(t.Id, 'Name', t.Name));
    const places = [...before.records.rooms, ...before.records.programs, ...before.records.ageGroups].map((x) => x.Name);
    const theirs = [...otherNames, ...places];
    const person = before.records.teachers.find((t) => t.Id === 'p');
    const names = [...new Set(heldOf('p', 'Name', person.Name))].filter((n) => plain(n).split(' ').length > 1 && !theirs.some((o) => plain(o) === plain(n)));
    const otherAddresses = new Set(others.flatMap((t) => heldOf(t.Id, 'Email__c', t.Email__c)).map((a) => a.trim().toLowerCase()));
    const addresses = [...new Set(heldOf('p', 'Email__c', person.Email__c).map((a) => a.trim()))].filter((a) => !otherAddresses.has(a.toLowerCase()));
    const otherMobiles = new Set(others.flatMap((t) => heldOf(t.Id, 'Mobile__c', t.Mobile__c)).map((x) => x.trim()));
    const mobiles = [...new Set(heldOf('p', 'Mobile__c', person.Mobile__c).map((x) => x.trim()))].filter((x) => (x.match(/\d/g) ?? []).length >= 7 && !otherMobiles.has(x));
    const allPersonStrings = [...heldOf('p', 'Name', person.Name), ...heldOf('p', 'Email__c', person.Email__c), ...heldOf('p', 'Mobile__c', person.Mobile__c)];
    // The names that must stay written as often: every other's, but one a name of theirs holds ("Ana" in "Ana Sample").
    const keep = [...new Set(theirs)].filter((t) => t && !names.some((n) => plain(n) === plain(t) || holdsName(n, t)));
    return { names, addresses, mobiles, shields: theirs, keep, allPersonStrings };
}

/** Whether a listed text's change could only be the person's details written over. */
function fairChange(was, now, k) {
    if (typeof was !== 'string' || typeof now !== 'string') return false;
    const lower = plain(was);
    if (!k.allPersonStrings.some((s) => lower.includes(plain(s)))) return false;
    // What is left of the new text, between the words written in, stands in the old text in the same order.
    let at = 0;
    for (const piece of now.split(/Former teacher|\(removed\)/)) {
        const i = was.indexOf(piece, at);
        if (i < 0) return false;
        at = i + piece.length;
    }
    // Every other person's, room's and program's name is written as often as before.
    return k.keep.every((n) => count(now, n) === count(was, n));
}

/** The run's faults, in words; none when it holds. */
function check(result, seed, run) {
    const { before, after, door, secrets, undoable } = result;
    const k = known(result);
    const wrong = [];
    const where = (s) => wrong.push(`seed ${seed} run ${run}: ${s}`);
    const own = (o, r) => r.Teacher__c === 'p' || (o === 'Kvell_Request__c' && !r.Teacher__c && k.addresses.some((a) => a.toLowerCase() === (/<([^<>]*)>/.exec(r.From__c ?? '')?.[1] ?? r.From__c ?? '').trim().toLowerCase()));
    // 1 and 2: the live records.
    for (const [list, o] of Object.entries(OBJECT)) {
        const was = new Map((before.records[list] ?? []).map((x) => [x.Id, x]));
        for (const x of after.records[list] ?? []) {
            const old = was.get(x.Id);
            if (!old) {
                where(`${list} ${x.Id} appeared`);
                continue;
            }
            const self = list === 'teachers' && x.Id === 'p';
            const mine = !self && OWNED[o] && own(o, old);
            for (const f of new Set([...Object.keys(old), ...Object.keys(x)])) {
                if (JSON.stringify(old[f]) === JSON.stringify(x[f])) continue;
                if (self && PERSON.includes(f)) continue;
                if (mine && OWNED[o].includes(f) && (x[f] === null || (f === 'Status__c' && x[f] === 'Discarded'))) continue;
                if ((LISTED[o] ?? []).includes(f) && fairChange(old[f], x[f], k)) continue;
                where(`${list} ${x.Id} ${f} changed from ${JSON.stringify(old[f])} to ${JSON.stringify(x[f])}`);
            }
            if (self && (x.Name !== FORMER || PERSON.slice(1, 5).some((f) => x[f] != null) || x.Erased__c !== true)) where('the person still has details');
            if (mine) for (const f of OWNED[o]) if (f !== 'Status__c' && x[f] != null) where(`${list} ${x.Id} ${f} of theirs is still ${JSON.stringify(x[f])}`);
            if (mine && o === 'Kvell_Message__c' && !['Sent', 'Discarded'].includes(x.Status__c)) where(`${list} ${x.Id} of theirs still waits to be sent`);
            if (list === 'teachers' && !self && JSON.stringify(old) !== JSON.stringify(x)) where(`teacher ${x.Id} changed`);
            for (const f of LISTED[o] ?? []) left(x[f], `${list} ${x.Id} ${f}`);
        }
    }
    // 1 and 2: the history, entry by entry.
    function left(text, what) {
        if (typeof text !== 'string') return;
        for (const n of k.names) if (nameLeft(text, n, k.shields)) where(`${what} still names ${JSON.stringify(n)}: ${JSON.stringify(text)}`);
        for (const a of k.addresses) if (addressLeft(text, a)) where(`${what} still holds ${a}: ${JSON.stringify(text)}`);
        for (const x of k.mobiles) if (mobileLeft(text, x)) where(`${what} still holds ${x}: ${JSON.stringify(text)}`);
    }
    const liveOwner = new Map(Object.entries(OBJECT).flatMap(([list, o]) => (before.records[list] ?? []).map((x) => [`${o} ${x.Id}`, own(o, x)])));
    const gone = new Map();
    for (const e of before.history) {
        for (const x of e.records) {
            const v = x.after && 'Teacher__c' in x.after ? x.after : x.before && 'Teacher__c' in x.before ? x.before : null;
            if (v && !liveOwner.has(`${x.o} ${x.id}`)) gone.set(`${x.o} ${x.id}`, v.Teacher__c === 'p' || own(x.o, { ...x.before, ...x.after }));
        }
    }
    const ownsRecord = (x) => (liveOwner.has(`${x.o} ${x.id}`) ? liveOwner.get(`${x.o} ${x.id}`) : gone.get(`${x.o} ${x.id}`) ?? false);
    if (after.history.length !== before.history.length + 1) where(`the history went from ${before.history.length} to ${after.history.length} entries`);
    before.history.forEach((e, i) => {
        const n = after.history[i];
        for (const key of Object.keys(e)) {
            if (key === 'label' || key === 'from' || key === 'records') continue;
            if (JSON.stringify(e[key]) !== JSON.stringify(n[key])) where(`entry ${e.id} ${key} changed`);
        }
        for (const key of ['label', 'from']) {
            if (e[key] !== n[key] && !fairChange(e[key], n[key], k)) where(`entry ${e.id} ${key} changed from ${JSON.stringify(e[key])} to ${JSON.stringify(n[key])}`);
            left(n[key], `entry ${e.id} ${key}`);
        }
        e.records.forEach((x, j) => {
            const y = n.records[j];
            const self = x.o === 'Kvell_Teacher__c' && x.id === 'p';
            const mine = !self && OWNED[x.o] && ownsRecord(x);
            for (const key of ['o', 'id', 'op']) if (x[key] !== y[key]) where(`entry ${e.id} record ${j} ${key} changed`);
            if (!self && x.name !== y.name && !fairChange(x.name, y.name, k)) where(`entry ${e.id} record name changed from ${JSON.stringify(x.name)} to ${JSON.stringify(y.name)}`);
            if (self && y.name !== FORMER) where(`entry ${e.id} still names the person's record ${JSON.stringify(y.name)}`);
            if (!self) left(y.name, `entry ${e.id} record name`);
            for (const side of ['before', 'after']) {
                const a = x[side] ?? {};
                const b = y[side] ?? {};
                if (JSON.stringify(Object.keys(a)) !== JSON.stringify(Object.keys(b))) where(`entry ${e.id} ${side} fields changed`);
                for (const f of Object.keys(a)) {
                    if (JSON.stringify(a[f]) === JSON.stringify(b[f])) continue;
                    if (self && PERSON.includes(f) && b[f] === null) continue;
                    if (mine && OWNED[x.o].includes(f) && b[f] === null) continue;
                    if ((LISTED[x.o] ?? []).includes(f) && fairChange(a[f], b[f], k)) continue;
                    where(`entry ${e.id} ${x.o} ${side} ${f} changed from ${JSON.stringify(a[f])} to ${JSON.stringify(b[f])}`);
                }
                if (self) for (const f of PERSON) if (b[f] != null && f !== 'Erased__c') where(`entry ${e.id} still holds the person's ${f}`);
                if (mine) for (const f of OWNED[x.o]) if (f !== 'Status__c' && b[f] != null) where(`entry ${e.id} still holds their ${f}`);
                for (const f of LISTED[x.o] ?? []) left(b[f], `entry ${e.id} ${side} ${f}`);
            }
        });
    });
    // 2: what was theirs alone is nowhere at all.
    const all = JSON.stringify(after).toLowerCase();
    for (const s of secrets) if (all.includes(s.toLowerCase())) where(`${s} is still kept`);
    // 3: an Undo of another's change still works, and puts back their own.
    for (const u of undoable.reverse()) {
        const entry = after.history.find((e) => e.id === u.id);
        const a = door.apply({ undo: u.id, location: 'c1' });
        if (!a.ok) {
            where(`Undo of ${JSON.stringify(entry?.label)} was refused: ${a.message}`);
            continue;
        }
        if (u.teacher) {
            const t = door.records.teachers.find((x) => x.Id === u.teacher);
            for (const [f, v] of Object.entries(entry.records[0].before)) if (t[f] !== v) where(`Undo put ${JSON.stringify(t[f])} in ${u.teacher} ${f}, not ${JSON.stringify(v)}`);
        }
    }
    for (const t of door.records.teachers) if (t.Id !== 'p' && JSON.stringify(t).match(/\(removed\)|Former teacher/)) where(`teacher ${t.Id} holds ${JSON.stringify(t)}`);
    return wrong;
}

/** Runs `runs` runs of each seed on each keeper asked for; the faults found, in words, and how many runs were made. */
export function eraseFuzz({ seeds = [1, 2, 3], runs = 100, only = null, rust = process.env.KVELL_FUZZ_RUST !== '0' } = {}) {
    const keepers = [['memoryDoor', (records, options) => memoryDoor(records, options)]];
    if (rust) {
        const wasm = new WebAssembly.Module(fs.readFileSync(path.join(here, '..', 'kvellDoor.wasm')));
        keepers.push(['rust', (records, options) => rustDoor(records, { ...options, wasm })]);
    }
    const wrong = [];
    let made = 0;
    for (const [keeper, make] of keepers) {
        for (const seed of seeds) {
            for (let run = 0; run < runs; run++) {
                if (only && (only.seed !== seed || only.run !== run)) continue;
                made += 1;
                try {
                    const result = play(make, seed, run);
                    wrong.push(...check(result, seed, run).map((w) => `${keeper}: ${w}`));
                } catch (e) {
                    wrong.push(`${keeper}: ${e.message}`);
                }
            }
        }
    }
    return { made, wrong };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const arg = (name) => {
        const i = process.argv.indexOf(`--${name}`);
        return i < 0 ? undefined : process.argv[i + 1];
    };
    const seed = arg('seed');
    const only = seed === undefined ? null : { seed: Number(seed), run: Number(arg('run') ?? 0) };
    const seeds = only ? [only.seed] : (arg('seeds') ?? '1,2,3').split(',').map(Number);
    const { made, wrong } = eraseFuzz({ seeds, runs: only ? only.run + 1 : Number(arg('runs') ?? 100), only, rust: !process.argv.includes('--no-rust') && process.env.KVELL_FUZZ_RUST !== '0' });
    if (only && process.argv.includes('--show')) console.log(JSON.stringify(play(memoryDoor, only.seed, only.run).after, null, 1));
    for (const w of wrong.slice(0, 40)) console.log(w);
    console.log(`${made} runs, ${wrong.length} faults${wrong.length ? ' (run one again with --seed S --run R --show)' : ''}`);
    process.exitCode = wrong.length ? 1 : 0;
}
