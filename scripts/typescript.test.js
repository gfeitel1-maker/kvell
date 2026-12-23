/**
 * The build step for Kvell's TypeScript (core/build/eraseTypes.cjs, docs/engineering/tickets.md T27): it only
 * erases types, so every line and column of the JavaScript is where it was in the file, decorators stay as
 * written, and what can't simply be erased is refused. One tool serves Rollup, Jest, Node run directly and the
 * linter; Wrangler bundles the Worker with its own, which erases the same types.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { erase, eraseTypes } = require('../core/build/eraseTypes.cjs');

const root = path.join(__dirname, '..');

/** Every `.ts` file of Kvell's own that is not a type declaration. */
function sources(dir = '', out = []) {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (!['node_modules', '.git', '.claude', 'dist', 'target', 'public', '.wrangler', 'coverage'].includes(e.name)) sources(p, out);
        } else if (/\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
    }
    return out;
}

test('every TypeScript file is erased in place: same length, same lines, only blanks where a type was', () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
        const text = fs.readFileSync(path.join(root, f), 'utf8');
        const out = erase(text);
        expect([f, out.length]).toEqual([f, text.length]);
        for (let i = 0; i < text.length; i++) {
            if (out[i] !== text[i] && out[i] !== ' ') throw new Error(`${f}: character ${i} is ${JSON.stringify(out[i])}, not a blank or the original ${JSON.stringify(text[i])}`);
        }
    }
});

test('what is erased leaves the JavaScript as it was, and decorators as written', () => {
    const out = erase("import type { A } from 'x';\nexport class K { declare d: A; @api a: number = 1; @api\n get b(): number { return (this.a as number)!; } }\n");
    expect(out.replace(/\s+/g, ' ').replace(/ ;/g, ';').trim()).toBe("export class K { @api a = 1; @api get b() { return (this.a ); } }");
});

test('what cannot simply be erased is refused, as the checker refuses it first (erasableSyntaxOnly)', () => {
    expect(() => erase('enum E { A }')).toThrow();
    expect(() => erase('namespace N { export const a = 1; }')).toThrow();
    expect(() => erase('class C { constructor(private a: number) {} }')).toThrow();
});

test('the Rollup plugin erases a .ts file and leaves any other as it is', async () => {
    const { rollup } = require('rollup');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-erase-'));
    try {
        fs.writeFileSync(path.join(dir, 'a.ts'), "import { b } from './b.ts';\nexport const a = (n: number): string => `${n}${b}`;\n");
        fs.writeFileSync(path.join(dir, 'b.ts'), 'export const b: string = "b";\n');
        const bundle = await rollup({ input: path.join(dir, 'a.ts'), plugins: [eraseTypes()], onwarn: () => {} });
        const { output } = await bundle.generate({ format: 'esm' });
        expect(output[0].code).toMatch(/const b\s+= "b";/);
        expect(output[0].code).toMatch(/const a = \(n\s*\)\s*=> `\$\{n\}\$\{b\}`;/);
        expect(output[0].code).not.toMatch(/number|string/);
        // JavaScript passes through untouched.
        expect(eraseTypes().transform('const a = 1;', path.join(dir, 'x.js'))).toBeNull();
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Node\'s own notice that its stripper is experimental is not printed, and any other warning still is', () => {
    const { spawnSync } = require('child_process');
    const run = (code) => spawnSync(process.execPath, ['-e', `const { erase } = require('./core/build/eraseTypes.cjs'); ${code}`], { cwd: root, encoding: 'utf8' });
    const quiet = run("erase('const a: number = 1;');");
    expect([quiet.status, quiet.stderr]).toEqual([0, '']);
    const other = run("erase('const a: number = 1;'); process.emitWarning('something else');");
    expect(other.stderr).toMatch(/something else/);
    expect(other.stderr).not.toMatch(/stripTypeScriptTypes/);
});

test('a Node that cannot run Kvell from its source is told so in a sentence, and this one is not', () => {
    const { spawnSync } = require('child_process');
    const here = spawnSync(process.execPath, ['core/build/needNode.cjs'], { cwd: root, encoding: 'utf8' });
    expect([here.status, here.stderr]).toEqual([0, '']);
    // The check is the one the npm script runs first, and says the version Kvell needs.
    expect(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.windows).toMatch(/^node core\/build\/needNode\.cjs && /);
    expect(fs.readFileSync(path.join(root, 'core/build/needNode.cjs'), 'utf8')).toMatch(/Kvell needs Node 22\.18 or newer/);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).engines.node).toBe('>=22.15.0');
});

// T30: a screen can be a .ts, so a test or tool that lists source files by ending must name .ts as well as .js,
// or the screen is quietly left out of what is held to every screen. The way to list them is scripts/lib/sourceFiles.js;
// a hand-written pattern that names `.js` alone is refused below unless it is on the short list with its reason.

/** The `.js`-only file patterns a line can hold: a regex ending in js (`/\.js$/`, `/\.[cm]?js$/`, `/\.(js|html)$/`), `.endsWith('.js')`, a glob `*.js`. */
const JS_ONLY = [/(?<!test)\\\.(?:\[cm\]\?|\[mc\]\?|m\?|\(m\|c\)\?|\(\?:m\|c\)\?|c?m?\??)js\)?\$/, /(?<!test)\\\.\((?:\?:)?(?:\w+\|)*js(?:\|\w+)*\)\$/, /\.endsWith\(\s*(['"`])\.[cm]?js\1\s*\)/, /\*\.(?:\{[\w,]*\}|[cm]?js)\b/];
/** What on a line (or the next) shows `.ts` is listed as well. */
const MENTIONS_TS = /\.ts\b|\[jt\]s|\[tj\]s|\bts\b|\|ts\b/;

/** The line numbers of a text that hold a `.js`-only pattern, with no `.ts` on the line or the next (comment lines are not patterns). */
function jsOnlyPatterns(text) {
    const lines = text.split('\n');
    return lines.flatMap((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return [];
        if (!JS_ONLY.some((re) => re.test(line))) return [];
        return MENTIONS_TS.test(`${line} ${lines[i + 1] ?? ''}`) ? [] : [i + 1];
    });
}

/**
 * The few patterns that name `.js` alone on purpose: [file, text of the line, why]. A tool that must read
 * only JavaScript says so here; a screen's files are never one of these.
 */
const JS_ONLY_ON_PURPOSE = [
    ['scripts/typescript.test.js', '', 'holds the planted examples and the patterns themselves'],
    ['scripts/types.test.js', "/\\.m?js$/.test(e.name)", 'finds the files that carry the `// @ts-check` marker, which only JavaScript has'],
    ['scripts/types.test.js', "config.include.filter((f) => /\\.m?js$/.test(f))", 'the JavaScript entries of `include` are the marked files'],
    ['scripts/types.test.js', "/\\.(m|c)?js$/.test(f)", 'lists the JavaScript left in the connecting code, to hold it to its list; the .ts is `typed` beside it'],
    ['scripts/types.test.js', "toMatch(/^\\*\\.js$/m)", 'the .gitignore must not hide built JavaScript'],
    ['scripts/types.test.js', "/\\.js$/.test(m[1]) && fs.existsSync", 'a `.js` import of a file that is `.ts` now is the fault being looked for'],
    ['scripts/types.test.js', '/fakeOrg\\.js$/.test(f)', 'the connecting code\'s fake org is a JavaScript file by rule'],
    ['scripts/skills.test.js', "/\\.m?js$/.test(f) && f !== path.join('scripts', 'skills.test.js')", 'looks for a flag in every script of the skills: scripts there are JavaScript'],
    ['skills/change/type-connecting-code/same-code.mjs', "/\\.m?js$/.test(file) && !out.some", 'the connecting code was JavaScript: a file removed with no TypeScript in its place is what it looks for'],
    ['skills/change/type-a-screen/same-code.mjs', "else if (!/\\.m?js$/.test(f)) verdict", 'a file that is not source is reported as changed; `.ts` screens are decided beside it'],
    ['skills/change/type-a-screen/same-code.mjs', "/\\.m?js$/.test(f) && bytesAt('HEAD'", 'the one place where a screen that became `.ts` is recognised from its `.js` on the base'],
    ['salesforce/connect/hooks.mjs', "url.endsWith('.js')", 'the `.js` branch, beside the `.ts` branch above it'],
    ['core/door/__tests__/host.test.js', '', 'a test'],
    ['skills/change/type-a-screen/same-code.test.mjs', "/\\.m?js$/.test(n)", 'the test lists the files of a copy it builds itself, all `.js`']
];

test('no test or tool lists source files by `.js` alone, unless it is on the short list with its reason', () => {
    const { sourcesUnder } = require('./lib/sourceFiles');
    const found = [];
    for (const dir of ['scripts', 'salesforce', 'core', 'skills', 'windows', 'cloudflare']) {
        for (const full of sourcesUnder(path.join(root, dir))) {
            const rel = path.relative(root, full).split(path.sep).join('/');
            if (rel.startsWith('core/engine/wasm/') || rel.startsWith('core/preview/dist/') || /\/compiled\.js$/.test(rel)) continue;
            const lines = fs.readFileSync(full, 'utf8').split('\n');
            for (const n of jsOnlyPatterns(lines.join('\n'))) {
                if (!JS_ONLY_ON_PURPOSE.some(([f, text]) => f === rel && lines[n - 1].includes(text))) found.push(`${rel}:${n}: ${lines[n - 1].trim()}`);
            }
        }
    }
    expect(found).toEqual([]);
    // The list holds only what is there: a file or line that is gone is taken off.
    for (const [f, text] of JS_ONLY_ON_PURPOSE) {
        const source = fs.readFileSync(path.join(root, f), 'utf8');
        expect([f, text, source.includes(text)]).toEqual([f, text, true]);
    }
});

test('the `.js`-only guard catches the patterns the review used, and not a pattern that names .ts as well (planted)', () => {
    const planted = [
        // A recursive walker.
        "return /\\.[cm]?js$/.test(e.name) ? [full] : [];",
        // A folder held in a variable, listed by `.js` alone.
        "const SCREENS = path.join(root, 'core/screens/lwc');\nfor (const f of fs.readdirSync(SCREENS)) if (f.endsWith('.js')) out.push(f);",
        "files.filter((f) => /\\.m?js$/.test(f))",
        "files.filter((f) => /\\.(js|html)$/.test(f))",
        "glob('core/screens/lwc/**/*.js')"
    ];
    for (const text of planted) expect([text, jsOnlyPatterns(text).length > 0]).toEqual([text, true]);
    for (const text of ["/\\.[jt]s$/.test(f)", "/\\.(js|ts|html)$/.test(f)", "f.endsWith('.js') || f.endsWith('.ts')", "// /\\.js$/ in a comment", "const { sourcesUnder } = require('./lib/sourceFiles');"]) {
        expect([text, jsOnlyPatterns(text)]).toEqual([text, []]);
    }
    // A pattern on the line above its `.ts` partner is read as listed (the partner follows on the next line).
    expect(jsOnlyPatterns("f.endsWith('.js') ||\n f.endsWith('.ts')")).toEqual([]);
    // Every kind of listing is also refused when it sits in the guard's own folders: a tool of a part, a skill's script.
    expect(jsOnlyPatterns("const a = 1;\nconst b = names.filter((n) => n.endsWith('.js'));\n")).toEqual([2]);
});
