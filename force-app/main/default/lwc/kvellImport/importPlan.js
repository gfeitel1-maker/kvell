/**
 * What an import from a spreadsheet would do (docs/protocol/import.md, D24, D44, D94). Plain
 * JavaScript with no Salesforce import, so the Windows version can reuse it.
 *
 * planImport reads the sheets kvellSheets read (Age groups, Rooms, Teachers, Usual week), matches
 * each row to what Kvell holds by name, and says per sheet what it will add, change and leave as it
 * is, with problems in words per row, and the questions it must ask rather than guess. Nothing is
 * removed: what the file leaves out stays, and a blank cell never clears what Kvell holds. The
 * answers given (by question id) are used for the rest of this import.
 *
 * phaseChanges and phaseOutcome turn the plan into saves, in order (age groups, rooms with their age
 * groups, teachers, usual blocks), each found again by name in the records reloaded after the one
 * before, since a new record's id is only known once it is saved.
 */
import { word, Word } from 'c/kvellWords';

export const PHASES = ['ageGroups', 'rooms', 'teachers', 'blocks'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const EMAIL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
const byName = new Intl.Collator('en', { numeric: true }).compare;

/** Header and alias text, compared without case or punctuation. */
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** A record's name, compared without case or extra spaces. */
const nameKey = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const cellText = (v) => (v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v).trim());
const quoted = (s) => `"${s}"`;

/** ["a", "b", "c"] as "a, b and c". */
const andList = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '');

/** "07:30" as "7:30 AM". */
export function clock(time) {
    const [h, m] = time.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * The sheets Kvell reads, in the center's words: their names, columns and the template's example row.
 *
 * A column that fills a record's field says how, so one row loop (planRecords) reads every sheet:
 * `field`; `read(cell, ask)`, the value, or null when it can't be read (`ask(id, text, choices)`
 * asks a question and gives its answer, if any); `bad(text)`, the problem when it can't be read
 * (the row is left out, or only the value when `note`); `said(was, now)`, a change in words;
 * `heldAs`, the value when Kvell holds none; `fresh`, a new record's value when the cell is blank;
 * `needed(name)`, the problem when a new record has no value.
 */
function sheetDefinitions(words) {
    const w = (k) => word(k, words);
    const W = (k) => Word(k, words);
    const yesOrNo = (label) => ({ read: yesNo, bad: (t) => `"${t}" in ${label} isn't yes or no.` });
    /** "role from lead to float"; "email from none to ana@example.org". */
    const fromTo = (label, show = (v) => v) => (was, now) => `${label} from ${was === undefined || was === '' ? 'none' : show(was)} to ${show(now)}`;
    const roles = {
        lead: [w('lead'), 'lead', 'lead teacher', 'head teacher', 'teacher'],
        assistant: [w('assistant'), 'assistant', 'assistant teacher', 'aide'],
        float: [w('float'), 'float', 'floater', 'floating'],
        substitute: [w('substitute'), 'substitute', 'substitute teacher', 'sub', 'supply', 'supply teacher', 'on call']
    };
    /** A role from the file ("Lead", "Asst", "Sub"): 'lead', 'assistant', 'float' or 'substitute', or a question. */
    const roleOf = (cell, ask) => {
        const t = cellText(cell);
        const found = Object.keys(roles).find((k) => roles[k].some((a) => nameKey(a) === nameKey(t)));
        return found ?? ask(`role:${nameKey(t)}`, `What role is "${t}"?`, Object.keys(roles).map((k) => ({ value: k, label: W(k) })));
    };
    const displayOrder = (v) => {
        const n = wholeNumber(v, 0);
        return n !== null && n <= 9999 ? n : null;
    };
    const email = (v) => (EMAIL.test(cellText(v)) && cellText(v).length <= 80 ? cellText(v) : null);
    return {
        ageGroups: {
            title: W('ageGroups'),
            names: [w('ageGroups'), 'age groups', w('ageGroup'), 'age group', 'ratios'],
            columns: [
                { key: 'name', header: W('ageGroup'), aliases: [w('ageGroup'), 'age group', 'name', 'group'], required: true, width: 22 },
                {
                    key: 'children',
                    header: `Children per ${w('teacher')}`,
                    aliases: [`children per ${w('teacher')}`, 'children per teacher', 'children per adult', w('ratio'), 'ratio'],
                    required: true,
                    width: 22,
                    field: 'childrenPerTeacher',
                    read: ratio,
                    bad: (t) => `"${t}" isn't a number of children per ${w('teacher')}. Write a whole number of 1 or more, such as 4 or 1:4.`,
                    said: (was, now) => `children per ${w('teacher')} from ${was ?? 'none'} to ${now}`,
                    needed: (name) => `"${name}" has no children per ${w('teacher')}, so Kvell can't add it.`
                },
                {
                    key: 'nap',
                    header: `Children per ${w('teacher')} at ${w('nap')}`,
                    aliases: [`children per ${w('teacher')} at ${w('nap')}`, 'children per teacher at nap', `${w('nap')} ${w('ratio')}`, 'nap ratio'],
                    width: 30,
                    field: 'napChildrenPerTeacher',
                    read: ratio,
                    fresh: null,
                    bad: (t) => `"${t}" isn't a number of children per ${w('teacher')} at ${w('nap')}. Write a whole number of 1 or more, or leave it blank for the same as usual.`,
                    said: (was, now) => `at ${w('nap')} from ${was ?? 'the same'} to ${now}`
                }
            ],
            example: ['Toddlers (example)', 4, 8]
        },
        rooms: {
            title: W('rooms'),
            names: [w('rooms'), 'rooms', w('room'), 'room', 'classrooms'],
            columns: [
                { key: 'name', header: W('room'), aliases: [w('room'), 'room', 'classroom', 'name'], required: true, width: 22 },
                { key: 'groups', header: W('ageGroups'), aliases: [w('ageGroups'), w('ageGroup'), 'age groups', 'age group', 'ages'], width: 26 },
                {
                    key: 'children',
                    header: 'Children',
                    aliases: ['children', 'child count', 'number of children', 'kids', 'enrollment', 'capacity'],
                    required: true,
                    width: 12,
                    field: 'childCount',
                    read: (v) => wholeNumber(v, 0),
                    bad: (t) => `"${t}" isn't a number of children. Write a whole number of 0 or more.`,
                    said: (was, now) => `children from ${was ?? 'none'} to ${now}`,
                    needed: (name) => `"${name}" has no number of children, so Kvell can't add it.`
                },
                // The nap's two times are read together (planRooms).
                { key: 'napStart', header: `${W('nap')} starts`, aliases: [`${w('nap')} starts`, `${w('nap')} start`, 'nap starts', 'nap start', 'nap from'], width: 14 },
                { key: 'napEnd', header: `${W('nap')} ends`, aliases: [`${w('nap')} ends`, `${w('nap')} end`, 'nap ends', 'nap end', 'nap until', 'nap to'], width: 14 },
                {
                    key: 'order',
                    header: 'Order on screens',
                    aliases: ['order on screens', 'display order', 'order', 'sort'],
                    width: 18,
                    field: 'displayOrder',
                    read: displayOrder,
                    bad: (t) => `"${t}" isn't an order on screens. Write a whole number from 0 to 9999, or leave it blank.`,
                    said: (was, now) => `order on screens from ${was ?? 'none'} to ${now}`
                },
                { key: 'active', header: 'Active', aliases: ['active', 'in use'], width: 10, field: 'active', ...yesOrNo('Active'), heldAs: true, fresh: true, said: (was, now) => (now ? 'back in use' : 'no longer in use') }
            ],
            example: ['Toddlers 1 (example)', 'Toddlers (example)', 8, { time: '12:30' }, { time: '14:30' }, 1, 'yes']
        },
        teachers: {
            title: W('teachers'),
            names: [w('teachers'), 'teachers', w('teacher'), 'teacher', 'staff'],
            columns: [
                { key: 'name', header: 'Name', aliases: ['name', `${w('teacher')} name`, 'teacher name', 'full name', w('teacher'), 'teacher', 'staff'], required: true, width: 24 },
                {
                    key: 'role',
                    header: 'Role',
                    aliases: ['role', 'position', 'title'],
                    width: 14,
                    field: 'role',
                    read: roleOf,
                    said: fromTo('role', (v) => w(v)),
                    needed: (name) => `"${name}" has no role, so Kvell can't add them. Write ${w('lead')}, ${w('assistant')}, ${w('float')} or ${w('substitute')}.`
                },
                {
                    key: 'qualified',
                    header: `Qualified as ${w('lead')}`,
                    aliases: [`qualified as ${w('lead')}`, 'qualified as lead', 'qualified', 'lead qualified'],
                    width: 20,
                    field: 'qualifiedLead',
                    ...yesOrNo(`Qualified as ${w('lead')}`),
                    heldAs: false,
                    fresh: false,
                    said: fromTo(`qualified as ${w('lead')}`, (v) => (v ? 'yes' : 'no'))
                },
                {
                    key: 'email',
                    header: 'Email',
                    aliases: ['email', 'email address', 'e mail'],
                    width: 28,
                    field: 'email',
                    read: email,
                    note: true,
                    bad: (t) => `"${t}" isn't an email address Kvell can use, so it was left out`,
                    said: fromTo('email')
                },
                {
                    key: 'mobile',
                    header: 'Mobile',
                    aliases: ['mobile', 'mobile phone', 'cell', 'cell phone', 'phone', 'text'],
                    width: 16,
                    field: 'mobile',
                    read: (v) => (cellText(v).length <= 40 ? cellText(v) : null),
                    note: true,
                    bad: () => 'the mobile number is longer than 40 characters, so it was left out',
                    said: fromTo('mobile')
                },
                { key: 'active', header: 'Active', aliases: ['active', 'current'], width: 10, field: 'active', ...yesOrNo('Active'), heldAs: true, fresh: true, said: fromTo('active', (v) => (v === false ? 'no' : 'yes')) }
            ],
            example: ['Ana Example (example)', w('lead'), 'yes', 'ana@example.org', '555-0100', 'yes'],
            // A substitute is called in to cover, so the Usual week sheet has no row for them (TEACH-50, IMPORT-31).
            more: [['Sam Example (example)', w('substitute'), 'no', 'sam@example.org', '555-0101', 'yes']]
        },
        usualWeek: {
            title: 'Usual week',
            names: ['usual week', w('usualSchedule'), 'usual schedule', 'usual schedules', 'schedule', 'schedules', 'week'],
            columns: [
                { key: 'teacher', header: W('teacher'), aliases: [w('teacher'), 'teacher', 'name', 'staff'], required: true, width: 24 },
                { key: 'days', header: 'Days', aliases: ['days', 'day', 'weekday', 'weekdays'], required: true, width: 18 },
                { key: 'kind', header: 'What', aliases: ['what', 'kind', 'type', 'activity'], width: 16 },
                { key: 'room', header: W('room'), aliases: [w('room'), 'room', 'classroom', 'where'], width: 22 },
                { key: 'start', header: 'Starts', aliases: ['starts', 'start', 'start time', 'from', 'begins', 'in', 'time in'], required: true, width: 12 },
                { key: 'end', header: 'Ends', aliases: ['ends', 'end', 'end time', 'until', 'to', 'out', 'time out'], required: true, width: 12 }
            ],
            example: ['Ana Example (example)', 'Monday to Friday', w('room'), 'Toddlers 1 (example)', { time: '07:30' }, { time: '15:30' }]
        }
    };
}

/** The template workbook's sheets, for kvellSheets.writeWorkbook: each with its column names and one example row. */
export function templateSheets(words) {
    return Object.values(sheetDefinitions(words)).map((d) => ({ name: d.title, columns: d.columns, rows: [d.example, ...(d.more ?? [])] }));
}

// ---------- finding a sheet's kind and its header row ----------

/** How well a header names a column: 3 the same words, 2 holding them, 0 not. */
function headerScore(header, alias) {
    const h = norm(header);
    const a = norm(alias);
    if (!h || !a) return 0;
    if (h === a) return 3;
    return ` ${h} `.includes(` ${a} `) ? 2 : 0;
}

/** Columns matched to headers, best matches first: { key: column index }. */
function matchColumns(headers, columns) {
    const pairs = [];
    headers.forEach((h, col) => {
        for (const c of columns) {
            const best = Math.max(0, ...c.aliases.map((a) => headerScore(h, a) * 100 + norm(a).length));
            if (best >= 200) pairs.push({ col, key: c.key, score: best });
        }
    });
    pairs.sort((a, b) => b.score - a.score || a.col - b.col);
    const map = {};
    const used = new Set();
    let score = 0;
    for (const p of pairs) {
        if (p.key in map || used.has(p.col)) continue;
        map[p.key] = p.col;
        used.add(p.col);
        score += p.score;
    }
    return { map, score };
}

/**
 * The header row (one row, or two when a merged heading sits over the column names) that best
 * names a kind's columns, in the first ten rows: { headerRow (0-based), map, score, missing }.
 */
function findHeader(rows, def) {
    let best = null;
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
        const tries = [rows[r] ?? []];
        if (r > 0) {
            const width = Math.max(rows[r - 1]?.length ?? 0, rows[r]?.length ?? 0);
            tries.push(Array.from({ length: width }, (x, c) => [rows[r - 1]?.[c], rows[r]?.[c]].map(cellText).filter(Boolean).join(' ')));
        }
        for (const headers of tries) {
            const { map, score } = matchColumns(headers.map(cellText), def.columns);
            if (!best || score > best.score) best = { headerRow: r, map, score };
        }
    }
    if (!best || best.score === 0) return null;
    best.missing = def.columns.filter((c) => c.required && !(c.key in best.map));
    return best;
}

/** Which kind a sheet is: by its name, otherwise by its column names. */
function identify(sheet, defs) {
    const name = norm(sheet.name);
    const byTitle = Object.entries(defs).find(([, d]) => d.names.some((n) => norm(n) === name));
    if (byTitle) return { kind: byTitle[0], ...(findHeader(sheet.rows, byTitle[1]) ?? { headerRow: 0, map: {}, score: 0, missing: byTitle[1].columns.filter((c) => c.required) }) };
    let best = null;
    for (const [kind, d] of Object.entries(defs)) {
        const h = findHeader(sheet.rows, d);
        if (h && !h.missing.length && (!best || h.score > best.score)) best = { kind, ...h };
    }
    return best;
}

// ---------- reading values ----------

function wholeNumber(v, min) {
    const t = cellText(v);
    if (!/^\d+(\.0+)?$/.test(t)) return null;
    const n = Number(t);
    return n >= min ? n : null;
}

/** Children per teacher: 4, "4", "1:4", "1 to 4" or "1/4". */
function ratio(v) {
    const t = cellText(v).toLowerCase();
    const m = /^(?:1\s*(?::|to|\/)\s*)?(\d+)$/.exec(t);
    return m && Number(m[1]) >= 1 ? Number(m[1]) : null;
}

function yesNo(v) {
    const t = cellText(v).toLowerCase();
    if (!t) return undefined;
    if (['yes', 'y', 'true', 'x', '1', 'active'].includes(t)) return true;
    if (['no', 'n', 'false', '0', 'inactive'].includes(t)) return false;
    return null;
}

/** Days written as "Monday", "Mon", "Mon-Fri", "Monday to Friday", "Mon, Wed" or "weekdays": [1..7], or null. */
function weekdaysOf(v) {
    const t = cellText(v).toLowerCase();
    if (!t) return null;
    if (/^(weekdays|every weekday|mon(day)?\s*(-|–|to|through|thru)\s*fri(day)?)$/.test(t)) return [1, 2, 3, 4, 5];
    const day = (s) => {
        const x = s.trim().replace(/\.$/, '');
        if (x.length < 2) return null;
        const i = WEEKDAYS.findIndex((d) => d.toLowerCase().startsWith(x) || (x.length >= 3 && x.startsWith(d.toLowerCase().slice(0, 3))));
        return i < 0 ? null : i + 1;
    };
    const out = new Set();
    for (const part of t.split(/\s*(?:,|;|&|\/|\band\b)\s*/).filter(Boolean)) {
        const range = part.split(/\s*(?:-|–|\bto\b|\bthrough\b|\bthru\b)\s*/);
        if (range.length === 2) {
            const [a, b] = range.map(day);
            if (!a || !b || b < a) return null;
            for (let d = a; d <= b; d++) out.add(d);
        } else {
            const d = day(part);
            if (!d) return null;
            out.add(d);
        }
    }
    return [...out].sort((a, b) => a - b);
}

/**
 * A time from a cell: { time: "HH:MM" }, { ask: { am, pm } } when it could be morning or evening,
 * or { bad: true }. `twelveHour`: the sheet writes AM and PM elsewhere, so a time without them is
 * a question rather than read as 24-hour.
 */
export function readTime(v, twelveHour) {
    if (typeof v === 'number') {
        if (v >= 0 && v < 1) {
            const minutes = Math.round(v * 1440) % 1440;
            return { time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}` };
        }
    }
    const t = cellText(v).toLowerCase().replace(/\s+/g, ' ');
    if (t === 'noon') return { time: '12:00' };
    const m = /^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})? ?(a|p|am|pm|a\.m\.|p\.m\.)?$/.exec(t);
    if (!m) return { bad: true };
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (min > 59) return { bad: true };
    const fmt = (hh) => `${String(hh).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    if (m[3]) {
        if (h < 1 || h > 12) return { bad: true };
        const pm = m[3].startsWith('p');
        h = (h % 12) + (pm ? 12 : 0);
        return { time: fmt(h) };
    }
    if (h > 23) return { bad: true };
    // Two digits for the hour ("07:30", "11:30", "17:00", as Excel's own times read) or 0:00 is a
    // 24-hour time; only 1 to 9 written with one digit can be morning or evening.
    if (m[1].length === 2 || h === 0) return { time: fmt(h) };
    // In a sheet that writes AM and PM, a time without them is a question; so is 1:00 to 5:59
    // anywhere, since no center opens then and the afternoon is likelier.
    if (twelveHour || h <= 5) return { ask: { am: fmt(h % 12), pm: fmt((h % 12) + 12) } };
    return { time: fmt(h) };
}

const minutesOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const offMark = (t) => minutesOf(t) % 5 !== 0;

// ---------- the plan ----------

/**
 * files: [{ fileName, sheets: [{ name, rows }] }] from kvellSheets. data: the records Kvell holds
 * (the rules input). answers: { questionId: value } given so far in this import.
 */
export function planImport({ files, data, today, words, answers = {} }) {
    const defs = sheetDefinitions(words);
    const w = (k) => word(k, words);
    const plan = {
        sections: [],
        ignored: [],
        questions: [],
        steps: { ageGroups: [], rooms: [], teachers: [], blocks: [], ends: [] },
        before: {
            ageGroups: new Set((data?.ageGroups ?? []).map((g) => g.id)),
            rooms: new Set((data?.rooms ?? []).map((r) => r.id)),
            teachers: new Set((data?.teachers ?? []).map((t) => t.id)),
            blocks: new Set((data?.usualBlocks ?? []).map((b) => b.id))
        },
        today
    };
    const sources = { ageGroups: [], rooms: [], teachers: [], usualWeek: [] };
    for (const file of files) {
        for (const sheet of file.sheets) {
            const found = identify(sheet, defs);
            const filled = sheet.rows.some((r) => r.some((c) => cellText(c)));
            if (!found) {
                if (filled) plan.ignored.push({ file: file.fileName, sheet: sheet.name });
                continue;
            }
            const section = { key: `${file.fileName}|${sheet.name}`, kind: found.kind, title: defs[found.kind].title, file: file.fileName, sheet: sheet.name, adds: [], changes: [], same: [], problems: [], waiting: [] };
            plan.sections.push(section);
            if (found.missing.length) {
                section.problems.push({ text: `Kvell found no ${found.missing.map((c) => quoted(c.header)).join(' or ')} column on this sheet, so it read nothing from it. Name the columns as the template does.` });
                continue;
            }
            sources[found.kind].push({ section, rows: sheet.rows, ...found });
        }
    }
    const ctx = { plan, data: data ?? {}, today, words, w, answers, defs, inFile: { teachers: new Map(), rooms: new Map() } };
    ctx.groups = planAgeGroups(ctx, sources.ageGroups);
    ctx.rooms = planRooms(ctx, sources.rooms);
    ctx.teachers = planTeachers(ctx, sources.teachers);
    planBlocks(ctx, sources.usualWeek);
    const count = (k) => plan.sections.reduce((n, s) => n + s[k].length, 0);
    plan.unanswered = plan.questions.filter((q) => q.answer === undefined).length;
    plan.toSave = Object.values(plan.steps).reduce((n, list) => n + list.length, 0);
    plan.counts = { adds: count('adds'), changes: count('changes'), same: count('same'), problems: count('problems') };
    return plan;
}

/** Each filled row after a source's header: { row (1-based, as the sheet shows it), get(key) }. */
function rowsOf(source) {
    const out = [];
    for (let i = source.headerRow + 1; i < source.rows.length; i++) {
        const cells = source.rows[i] ?? [];
        if (!cells.some((c) => cellText(c))) continue;
        const get = (key) => (key in source.map ? cells[source.map[key]] ?? null : null);
        out.push({ row: i + 1, get, text: (key) => cellText(get(key)), section: source.section });
    }
    return out;
}

const isExampleText = (text) => /\(example\)\s*$/i.test(text);

/** The template's example rows are left out, said once per sheet. */
function isExample(r, key) {
    if (!isExampleText(r.text(key))) return false;
    r.section.same.push({ row: r.row, text: `Row ${r.row} is the template's example, so Kvell left it out.` });
    return true;
}

/**
 * A question, asked once for this import whatever rows it covers: its answer if given (and one of
 * its choices), otherwise undefined, and the rows wait for it.
 */
function ask(ctx, id, text, choices, row, section) {
    let q = ctx.plan.questions.find((x) => x.id === id);
    if (!q) {
        const given = ctx.answers[id];
        q = { id, text, choices, rows: [], answer: choices.some((c) => c.value === given) ? given : undefined, section: section.title };
        ctx.plan.questions.push(q);
    }
    if (!q.rows.includes(row)) q.rows.push(row);
    if (q.answer === undefined && !section.waiting.includes(row)) section.waiting.push(row);
    return q.answer;
}

function problem(section, row, text) {
    section.problems.push({ row, text: `Row ${row}: ${text}` });
}

/** Records Kvell holds with this name; when there are several, which one is a question. Returns { id } or { new: true } or undefined (waiting). */
function matchHeld(ctx, list, name, r, label, facts) {
    const held = list.filter((x) => nameKey(x.name) === nameKey(name));
    if (held.length <= 1) return held[0] ? { id: held[0].id, record: held[0] } : { new: true };
    const choices = held.map((x, i) => ({ value: x.id, label: `The ${['first', 'second', 'third', 'fourth', 'fifth'][i] ?? `number ${i + 1}`}: ${facts(x)}` }));
    choices.push({ value: 'new', label: `Neither: add a new one` });
    const answer = ask(ctx, `same:${label}:${nameKey(name)}`, `Kvell has ${held.length} ${label} called "${name.trim()}". Which one does the file mean?`, choices, r.row, r.section);
    if (answer === undefined) return undefined;
    return answer === 'new' ? { new: true } : { id: answer, record: held.find((x) => x.id === answer) };
}

/**
 * One row loop for the sheets of records (age groups, rooms, teachers), driven by the sheet's
 * columns (sheetDefinitions): leave out the example row, a row with no name and a name given
 * twice; read each column's value (a problem leaves the row out); find the record Kvell holds by
 * name; then add it, or change and describe what differs, or say it is already the same. `kind`
 * keeps only what is special to it:
 * - one: the word for one record ("room"); facts(record): how a record Kvell holds is told apart;
 * - known: what Kvell holds by name to start from (records the file adds join it);
 * - repeatSaid(r): false when a name given twice is said another way (a room's age groups);
 * - before(row) / after(row): its own reading before and after the columns', false to leave the row out;
 * - fresh(row, record): a new record's last values; addSaid(row, record): what adding it says;
 * - added(row): after a new record is planned; changed(row, held, changes, said): its own changes,
 *   returning what its step carries beside the record.
 * Returns what Kvell will have by name: { id, name } (no id until saved).
 */
function planRecords(ctx, sources, list, kind) {
    const columns = ctx.defs[list].columns.filter((c) => c.field);
    const held = ctx.data[list] ?? [];
    const known = kind.known ?? new Map();
    const seen = new Map();
    for (const source of sources) {
        for (const r of rowsOf(source)) {
            if (isExample(r, 'name')) continue;
            const name = r.text('name');
            if (!name) {
                problem(r.section, r.row, `no name for the ${ctx.w(kind.one)}, so Kvell left the row out.`);
                continue;
            }
            const key = nameKey(name);
            if (seen.has(key)) {
                if (kind.repeatSaid?.(r) !== false) problem(r.section, r.row, `"${name}" is also on row ${seen.get(key)}, so Kvell used row ${seen.get(key)}.`);
                continue;
            }
            seen.set(key, r.row);
            ctx.inFile[list]?.set(key, r);
            const row = { r, name, key, values: {}, notes: [], waiting: false };
            if (kind.before?.(row) === false || !readColumns(ctx, row, columns) || kind.after?.(row) === false) continue;
            const match = matchHeld(ctx, held, name, r, word(list, ctx.words), kind.facts);
            if (!match || row.waiting) continue;
            for (const n of row.notes) problem(r.section, r.row, `${n}.`);
            if (match.new) {
                const missing = columns.find((c) => c.needed && row.values[c.field] === undefined);
                if (missing) {
                    problem(r.section, r.row, missing.needed(name));
                    continue;
                }
                const record = { name };
                for (const c of columns) if ((row.values[c.field] ?? c.fresh) !== undefined) record[c.field] = row.values[c.field] ?? c.fresh;
                kind.fresh?.(row, record);
                ctx.plan.steps[list].push({ row: r.row, record, ...(row.step ?? {}) });
                known.set(key, { name });
                kind.added?.(row);
                r.section.adds.push({ row: r.row, text: `Row ${r.row}: add ${kind.addSaid(row, record)}.` });
                continue;
            }
            const x = match.record;
            known.set(key, { id: x.id, name: x.name });
            const changes = {};
            const said = [];
            for (const c of columns) {
                const now = row.values[c.field];
                const was = x[c.field] ?? c.heldAs;
                if (now === undefined || now === was) continue;
                changes[c.field] = now;
                said.push(c.said(was, now));
            }
            const extra = kind.changed?.(row, x, changes, said) ?? {};
            if (!said.length) {
                r.section.same.push({ row: r.row, text: `Row ${r.row}: ${name} is already in Kvell as the file has it.` });
                continue;
            }
            ctx.plan.steps[list].push({ row: r.row, record: { id: x.id, ...changes }, ...extra });
            r.section.changes.push({ row: r.row, text: `Row ${r.row}: ${x.name?.trim() || name}: ${said.join('; ')}.` });
        }
    }
    return known;
}

/** A row's values, column by column, into row.values: false (with the problem said) when one can't be read. */
function readColumns(ctx, row, columns) {
    const { r } = row;
    const asked = (id, text, choices) => {
        const answer = ask(ctx, id, text, choices, r.row, r.section);
        if (answer === undefined) row.waiting = true;
        return answer;
    };
    for (const c of columns) {
        const text = r.text(c.key);
        if (!text) continue;
        const value = c.read(r.get(c.key), asked);
        if (value === null && c.note) row.notes.push(c.bad(text));
        else if (value === null) {
            problem(r.section, r.row, c.bad(text));
            return false;
        } else if (value !== undefined) row.values[c.field] = value;
    }
    return true;
}

function planAgeGroups(ctx, sources) {
    return planRecords(ctx, sources, 'ageGroups', {
        one: 'ageGroup',
        known: new Map((ctx.data.ageGroups ?? []).map((g) => [nameKey(g.name), { id: g.id, name: g.name }])),
        facts: (g) => `1 to ${g.childrenPerTeacher ?? '?'}`,
        addSaid: ({ name }, g) => `${name}, 1 to ${g.childrenPerTeacher}${g.napChildrenPerTeacher ? `, at ${ctx.w('nap')} 1 to ${g.napChildrenPerTeacher}` : ''}`
    });
}

/** Rooms: their age groups (a question when two rows differ, D40) and their nap. */
function planRooms(ctx, sources) {
    const held = ctx.data.rooms ?? [];
    let order = Math.max(0, ...held.map((x) => Number(x.displayOrder) || 0));
    const groupName = (id) => (ctx.data.ageGroups ?? []).find((g) => g.id === id)?.name ?? '?';
    // A room on two rows with different age groups: mixed-age (both), or one of them? (D40)
    const groupsOf = (r) => r.text('groups').split(/\s*(?:,|;|\/|&|\band\b)\s*/).filter(Boolean);
    const sameGroups = (a, b) => nameKey(groupsOf(a).join(',')) === nameKey(groupsOf(b).join(','));
    const rowsByName = new Map();
    for (const source of sources) {
        for (const r of rowsOf(source)) {
            const key = nameKey(r.text('name'));
            if (key && !isExampleText(r.text('name'))) rowsByName.set(key, [...(rowsByName.get(key) ?? []), r]);
        }
    }
    return planRecords(ctx, sources, 'rooms', {
        one: 'room',
        known: new Map(held.map((x) => [nameKey(x.name), { id: x.id, name: x.name }])),
        facts: (x) => `${x.childCount ?? '?'} children`,
        repeatSaid: (r) => {
            const same = rowsByName.get(nameKey(r.text('name')));
            return !same.some((x) => !sameGroups(x, same[0]));
        },
        before: (row) => {
            const { r, name, key } = row;
            const same = rowsByName.get(key);
            row.groupNames = groupsOf(r);
            if (!(same.length > 1 && same.some((x) => !sameGroups(x, r)))) return true;
            const lists = [];
            for (const x of same) if (!lists.some((l) => nameKey(l.join(',')) === nameKey(groupsOf(x).join(',')))) lists.push(groupsOf(x));
            const union = [...new Map(lists.flat().map((g) => [nameKey(g), g])).values()];
            const choices = [{ value: 'all', label: `Both: a mixed-age ${ctx.w('room')} (${union.join(', ')})` }, ...lists.map((l) => ({ value: nameKey(l.join(',')), label: `Only ${l.join(', ') || `no ${ctx.w('ageGroup')}`}` }))];
            const answer = ask(ctx, `room-groups:${key}`, `"${name}" is on rows ${same.map((x) => x.row).join(' and ')} with different ${ctx.w('ageGroups')}. Which does it have?`, choices, r.row, r.section);
            if (answer === undefined) return false;
            row.groupNames = answer === 'all' ? union : lists.find((l) => nameKey(l.join(',')) === answer);
            return true;
        },
        after: (row) => {
            const { r, name } = row;
            row.nap = napWindow(ctx, r);
            if (row.nap === null) return false;
            // Its age groups, by name, among those Kvell holds or the file adds.
            row.groupIds = [];
            row.unknown = [];
            for (const g of row.groupNames) {
                const found = ctx.groups.get(nameKey(g));
                if (found) row.groupIds.push(found.id ? { id: found.id } : { name: found.name });
                else row.unknown.push(g);
            }
            const { groupIds, unknown } = row;
            if (unknown.length) {
                problem(r.section, r.row, `"${name}" has no ${ctx.w('ageGroup')} Kvell knows: ${unknown.map(quoted).join(', ')} ${unknown.length === 1 ? "isn't" : "aren't"} on the ${Word('ageGroups', ctx.words)} sheet or in Kvell. ${groupIds.length ? `Kvell will use the others.` : `Kvell will add the ${ctx.w('room')} without one; add its ${ctx.w('ageGroup')} in ${Word('rooms', ctx.words)}.`}`);
            }
            row.groupsSaid = andList(groupIds.map((g) => g.name ?? groupName(g.id)));
            row.step = { groups: groupIds };
            return true;
        },
        fresh: ({ nap }, record) => {
            if (record.displayOrder === undefined) record.displayOrder = Math.min(9999, ++order);
            Object.assign(record, { napStart: nap.start ?? null, napEnd: nap.end ?? null });
        },
        added: ({ r, name, groupIds, unknown }) => {
            if (!groupIds.length && !unknown.length) problem(r.section, r.row, `"${name}" has no ${ctx.w('ageGroup')}, so Kvell can't tell how many ${ctx.w('teachers')} it needs until one is added in ${Word('rooms', ctx.words)}.`);
        },
        addSaid: ({ name, groupsSaid, nap }, x) => `${name}${groupsSaid ? `, ${groupsSaid}` : ''}, ${x.childCount} children${nap.start ? `, ${ctx.w('nap')} ${clock(nap.start)} to ${clock(nap.end)}` : ''}`,
        changed: ({ nap, groupNames, groupIds, groupsSaid }, x, changes, said) => {
            if (nap.start && (nap.start !== x.napStart || nap.end !== x.napEnd)) {
                Object.assign(changes, { napStart: nap.start, napEnd: nap.end });
                said.push(`${ctx.w('nap')} now ${clock(nap.start)} to ${clock(nap.end)} (${x.napStart ? `was ${clock(x.napStart)} to ${clock(x.napEnd)}` : 'had none'})`);
            }
            const before = [...(x.ageGroupIds ?? [])].sort();
            const after = groupIds.filter((g) => g.id).map((g) => g.id).sort();
            if (groupNames.length && (groupIds.some((g) => !g.id) || before.join() !== after.join())) {
                said.push(`${ctx.w('ageGroups')} from ${before.map(groupName).join(', ') || 'none'} to ${groupsSaid || 'none'}`);
            }
            return groupNames.length ? { groups: groupIds } : {};
        }
    });
}

/** A room's nap window from its row: { start, end } (both blank: {}), or null with a problem said. */
function napWindow(ctx, r) {
    const s = r.text('napStart');
    const e = r.text('napEnd');
    if (!s && !e) return {};
    if (!s || !e) {
        problem(r.section, r.row, `${ctx.w('nap')} needs both a start and an end, or neither.`);
        return null;
    }
    const twelve = /[ap]\.?m?\.?$/i.test(s) || /[ap]\.?m?\.?$/i.test(e);
    const times = timesOf(ctx, r, twelve, [['napStart', 'start'], ['napEnd', 'end']], {
        bad: (key, label) => `"${r.text(key)}" isn't a time for the ${ctx.w('nap')}'s ${label}. Write it like 12:30 PM.`,
        ask: (key, label) => `${Word('nap', ctx.words)} ${label}s "${r.text(key)}" on the ${r.section.title} sheet: morning or afternoon?`,
        offMark: `the ${ctx.w('nap')}'s times must be on 5-minute marks (12:30, not 12:32).`,
        order: `the ${ctx.w('nap')} must end after it starts.`
    });
    return times && { start: times[0], end: times[1] };
}

/**
 * A row's start and end ([[key, label], [key, label]]), read as its sheet writes times: [start,
 * end], or null with the problem said, or waiting on a question. `say` holds the words.
 */
function timesOf(ctx, r, twelve, keys, say) {
    const times = [];
    for (const [key, label] of keys) {
        const t = readTime(r.get(key), twelve);
        if (t.bad) {
            problem(r.section, r.row, say.bad(key, label));
            return null;
        }
        if (t.ask) {
            const answer = ask(ctx, `time:${r.section.key}:${key}:${r.text(key)}`, say.ask(key, label), [{ value: t.ask.am, label: clock(t.ask.am) }, { value: t.ask.pm, label: clock(t.ask.pm) }], r.row, r.section);
            if (answer === undefined) return null;
            times.push(answer);
        } else times.push(t.time);
    }
    if (times.some(offMark)) {
        problem(r.section, r.row, say.offMark);
        return null;
    }
    if (minutesOf(times[1]) <= minutesOf(times[0])) {
        problem(r.section, r.row, say.order);
        return null;
    }
    return times;
}

/** Teachers: no name over 80 characters; those already in Kvell can be named on the usual week without being on the sheet. */
function planTeachers(ctx, sources) {
    const held = ctx.data.teachers ?? [];
    const known = planRecords(ctx, sources, 'teachers', {
        one: 'teacher',
        facts: (t) => [Word(t.role, ctx.words), t.email, t.active === false ? 'inactive' : ''].filter(Boolean).join(', '),
        before: ({ r, name }) => {
            if (name.length <= 80) return true;
            problem(r.section, r.row, `the name is longer than 80 characters, which Kvell can't hold.`);
            return false;
        },
        addSaid: ({ name }, t) => `${name}, ${word(t.role, ctx.words)}${t.qualifiedLead && t.role !== 'lead' ? `, qualified as ${ctx.w('lead')}` : ''}`
    });
    for (const t of held) if (!known.has(nameKey(t.name)) && held.filter((x) => nameKey(x.name) === nameKey(t.name)).length === 1) known.set(nameKey(t.name), { id: t.id, name: t.name });
    return known;
}

function kindOf(ctx, r) {
    const t = r.text('kind');
    if (!t) return r.text('room') ? 'room' : undefined;
    const kinds = {
        room: [ctx.w('room'), 'room', 'classroom', 'in room'],
        break: [ctx.w('break'), 'break', 'lunch', 'lunch break'],
        planning: [ctx.w('planning'), 'planning time', 'planning', 'prep', 'prep time'],
        onShift: ['on shift', 'shift', 'floating', ctx.w('float'), 'float']
    };
    const found = Object.keys(kinds).find((k) => kinds[k].some((a) => nameKey(a) === nameKey(t)));
    if (found) return found;
    const label = { room: `In a ${ctx.w('room')}`, break: Word('break', ctx.words), planning: Word('planning', ctx.words), onShift: 'On shift, in no room' };
    return ask(ctx, `kind:${nameKey(t)}`, `What is "${t}" on the ${Word('usualSchedule', ctx.words)} sheet?`, Object.keys(kinds).map((k) => ({ value: k, label: label[k] })), r.row, r.section);
}

const KIND_SAID = (ctx, kind, roomName) => (kind === 'room' ? roomName : kind === 'onShift' ? 'on shift' : word(kind, ctx.words));

function planBlocks(ctx, sources) {
    const today = ctx.today;
    const blocks = ctx.data.usualBlocks ?? [];
    const current = (b) => !b.effectiveUntil || b.effectiveUntil >= today;
    const roomName = (ref) => ref?.name ?? (ctx.data.rooms ?? []).find((x) => x.id === ref?.id)?.name ?? '?';
    const wanted = new Map(); // teacher key -> [{ row, block, section }]
    for (const source of sources) {
        const twelve = rowsOf(source).some((r) => /\d\s*[ap]\.?m?\.?$/i.test(r.text('start')) || /\d\s*[ap]\.?m?\.?$/i.test(r.text('end')));
        for (const r of rowsOf(source)) {
            if (isExample(r, 'teacher')) continue;
            const name = r.text('teacher');
            if (!name) {
                problem(r.section, r.row, `no ${ctx.w('teacher')} named, so Kvell left the row out.`);
                continue;
            }
            const teacher = ctx.teachers.get(nameKey(name));
            if (!teacher) {
                notFound(ctx, r, 'teachers', name);
                continue;
            }
            const days = weekdaysOf(r.get('days'));
            if (!days) {
                problem(r.section, r.row, `"${r.text('days')}" isn't a day Kvell can read. Write a day such as Monday, or days such as Monday to Friday.`);
                continue;
            }
            const kind = kindOf(ctx, r);
            if (kind === undefined && r.text('kind')) continue;
            if (!kind) {
                problem(r.section, r.row, `say what it is (${ctx.w('room')}, ${ctx.w('break')}, ${ctx.w('planning')} or on shift), or name a ${ctx.w('room')}.`);
                continue;
            }
            let room = null;
            if (kind === 'room') {
                room = ctx.rooms.get(nameKey(r.text('room')));
                if (!r.text('room')) {
                    problem(r.section, r.row, `a ${ctx.w('room')} block needs a ${ctx.w('room')}.`);
                    continue;
                }
                if (!room) {
                    notFound(ctx, r, 'rooms', r.text('room'));
                    continue;
                }
            } else if (r.text('room')) problem(r.section, r.row, `a ${KIND_SAID(ctx, kind)} isn't in a ${ctx.w('room')}, so Kvell left out "${r.text('room')}".`);
            const times = timesOf(ctx, r, twelve, [['start', 'Starts'], ['end', 'Ends']], {
                bad: (key, label) => (r.text(key) ? `"${r.text(key)}" isn't a time. Write it like 7:30 AM.` : `${label} is empty.`),
                ask: (key, label) => `${label} "${r.text(key)}" on the ${r.section.title} sheet: morning or evening?`,
                offMark: `times must be on 5-minute marks (7:30, not 7:32).`,
                order: `it must end after it starts.`
            });
            if (!times) continue;
            const roomRef = room ? (room.id ? { id: room.id } : { name: room.name }) : null;
            const teacherRef = teacher.id ? { id: teacher.id } : { name: teacher.name };
            const list = wanted.get(nameKey(name)) ?? [];
            for (const weekday of days) {
                const block = { teacher: teacherRef, kind, room: roomRef, weekday, start: times[0], end: times[1] };
                const dup = list.find((x) => sameBlock(x.block, block));
                if (dup) {
                    if (dup.row !== r.row) problem(r.section, r.row, `${WEEKDAYS[weekday - 1]} repeats row ${dup.row}, so Kvell used it once.`);
                    continue;
                }
                list.push({ row: r.row, block, section: r.section, name: teacher.name });
            }
            wanted.set(nameKey(name), list);
        }
    }
    for (const list of wanted.values()) {
        const teacherId = list[0].block.teacher.id;
        const held = teacherId ? blocks.filter((b) => b.teacherId === teacherId && current(b)) : [];
        const inFile = (b) => list.some((x) => sameBlock(x.block, heldBlock(b)));
        const fresh = list.filter((x) => !held.some((b) => sameBlock(x.block, heldBlock(b))));
        const said = (x) => `${KIND_SAID(ctx, x.block.kind, roomName(x.block.room))} ${clock(x.block.start)} to ${clock(x.block.end)}`;
        byRow(list.filter((y) => !fresh.includes(y)), (x, days) => x.section.same.push({ row: x.row, text: `Row ${x.row}: ${x.name}'s ${days}, ${said(x)}, is already in Kvell.` }));
        // Days where the file's week and Kvell's differ: use the file's from today on, keep both, or keep Kvell's.
        const daysDiffer = [...new Set(fresh.map((x) => x.block.weekday))].filter((d) => held.some((b) => b.weekday === d && !inFile(b)));
        let answer = 'add';
        if (daysDiffer.length) {
            answer = ask(
                ctx,
                `week:${teacherId}`,
                `${list[0].name}'s ${ctx.w('usualSchedule')} in Kvell is different from the file on ${daysPhrase(daysDiffer)}. Which should Kvell keep?`,
                [
                    { value: 'replace', label: `The file's, from today on (Kvell's ends yesterday; past weeks stay as they were)` },
                    { value: 'add', label: `Both: add the file's beside Kvell's` },
                    { value: 'keep', label: `Kvell's: leave those days as they are` }
                ],
                list[0].row,
                list[0].section
            );
            if (answer === undefined) continue;
        }
        const kept = fresh.filter((x) => answer === 'keep' && daysDiffer.includes(x.block.weekday));
        byRow(kept, (x, days) => x.section.same.push({ row: x.row, text: `Row ${x.row}: ${x.name}'s ${days} left as Kvell has it.` }));
        const adding = fresh.filter((x) => !kept.includes(x));
        for (const x of adding) ctx.plan.steps.blocks.push({ row: x.row, block: x.block });
        byRow(adding, (x, days) => x.section.adds.push({ row: x.row, text: `Row ${x.row}: add ${x.name}'s ${days}, ${said(x)}.` }));
        if (answer !== 'replace') continue;
        for (const b of held.filter((h) => daysDiffer.includes(h.weekday) && !inFile(h))) {
            ctx.plan.steps.ends.push({ row: list[0].row, block: b });
            list[0].section.changes.push({ row: list[0].row, text: `Row ${list[0].row}: ${list[0].name}'s ${WEEKDAYS[b.weekday - 1]} ${KIND_SAID(ctx, b.kind, roomName(b.roomId ? { id: b.roomId } : null))} ${clock(b.start)} to ${clock(b.end)} ${b.effectiveFrom && b.effectiveFrom >= today ? 'is removed (it hadn\'t started)' : 'ends yesterday'}.` });
        }
    }
}

/** A block Kvell holds, in the shape of one read from the file, to compare them. */
function heldBlock(b) {
    return { teacher: { id: b.teacherId }, kind: b.kind, room: b.roomId ? { id: b.roomId } : null, weekday: b.weekday, start: b.start, end: b.end };
}

/** One line per row for blocks alike but for their day: say(first, "Monday to Friday"). */
function byRow(items, say) {
    const groups = new Map();
    for (const x of items) {
        const key = `${x.row}|${x.block.kind}|${x.block.room?.id ?? x.block.room?.name ?? ''}|${x.block.start}|${x.block.end}`;
        groups.set(key, [...(groups.get(key) ?? []), x]);
    }
    for (const g of groups.values()) say(g[0], daysPhrase(g.map((x) => x.block.weekday)));
}

/** [1, 2, 3, 4, 5] as "Monday to Friday"; [1, 3] as "Monday and Wednesday". */
function daysPhrase(days) {
    const d = [...new Set(days)].sort((a, b) => a - b);
    const names = d.map((x) => WEEKDAYS[x - 1]);
    if (d.length > 2 && d[d.length - 1] - d[0] === d.length - 1) return `${names[0]} to ${names[names.length - 1]}`;
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

/**
 * A usual-week row naming a teacher or room Kvell won't have: waiting with that row when it waits
 * on a question, refused with that row when it was left out, otherwise not found anywhere.
 */
function notFound(ctx, r, list, name) {
    const other = ctx.inFile[list].get(nameKey(name));
    if (other && other.section.waiting.includes(other.row)) {
        if (!r.section.waiting.includes(r.row)) r.section.waiting.push(r.row);
        return;
    }
    if (other) problem(r.section, r.row, `"${name}" wasn't added (see row ${other.row} on the ${other.section.title} sheet), so Kvell left the row out.`);
    else problem(r.section, r.row, `"${name}" isn't on the ${Word(list, ctx.words)} sheet or in Kvell, so Kvell left the row out.`);
}

function sameBlock(a, b) {
    const ref = (x) => x?.id ?? (x?.name ? `name:${nameKey(x.name)}` : '');
    return ref(a.teacher) === ref(b.teacher) && a.kind === b.kind && ref(a.room) === ref(b.room) && a.weekday === b.weekday && a.start === b.start && a.end === b.end;
}

// ---------- saving ----------

const LISTS = { ageGroups: 'ageGroups', rooms: 'rooms', teachers: 'teachers' };

/** A record the file added, found again by name in the records now held (never one held before the import). */
function findNew(plan, data, list, name) {
    return (data?.[list] ?? []).find((x) => !plan.before[list].has(x.id) && nameKey(x.name) === nameKey(name));
}

function refId(plan, data, list, ref) {
    if (!ref) return null;
    return ref.id ?? findNew(plan, data, list, ref.name)?.id ?? null;
}

/** The day before a date ("YYYY-MM-DD"). */
function dayBefore(date) {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

/**
 * The changes one phase sends, with names resolved against the records now held: [{ type, kind,
 * record | id }], plus `skipped`: rows left out because something they need wasn't saved.
 */
export function phaseChanges(phase, plan, data) {
    const changes = [];
    const skipped = [];
    if (phase === 'ageGroups') for (const s of plan.steps.ageGroups) changes.push({ type: 'saveRecord', kind: 'ageGroup', record: s.record, row: s.row });
    if (phase === 'teachers') for (const s of plan.steps.teachers) changes.push({ type: 'saveRecord', kind: 'teacher', record: s.record, row: s.row });
    if (phase === 'rooms') {
        for (const s of plan.steps.rooms) {
            const record = { ...s.record };
            if (s.groups) record.ageGroupIds = s.groups.map((g) => refId(plan, data, 'ageGroups', g)).filter(Boolean);
            changes.push({ type: 'saveRecord', kind: 'room', record, row: s.row });
        }
    }
    if (phase === 'blocks') {
        for (const s of plan.steps.blocks) {
            const teacherId = refId(plan, data, 'teachers', s.block.teacher);
            const roomId = refId(plan, data, 'rooms', s.block.room);
            if (!teacherId || (s.block.room && !roomId)) {
                skipped.push(s.row);
                continue;
            }
            changes.push({ type: 'saveRecord', kind: 'usualBlock', row: s.row, record: { teacherId, kind: s.block.kind, roomId: s.block.kind === 'room' ? roomId : null, weekday: s.block.weekday, start: s.block.start, end: s.block.end, effectiveFrom: plan.today, effectiveUntil: null } });
        }
        // The file's blocks first, then Kvell's old ones ended, so a refusal part way never leaves a day empty (as TEACH-9).
        for (const s of plan.steps.ends) {
            if (s.block.effectiveFrom && s.block.effectiveFrom >= plan.today) changes.push({ type: 'removeRecord', kind: 'usualBlock', id: s.block.id, row: s.row });
            else changes.push({ type: 'saveRecord', kind: 'usualBlock', row: s.row, record: { id: s.block.id, effectiveUntil: dayBefore(plan.today) } });
        }
    }
    return { changes, skipped };
}

/**
 * After a phase is answered: which of its rows the records now hold ({ saved, notSaved } as row
 * numbers). A new record is saved when one with its name arrived; a change when the records hold
 * its values; a block when the teacher holds one like it from today on; an ended block when it
 * ends (or is gone).
 */
export function phaseOutcome(phase, plan, data, sent) {
    const saved = [];
    const notSaved = [];
    for (const c of sent) {
        let ok;
        if (c.type === 'removeRecord') ok = !(data?.usualBlocks ?? []).some((b) => b.id === c.id);
        else if (c.kind === 'usualBlock' && c.record.id) ok = (data?.usualBlocks ?? []).some((b) => b.id === c.record.id && b.effectiveUntil === c.record.effectiveUntil);
        else if (c.kind === 'usualBlock') ok = (data?.usualBlocks ?? []).some((b) => !plan.before.blocks.has(b.id) && b.teacherId === c.record.teacherId && b.kind === c.record.kind && (b.roomId ?? null) === (c.record.roomId ?? null) && b.weekday === c.record.weekday && b.start === c.record.start && b.end === c.record.end && (!b.effectiveUntil || b.effectiveUntil >= plan.today));
        else {
            const list = data?.[LISTS[phase]] ?? [];
            const held = c.record.id ? list.find((x) => x.id === c.record.id) : findNew(plan, data, LISTS[phase], c.record.name);
            const { ageGroupIds, ...fields } = c.record;
            ok = Boolean(held) && Object.entries(fields).every(([k, v]) => k === 'id' || (held[k] ?? null) === (v ?? null)) && (!ageGroupIds || [...(held.ageGroupIds ?? [])].sort().join() === [...ageGroupIds].sort().join());
        }
        (ok ? saved : notSaved).push(c.row);
    }
    return { saved, notSaved };
}

/** Phase names for the admin, in the center's words. */
export function phaseLabel(phase, words) {
    return { ageGroups: Word('ageGroups', words), rooms: `${Word('rooms', words)} and their ${word('ageGroups', words)}`, teachers: Word('teachers', words), blocks: `${Word('usualSchedule', words)} blocks` }[phase];
}

/** The plan's sections in reading order: age groups, rooms, teachers, usual week, each sheet's file and name. */
export function sortedSections(plan) {
    const order = ['ageGroups', 'rooms', 'teachers', 'usualWeek'];
    return [...plan.sections].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || byName(a.key, b.key));
}
