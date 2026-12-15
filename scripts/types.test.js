/**
 * The screens in TypeScript (the Rust plan's step 3, D172): types written as comments the TypeScript
 * checker reads, so the screens stay JavaScript and nothing new is built or deployed
 * (skills/change/type-a-screen). These hold the checker to the screens: every screen file it can be
 * asked about, every file marked typed is checked, and a type error fails a pull request.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const lwc = path.join('core', 'screens', 'lwc');
const config = JSON.parse(read('tsconfig.json'));

test('the checker finds every screen module by the name the screens import it by (c/…)', () => {
    const modules = fs
        .readdirSync(path.join(root, lwc))
        .filter((n) => fs.existsSync(path.join(root, lwc, n, `${n}.js`)))
        .sort();
    const paths = config.compilerOptions.paths;
    const named = Object.keys(paths).filter((k) => k.startsWith('c/'));
    expect(named.sort()).toEqual(modules.map((n) => `c/${n}`));
    for (const n of modules) expect([n, paths[`c/${n}`]]).toEqual([n, [`./${lwc}/${n}/${n}.js`]]);
    expect(paths['kvell/types']).toEqual(['./core/types/kvell.d.ts']);
});

/** The comments, blank lines and the marker before a file's first statement: where TypeScript obeys `// @ts-check`. */
function leadingComments(text) {
    let rest = text;
    let head = '';
    for (;;) {
        const m = /^(\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(rest);
        if (!m) return head;
        head += m[0];
        rest = rest.slice(m[0].length);
    }
}

/** Every .js and .mjs file of Kvell's own (not packages, builds or worktrees). */
function sources(dir = '', out = []) {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (!['node_modules', '.git', '.claude', 'dist', 'target', 'public', '.wrangler', 'coverage', '.sf', '.sfdx'].includes(e.name)) sources(p, out);
        } else if (/\.m?js$/.test(e.name)) out.push(p);
    }
    return out;
}

test('every file marked typed is checked, strictly, and only those', () => {
    const marked = sources().filter((f) => /^\/\/ @ts-check$/m.test(read(f)));
    const checked = config.include.filter((f) => /\.m?js$/.test(f));
    expect(marked.length).toBeGreaterThan(0);
    expect(checked.sort()).toEqual(marked.sort());
    // TypeScript obeys the marker only before the first statement: one further down checks nothing.
    const late = marked.filter((f) => !/^\/\/ @ts-check$/m.test(leadingComments(read(f))));
    expect(late).toEqual([]);
    expect(config.include).toContain('core/types/*.d.ts');
    expect(config.compilerOptions).toMatchObject({
        strict: true,
        noEmit: true,
        allowJs: true,
        checkJs: false,
        // The shared types are checked too: a mistake there would quietly read as `any`.
        skipLibCheck: false,
        // A misspelt field on a type that also takes other fields is caught.
        noPropertyAccessFromIndexSignature: true
    });
    // The checker is never told to look away.
    const silenced = marked.filter((f) => /@ts-(ignore|expect-error|nocheck)/.test(read(f)));
    expect(silenced).toEqual([]);
});

test('every `any` in a typed file or the shared types says why, in a comment starting "any:"', () => {
    const files = [...config.include.filter((f) => /\.m?js$/.test(f)), ...fs.readdirSync(path.join(root, 'core', 'types')).map((f) => path.join('core', 'types', f))];
    const unexplained = [];
    for (const f of files) {
        const lines = read(f).split('\n');
        lines.forEach((line, i) => {
            const typed = /\{[^}]*\bany\b[^}]*\}/.test(line) || (f.endsWith('.d.ts') && /:\s*any\b|\bany\[\]|<any>/.test(line));
            if (typed && !lines.slice(Math.max(0, i - 3), i + 1).some((l) => /\bany:/.test(l))) unexplained.push(`${f}:${i + 1}`);
        });
    }
    expect(unexplained).toEqual([]);
});

test('a type error fails a pull request, and the Mac tries the same check', () => {
    expect(JSON.parse(read('package.json')).scripts.types).toBe('tsc -p tsconfig.json');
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
    for (const key of ['demo', 'small', 'split', 'messy']) {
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
