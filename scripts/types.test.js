/**
 * The screens and the connecting code in TypeScript (D172, D294): these hold the checker to them
 * (skills/change/type-a-screen): every screen file it can be asked about, strict and never told to look away,
 * and a type error fails a pull request.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const lwc = path.join('core', 'screens', 'lwc');
const config = JSON.parse(read('tsconfig.json'));
const { notIncluded, screenTypeScript, screenSources, walk } = require('./lib/sourceFiles');

test('the checker finds every screen module by the name the screens import it by (c/…)', () => {
    // Each names the folder's file without an ending: the checker takes its `.ts`.
    const modules = fs
        .readdirSync(path.join(root, lwc))
        .filter((n) => fs.existsSync(path.join(root, lwc, n, `${n}.ts`)))
        .sort();
    const paths = config.compilerOptions.paths;
    const named = Object.keys(paths).filter((k) => k.startsWith('c/'));
    // c/kvellPart, the words true of one part alone (SHOW-800), is Salesforce's own component; the checker reads that one.
    expect(named.sort()).toEqual([...modules, 'kvellPart'].sort().map((n) => `c/${n}`));
    for (const n of modules) expect([n, paths[`c/${n}`]]).toEqual([n, [`./${lwc}/${n}/${n}`]]);
    expect(paths['c/kvellPart']).toEqual(['./salesforce/force-app/main/default/lwc/kvellPart/kvellPart']);
    expect(paths['kvell/types']).toEqual(['./core/types/kvell.d.ts']);
});

test('the checker is strict and looks at the shared types too', () => {
    expect(config.include).toContain('core/types/*.d.ts');
    expect(config.compilerOptions).toMatchObject({
        strict: true,
        noEmit: true,
        // The shared types are checked too: a mistake there would quietly read as `any`.
        skipLibCheck: false,
        // A misspelt field on a type that also takes other fields is caught.
        noPropertyAccessFromIndexSignature: true
    });
    // Every file is TypeScript, so the checker takes no JavaScript at all.
    expect(config.compilerOptions.allowJs).toBeUndefined();
    expect(config.include.filter((f) => /\.m?js$/.test(f))).toEqual([]);
});

test('every `any` in the shared types says why, in a comment starting "any:"', () => {
    // (A screen's own `any` is held to the same by the test below, which reads it as TypeScript.)
    const files = fs.readdirSync(path.join(root, 'core', 'types'), { recursive: true }).filter((f) => f.endsWith('.d.ts')).map((f) => path.join('core', 'types', f));
    expect(files.length).toBeGreaterThan(0);
    const unexplained = [];
    for (const f of files) {
        const lines = read(f).split('\n');
        lines.forEach((line, i) => {
            const typed = /:\s*any\b|\bany\[\]|<any>/.test(line);
            if (typed && !lines.slice(Math.max(0, i - 3), i + 1).some((l) => /\bany:/.test(l))) unexplained.push(`${f}:${i + 1}`);
        });
    }
    expect(unexplained).toEqual([]);
});

// ---------- screens written in TypeScript (T30): none may fall out of the check, or look away from it ----------

test('every .ts file in any lwc folder is read by the checker: tsconfig.json names them by one pattern, and tsc lists each', () => {
    const screens = screenTypeScript(root);
    expect(screens).toContain('core/screens/lwc/kvellMonth/kvellMonth.ts');
    expect(notIncluded(screens, config.include)).toEqual([]);
    // Nothing in tsconfig.json can take a file back out.
    expect(config.exclude).toBeUndefined();
    expect(config.files).toBeUndefined();
    // And the checker itself says it reads them (the pattern could be right and still miss).
    const { execFileSync } = require('child_process');
    const listed = execFileSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(root, 'tsconfig.json'), '--listFilesOnly'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        .split('\n').map((l) => path.relative(root, l.trim()).split(path.sep).join('/'));
    expect(screens.filter((f) => !listed.includes(f))).toEqual([]);
});

test('the check that every screen .ts is included fails for one that is not (planted)', () => {
    const planted = 'core/screens/lwc/kvellPlanted/kvellPlanted.ts';
    expect(notIncluded([planted], config.include)).toEqual([]);
    // Take the screens' patterns away, as removing the one line did before: the screen is reported.
    const without = config.include.filter((p) => !/lwc/.test(p));
    expect(notIncluded(['core/screens/lwc/kvellMonth/kvellMonth.ts', planted], without)).toEqual(['core/screens/lwc/kvellMonth/kvellMonth.ts', planted]);
    // A pattern for one screen only does not cover another; Salesforce's own lwc folder is covered too.
    expect(notIncluded([planted], ['core/screens/lwc/kvellMonth/kvellMonth.ts'])).toEqual([planted]);
    expect(notIncluded(['salesforce/force-app/main/default/lwc/kvellPart/kvellPart.ts'], config.include)).toEqual([]);
    // A folder named lwc anywhere is a screens folder: the one in a part is looked at too.
    expect(notIncluded(['windows/lwc/a/a.ts'], config.include)).toEqual(['windows/lwc/a/a.ts']);
});

test('a screen written in TypeScript is never told to look away, and each `any` says why', () => {
    const files = screenSources(root).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    const silenced = files.filter((f) => /@ts-(ignore|expect-error|nocheck)/.test(fs.readFileSync(f, 'utf8')));
    expect(silenced.map((f) => path.relative(root, f))).toEqual([]);
    const unexplained = files.flatMap((f) => unexplainedAny(fs.readFileSync(f, 'utf8')).map((n) => `${path.relative(root, f)}:${n}`));
    expect(unexplained).toEqual([]);
});

test('the guards for a screen\'s .ts catch a planted `any` and each way of looking away', () => {
    expect(unexplainedAny('export const a: any = 1;\n')).toEqual([1]);
    for (const line of ['// @ts-ignore', '// @ts-expect-error: why', '// @ts-nocheck']) expect([line, /@ts-(ignore|expect-error|nocheck)/.test(line)]).toEqual([line, true]);
    // The folder listing used by the guard reads a planted screen's .ts, wherever its lwc folder is.
    const os = require('os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-screens-'));
    try {
        fs.mkdirSync(path.join(dir, 'part/lwc/aThing'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'part/lwc/aThing/aThing.ts'), '// @ts-ignore\nexport const a: any = 1;\n');
        const found = screenSources(dir);
        expect(found.map((f) => path.relative(dir, f))).toEqual(['part/lwc/aThing/aThing.ts']);
        expect(unexplainedAny(fs.readFileSync(found[0], 'utf8'))).toEqual([2]);
        expect(walk(dir).length).toBe(1);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a type error fails a pull request, and the Mac tries the same check', () => {
    expect(JSON.parse(read('package.json')).scripts.types).toBe('node node_modules/typescript/bin/tsc -p tsconfig.json && node node_modules/typescript/bin/tsc -p tsconfig.node.json');
    // The repository's own tsc, by its path, never whichever `tsc` another package puts into node_modules/.bin (one did once, and failed CI).
    expect(JSON.parse(read('package.json')).scripts.types).not.toMatch(/(^|&& )tsc /);
    const ci = read('.github', 'workflows', 'ci.yml');
    const job = ci.slice(ci.indexOf('\n  checks:\n'), ci.indexOf('\n  rust:\n'));
    expect(job).toMatch(/^ {4}name: Lint, tests and build$/m);
    expect(job).toMatch(/^ {6}- run: npm run -s types$/m);
    expect(read('.mac-checks')).toMatch(/^npm run -s types$/m);
});

/**
 * The shared types' fields, read from core/types/kvell.d.ts: per interface, every field it declares
 * (its parents' included) and those it requires, and whether it takes other fields too.
 */
function declared() {
    const text = read('core', 'types', 'kvell.d.ts');
    const raw = {};
    for (const m of text.matchAll(/^export interface (\w+)(?:<[^>]*>)?(?: extends ([\w, ]+))? \{\n([\s\S]*?)^\}/gm)) {
        const fields = [...m[3].matchAll(/^ {4}(\w+)(\??):/gm)].map(([, name, optional]) => ({ name, optional: optional === '?' }));
        raw[m[1]] = { parents: m[2] ? m[2].split(',').map((p) => p.trim()) : [], fields, open: /^ {4}\[\w+: string\]/m.test(m[3]) };
    }
    const all = (name) => [...raw[name].parents.flatMap(all), ...raw[name].fields];
    return Object.fromEntries(Object.keys(raw).map((name) => [name, { fields: all(name), open: raw[name].open }]));
}

test('the answers the screens read are typed with the fields the rules in Rust really give', async () => {
    const rules = require('c/kvellRules');
    const { exampleCenter } = require('../core/preview/centers/index.js');
    await rules.rulesReady();
    const types = declared();
    const seen = {}; // interface -> the answers' objects of that type
    const add = (type, list) => (seen[type] ??= []).push(...list.filter((o) => o && typeof o === 'object'));
    for (const key of ['demo', 'split', 'messy']) {
        const data = exampleCenter(key);
        for (const day of ['2026-12-07', '2026-12-10']) {
            const plan = rules.planDay(data, day);
            add('DayPlan', [plan]);
            add('Hours', [plan.hours, ...plan.rooms.map((r) => r.hours)]);
            add('PlannedPlace', plan.rooms);
            add('NeedAt', plan.rooms.flatMap((r) => r.required));
            add('StaffingAt', plan.rooms.flatMap((r) => r.staffing));
            add('ShortAt', plan.rooms.flatMap((r) => r.under));
            add('Override', plan.rooms.flatMap((r) => r.overrides));
            add('Stretch', plan.rooms.flatMap((r) => r.noLead));
            add('PlannedTeacher', plan.teachers);
            add('Segment', plan.teachers.flatMap((t) => t.segments));
            add('Problem', plan.problems);
            for (const place of plan.rooms.slice(0, 4)) {
                const cover = rules.coverFor(data, day, place.roomId ?? place.programId, '09:00', '10:00');
                add('CoverAnswer', [cover]);
                add('CoverOption', cover.options);
                add('Fact', cover.options.flatMap((o) => o.facts));
                add('Effect', cover.options.flatMap((o) => o.effects));
                add('Stretch', cover.options.flatMap((o) => o.available));
            }
            for (const absence of (data.absences ?? []).filter((a) => a.date === day).slice(0, 2)) {
                const standIn = rules.standInFor(data, day, absence.teacherId);
                add('StandInPiece', [...standIn.pieces, ...standIn.options.flatMap((o) => o.takes)]);
                add('StandInOption', standIn.options);
                add('Fact', standIn.options.flatMap((o) => o.facts));
                add('Stretch', standIn.options.flatMap((o) => [...o.available, ...o.out]));
                add('StandInMiss', standIn.options.flatMap((o) => o.misses));
            }
        }
    }
    const drift = [];
    for (const [type, objects] of Object.entries(seen)) {
        const t = types[type];
        if (!t) {
            drift.push(`${type}: not in kvell.d.ts`);
            continue;
        }
        const names = new Set(t.fields.map((f) => f.name));
        const given = new Set(objects.flatMap((o) => Object.keys(o)));
        if (!t.open) for (const k of given) if (!names.has(k)) drift.push(`${type}.${k}: given by the rules, not declared`);
        for (const f of t.fields) if (!f.optional && objects.some((o) => !(f.name in o))) drift.push(`${type}.${f.name}: declared required, sometimes missing`);
    }
    expect(drift).toEqual([]);
    // Enough of each was seen for the comparison to mean something.
    const counts = Object.fromEntries(['DayPlan', 'PlannedPlace', 'NeedAt', 'StaffingAt', 'ShortAt', 'PlannedTeacher', 'Segment', 'Problem', 'CoverOption', 'Fact', 'Effect', 'StandInOption'].map((k) => [k, (seen[k] ?? []).length > 0]));
    expect(Object.values(counts).every(Boolean) ? 'each seen' : counts).toBe('each seen');
}, 60000);

/**
 * Every shape in core/types/kvell.d.ts, interface or type alias, with each field's type as written:
 * an alias `Omit<Base, 'a' | 'b'> & { … }` takes Base's fields but those, then its own. Also the plain
 * aliases (`type TimeRead = TimeText | number | null`), by name, as their type text.
 */
function shapes() {
    const text = read('core', 'types', 'kvell.d.ts');
    const own = (body = '') => [...body.matchAll(/^ {4}(\w+)(\??): ([^;]+);/gm)].map(([, name, optional, type]) => ({ name, optional: optional === '?', type }));
    const raw = {};
    const aliases = {};
    for (const m of text.matchAll(/^export interface (\w+)(?: extends ([\w, ]+))? \{\n([\s\S]*?)^\}/gm)) raw[m[1]] = { parents: m[2] ? m[2].split(',').map((p) => p.trim()) : [], omit: [], fields: own(m[3]) };
    for (const m of text.matchAll(/^export type (\w+) = (?:Omit<(\w+), ([^>]+)>)?(?: & )?(?:\{\n([\s\S]*?)^\})?;/gm)) {
        raw[m[1]] = { parents: m[2] ? [m[2]] : [], omit: m[3] ? [...m[3].matchAll(/'(\w+)'/g)].map((x) => x[1]) : [], fields: own(m[4]) };
    }
    for (const m of text.matchAll(/^export type (\w+) = ([^{;<\n]+);$/gm)) aliases[m[1]] = m[2];
    const all = (name) => {
        const mine = raw[name].fields;
        const inherited = raw[name].parents.flatMap(all).filter((f) => !raw[name].omit.includes(f.name) && !mine.some((g) => g.name === f.name));
        return [...inherited, ...mine];
    };
    return { types: Object.fromEntries(Object.keys(raw).map((name) => [name, all(name)])), aliases };
}

/** A value's kind, as a field's type names it: number, string, boolean, null, list, object, or missing. */
const kindOf = (v) => (v === undefined ? 'missing' : v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v);

test('kvellRecords.toCenterData is typed with exactly the fields it gives, of the kinds it gives them (CenterData, follow-up 23)', () => {
    const { toCenterData } = require('c/kvellRecords');
    const { recordsOf } = require('../core/preview/asRecords.js');
    const { exampleCenter } = require('../core/preview/centers/index.js');
    const { programCenter } = require('../core/preview/testCenters.js');
    const { types, aliases } = shapes();
    const unread = new Set(); // type text this can't read: it fails the test, so no field goes unchecked
    /** The kinds a field's type text allows, its aliases opened. */
    const allowed = (type, optional) => {
        const kinds = new Set(optional ? ['missing'] : []);
        for (const part of type.split('|').map((t) => t.trim())) {
            if (aliases[part]) for (const k of allowed(aliases[part], false)) kinds.add(k);
            else if (/\[\]$/.test(part)) kinds.add('list');
            else if (part === 'null') kinds.add('null');
            else if (part === 'number') kinds.add('number');
            else if (part === 'boolean' || part === 'true' || part === 'false') kinds.add('boolean');
            else if (/^(string|Id|DateText|TimeText|BlockKind|Role|'[^']*')$/.test(part)) kinds.add('string');
            else if (types[part] || /^Record</.test(part)) kinds.add('object');
            else unread.add(part);
        }
        return kinds;
    };
    const seen = {}; // shape -> the objects given of that shape
    const drift = [];
    const walk = (type, objects) => {
        (seen[type] ??= []).push(...objects);
        const fields = types[type];
        const names = new Set(fields.map((f) => f.name));
        for (const k of new Set(objects.flatMap((o) => Object.keys(o)))) if (!names.has(k)) drift.push(`${type}.${k}: given, not declared`);
        for (const f of fields) {
            const ok = allowed(f.type, f.optional);
            for (const kind of new Set(objects.map((o) => kindOf(o[f.name])))) if (!ok.has(kind)) drift.push(`${type}.${f.name}: given as ${kind}, typed ${f.optional ? '?' : ''}${f.type}`);
            const inner = /^(\w+)(\[\])?$/.exec(f.type);
            if (inner && types[inner[1]]) walk(inner[1], objects.flatMap((o) => (inner[2] ? o[f.name] ?? [] : o[f.name] ? [o[f.name]] : [])));
        }
    };
    // Every example center, as Salesforce's lists and as Windows' memoryDoor keeps them (a blank count as
    // ''), and the three lists none of them hold, with every field filled.
    const extra = {
        overrides: [{ Id: 'o1', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z', Note__c: 'Fine', CreatedBy: { FirstName: 'Dana' }, CreatedById: 'u1', CreatedDate: '2026-12-06T10:00:00.000Z' }],
        dayChanges: [
            { Id: 'dc1', Teacher__c: 't1', Date__c: '2026-12-07', Kind__c: 'Break', Usual_Start_Time__c: '12:30:00.000Z', Usual_End_Time__c: '13:00:00.000Z', Start_Time__c: '13:30:00.000Z', End_Time__c: '14:00:00.000Z' },
            { Id: 'dc2', Teacher__c: 't1', Date__c: '2026-12-07', Kind__c: 'Planning', Start_Time__c: '15:00:00.000Z', End_Time__c: '15:30:00.000Z' }
        ],
        meetings: [
            { Id: 'mt1', Teacher__c: 't1', Label__c: 'Staff meeting', Meeting_Key__c: 'k1', Repeats__c: 'Every Week', Weekday__c: 'Monday', Start_Time__c: '13:00:00.000Z', End_Time__c: '14:00:00.000Z', Effective_From__c: '2026-12-01', Effective_Until__c: '2027-06-30' },
            { Id: 'mt2', Teacher__c: 't1', Label__c: 'Training', Meeting_Key__c: 'k2', Repeats__c: 'On Chosen Dates', Dates__c: '2026-12-09', Start_Time__c: '10:00:00.000Z', End_Time__c: '11:00:00.000Z' }
        ],
        calendarEvents: [{ Id: 'e1', Name: 'Winter break', Event_Key__c: 'uid:a', First_Day__c: '2026-12-21', Last_Day__c: '2026-12-25', Event_Print__c: 'p', Dates_Print__c: 'd' }]
    };
    const centers = [...['demo', 'split', 'messy'].map((k) => exampleCenter(k)), programCenter()];
    const windows = (lists) => ({ ...lists, programs: (lists.programs ?? []).map((p) => ({ ...p, Child_Count__c: p.Child_Count__c ?? '', Staff_Needed__c: p.Staff_Needed__c ?? '' })) });
    const given = centers.flatMap((data) => [recordsOf(data), windows(recordsOf(data))]).map((lists) => toCenterData({ ...lists, ...extra }));
    walk('CenterData', given);
    expect([...unread]).toEqual([]);
    expect(drift).toEqual([]);
    // Every list was seen with records in it, so each comparison meant something.
    const lists = types.CenterData.filter((f) => /\[\]$/.test(f.type)).map((f) => f.name);
    expect(lists.filter((l) => !given.some((d) => d[l].length > 0))).toEqual([]);
    expect(['SpecialDayRead', 'ProgramRead', 'OverrideRead', 'CalendarEventRead', 'RoomAgeGroupLink', 'SpecialDayRoomLink'].filter((t) => !(seen[t]?.length > 0))).toEqual([]);
});

// ---------- the connecting code in TypeScript (T27, T28) ----------

/** The folders whose code runs in production outside the screens, and so is TypeScript (docs/engineering/tickets.md, T27). */
const CONNECTING = ['core/door', 'cloudflare', 'windows', path.join('salesforce', 'connect')];
const SKIPPED = ['node_modules', 'dist', 'public', '.wrangler', 'coverage', 'target'];

/** Every file of the connecting folders, by path from the root. */
function connecting(dir, out = []) {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (!SKIPPED.includes(e.name)) connecting(p, out);
        } else out.push(p);
    }
    return out;
}
const allConnecting = CONNECTING.flatMap((d) => connecting(d));
const scripts = allConnecting.filter((f) => /\.(m|c)?js$/.test(f));
const typed = allConnecting.filter((f) => /\.ts$/.test(f) && !/\.d\.ts$/.test(f));

/**
 * The JavaScript left in those folders, and why each file is not TypeScript. A new `.js` or `.mjs` file here
 * fails the test below: write it in TypeScript, or say here why it can't be.
 */
const STAYS_JAVASCRIPT = {
    // The in-memory door is replaced by the keeper in Rust, so it is not moved (docs/engineering/tickets.md, T27).
    'core/door/memoryDoor.js': 'to be replaced by the keeper in Rust',
    // Not production code: the tests, the build's own configuration, and the tools that compare doors.
    'cloudflare/combined/verify.mjs': 'a rendered comparison tool',
    'cloudflare/combined/build.mjs': 'a build configuration',
    'cloudflare/combined/camp.test.mjs': 'a test',
    'cloudflare/combined/recovery.test.mjs': 'a test',
    'cloudflare/combined/inboundStaffing.test.mjs': 'a test',
    'cloudflare/combined/action-grants.test.mjs': 'a test',
    'cloudflare/combined/organization.test.mjs': 'a test',
    'cloudflare/combined/supervision.test.mjs': 'a test',
    'cloudflare/combined/calendar.test.mjs': 'a test',
    'cloudflare/combined/readiness.test.mjs': 'a test',
    'cloudflare/cloud.test.mjs': 'a test',
    'cloudflare/move.test.mjs': 'a test',
    'cloudflare/wayBack.test.mjs': 'a test',
    'cloudflare/rollup.config.mjs': 'a build configuration',
    'cloudflare/trial/rollup.config.mjs': 'a build configuration',
    'cloudflare/trial/trial.test.mjs': 'a test',
    'core/door/eraseFuzz.test.mjs': 'a test',
    'core/door/rustDoor.test.mjs': 'a test',
    'core/door/unmoved.test.mjs': 'a test',
    'core/door/unmovedWalk.mjs': 'the day that test runs over each version',
    'core/door/compare/eraseFuzz.mjs': 'a comparison tool',
    'core/door/compare/twin.mjs': 'a comparison tool',
    'core/door/__tests__/fields.test.js': 'a test',
    'core/door/__tests__/host.test.js': 'a test',
    'windows/rollup.config.mjs': 'a build configuration',
    'windows/server.test.mjs': 'a test',
    'salesforce/connect/hooks.test.mjs': 'a test',
    // The connector's entry points and their hooks run before the hooks that read TypeScript exist, so on Node 22.15 to 22.17
    // (which only have hooks) they must be plain JavaScript, at the paths the documented commands name.
    'salesforce/connect/hooks.mjs': 'runs before the hooks that read TypeScript exist',
    'salesforce/connect/kvell.mjs': 'an entry point (npm run kvell), plain JavaScript on every Node it runs on',
    'salesforce/connect/kvell-mcp.mjs': 'an entry point (npm run kvell:mcp), plain JavaScript on every Node it runs on'
};
test('no new JavaScript file appears in the connecting code: it is TypeScript, or listed here with its reason', () => {
    const inTests = (f) => f.split(path.sep).includes('__tests__');
    const known = Object.keys(STAYS_JAVASCRIPT).sort();
    expect(scripts.map((f) => f.split(path.sep).join('/')).filter((f) => !inTests(f) || STAYS_JAVASCRIPT[f]).sort()).toEqual(known);
    // Every file named here is there: a file moved or removed is taken off the list.
    for (const f of known) expect([f, fs.existsSync(path.join(root, f))]).toEqual([f, true]);
    // Test files that live in __tests__ are tests, whatever they are named.
    expect(scripts.filter(inTests).every((f) => /\.test\.js$/.test(f) || /fakeOrg\.js$/.test(f))).toBe(true);
    expect(typed.length).toBeGreaterThan(10);
});

test('every TypeScript file of the connecting code is checked, and has no JavaScript beside it that could go stale', () => {
    // A `*.ts` or `**/*.ts` pattern of tsconfig.json's include, as a test of a path.
    const unchecked = notIncluded(typed.map((f) => f.split(path.sep).join('/')), [...config.include, ...JSON.parse(read('tsconfig.node.json')).include].filter((p) => p.endsWith('.ts')));
    expect(unchecked).toEqual([]);
    // No build output is kept (a built file beside its source goes stale): nothing emitted, nothing beside the source.
    expect(config.compilerOptions.noEmit).toBe(true);
    for (const f of typed) for (const ext of ['.js', '.mjs', '.cjs']) expect([f, fs.existsSync(path.join(root, f.replace(/\.ts$/, ext)))]).toEqual([f, false]);
    expect(read('.gitignore')).not.toMatch(/^\*\.js$/m);
});

test('the checker takes only syntax that is erased: no enums, namespaces or parameter properties; types are imported as types', () => {
    expect(config.compilerOptions).toMatchObject({ erasableSyntaxOnly: true, verbatimModuleSyntax: true, allowImportingTsExtensions: true });
});

test('a relative import in TypeScript names its file as it is, with .ts, as Node reads it straight from the folder', () => {
    const bad = [];
    for (const f of typed) {
        const code = read(f);
        for (const m of code.matchAll(/^(?:import|export)\s[^;]*?\sfrom\s+'(\.[^']+)'/gm)) {
            const target = path.join(path.dirname(f), m[1]);
            if (!/\.(ts|mjs|js|json|wasm)$/.test(m[1]) || !fs.existsSync(path.join(root, target))) bad.push(`${f}: ${m[1]}`);
            if (/\.js$/.test(m[1]) && fs.existsSync(path.join(root, target.replace(/\.js$/, '.ts')))) bad.push(`${f}: ${m[1]} (is .ts now)`);
        }
    }
    expect(bad).toEqual([]);
});

/** A TypeScript text with its comments and strings emptied (line breaks kept), so what is left is code. */
function codeOnly(text) {
    return text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** The line numbers where the word `any` is code (in any type: `Record<string, any>`, `=> any`, `as any`) and no comment on the line or the three above starts `any:`. */
function unexplainedAny(text) {
    const lines = text.split('\n');
    const found = [];
    codeOnly(text).split('\n').forEach((code, i) => {
        if (/\bany\b/.test(code) && !lines.slice(Math.max(0, i - 3), i + 1).some((l) => /\bany:/.test(l))) found.push(i + 1);
    });
    return found;
}

test('the connecting code is never told to look away, and each `any` says why', () => {
    const silenced = typed.filter((f) => /@ts-(ignore|expect-error|nocheck)/.test(read(f)));
    expect(silenced).toEqual([]);
    const unexplained = typed.flatMap((f) => unexplainedAny(read(f)).map((n) => `${f}:${n}`));
    expect(unexplained).toEqual([]);
});

test('the `any` guard catches the word in every kind of type, and not in a comment or a string', () => {
    for (const planted of ['let a: any;', 'const b = c as any;', 'let d: Record<string, any> = {};', 'let e: Map<string, any>;', 'type F = () => any;', 'let g: Array<any>;', 'let h: any[];', 'function i(x: number | any) {}']) {
        expect([planted, unexplainedAny(`${planted}\n`)]).toEqual([planted, [1]]);
    }
    expect(unexplainedAny('// any thing\n/* any\n any */\nconst s = "any" + `any ${1}`;\n')).toEqual([]);
    expect(unexplainedAny('// any: JSON.parse answers any, narrowed below\nlet a: Record<string, any> = {};\n')).toEqual([]);
    expect(unexplainedAny('// any: why\n\n\n\n\nlet a: any;\n')).toEqual([6]);
});

describe('Node\'s globals are only for the files that run on Node', () => {
    const { execFileSync } = require('child_process');
    const os = require('os');

    /** The checker's answer for one planted file, held to the checks of the main tsconfig.json (or tsconfig.node.json). */
    function checkPlanted(name, code, configFile) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-planted-'));
        try {
            fs.writeFileSync(path.join(dir, name), code);
            fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ extends: path.join(root, configFile), include: [path.join(dir, name), ...(configFile === 'tsconfig.node.json' ? JSON.parse(read(configFile)).include : config.include).filter((p) => p.startsWith('core/types/')).map((p) => path.join(root, p))] }));
            execFileSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(dir, 'tsconfig.json')], { stdio: 'pipe' });
            return '';
        } catch (e) {
            return String(e.stdout);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }

    test('`process` in a screen or in the Cloudflare Worker is refused by the checker (TS2591), as it was before the Windows files had it', () => {
        for (const name of ['kvellPlantedScreen.ts', 'place.ts']) expect([name, checkPlanted(name, 'export const pid = process.pid;\n', 'tsconfig.json')]).toEqual([name, expect.stringContaining('TS2591')]);
        expect(checkPlanted('windowsOnly.ts', 'export const pid = process.pid;\n', 'tsconfig.node.json')).toBe('');
    });

    test('only the files that run on Node are checked with Node\'s declarations', () => {
        const node = JSON.parse(read('tsconfig.node.json'));
        expect(node.include).toEqual(expect.arrayContaining(['core/types/node/*.d.ts', 'windows/*.ts', 'salesforce/connect/*.ts']));
        expect(config.include.filter((p) => /node|windows|connect/.test(p))).toEqual([]);
        expect(read('package.json')).toMatch(/"types": "node node_modules\/typescript\/bin\/tsc -p tsconfig.json && node node_modules\/typescript\/bin\/tsc -p tsconfig.node.json"/);
    });
});

// ---------- the lint rules that read the types (D316) ----------

const LINT = path.join(root, 'node_modules', '.bin', 'oxlint');
const lint = (cwd, ...args) => {
    const { spawnSync } = require('child_process');
    const { status, stdout, stderr } = spawnSync(LINT, ['--type-aware', '--disable-nested-config', '-c', path.join(root, '.oxlintrc.json'), '--format', 'json', ...args], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (!stdout.trim().startsWith('{')) throw new Error(`oxlint did not run: ${stdout}${stderr}`);
    return { status, ...JSON.parse(stdout) };
};

// One mistake for each rule: a rule turned off, or a tool that stops reading the types, lets its mistake through.
const MISTAKES = {
    'no-floating-promises': 'async function save(): Promise<number> { return 1; }\nexport function go(): void { save(); }',
    'no-misused-promises': 'async function saved(): Promise<boolean> { return true; }\nexport function go(): string { if (saved()) return "yes"; return "no"; }',
    'await-thenable': 'export async function go(): Promise<number> { return await 1; }',
    'return-await': 'async function save(): Promise<number> { return 1; }\nexport async function go(): Promise<number> { try { return save(); } catch { return 0; } }',
    'no-meaningless-void-operator': 'function draw(): void {}\nexport function go(): void { void draw(); }',
    'only-throw-error': 'export function go(): void { throw "no"; }',
    'require-array-sort-compare': 'export const days = [10, 9].sort();',
    'restrict-plus-operands': 'export const go = (a: string, b: { c: number }): string => a + b;',
    'no-for-in-array': 'export function go(a: number[]): void { for (const i in a) console.log(i); }',
    'no-array-delete': 'export function go(a: number[]): void { delete a[0]; }',
    'no-implied-eval': 'export function go(): void { setTimeout("x()", 1); }',
    'switch-exhaustiveness-check': 'export function go(k: "a" | "b"): number { switch (k) { case "a": return 1; } return 0; }'
};

test('each lint rule that reads the types catches its planted mistake, and no rule is without one', () => {
    const os = require('os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-lint-'));
    try {
        fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, types: [], lib: ['ES2022', 'DOM'] }, include: ['*.ts'] }));
        for (const [rule, code] of Object.entries(MISTAKES)) fs.writeFileSync(path.join(dir, `${rule}.ts`), `${code}\n`);
        const { status, diagnostics } = lint(dir, '.');
        const caught = Object.keys(MISTAKES).filter((rule) => diagnostics.some((d) => d.code === `typescript(${rule})` && d.severity === 'error' && path.basename(d.filename) === `${rule}.ts`));
        expect(caught).toEqual(Object.keys(MISTAKES));
        expect(status).not.toBe(0);
    } finally {
        fs.rmSync(dir, { recursive: true });
    }
    const named = [...read('.oxlintrc.json').matchAll(/"typescript\/([\w-]+)": (?:"error"|\["error")/g)].map((m) => m[1]);
    expect(named.sort()).toEqual(Object.keys(MISTAKES).sort());
    // Nothing else in the file can turn one off for some files (`overrides`).
    const settings = JSON.parse(read('.oxlintrc.json').replace(/^\s*\/\/.*$/gm, ''));
    expect(Object.keys(settings).sort()).toEqual(['$schema', 'categories', 'ignorePatterns', 'plugins', 'rules']);
});

test('those rules read every .ts file, pass, run in `npm run lint`, and are never told to look away', () => {
    expect(JSON.parse(read('package.json')).scripts.lint).toBe('eslint . && oxlint --type-aware --disable-nested-config');
    const { execFileSync } = require('child_process');
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.ts'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && !f.endsWith('.d.ts') && fs.existsSync(path.join(root, f)));
    const { status, diagnostics, number_of_files } = lint(root);
    expect(diagnostics).toEqual([]);
    expect(status).toBe(0);
    expect(number_of_files).toBe(files.length);
    expect(files.filter((f) => /oxlint-disable|eslint-disable[^\n]*typescript/.test(read(f)))).toEqual([]);
});

test('the linter reads each .ts file with the settings that find its imports: the nearest tsconfig.json lists it', () => {
    // It takes the nearest tsconfig.json, never tsconfig.node.json: a file that one doesn't list is read with every c/… import
    // unknown, and a mistake made with one of them is missed (so windows and salesforce/connect each have their own).
    const { execFileSync } = require('child_process');
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.ts'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && !f.endsWith('.d.ts') && fs.existsSync(path.join(root, f)));
    const listed = {};
    const unlisted = files.filter((f) => {
        let dir = path.dirname(path.join(root, f));
        while (!fs.existsSync(path.join(dir, 'tsconfig.json'))) dir = path.dirname(dir);
        listed[dir] ??= execFileSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(dir, 'tsconfig.json'), '--listFilesOnly'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').map((l) => path.resolve(l.trim()));
        return !listed[dir].includes(path.join(root, f));
    });
    expect(files).toContain('windows/server.ts');
    expect(unlisted).toEqual([]);
});
