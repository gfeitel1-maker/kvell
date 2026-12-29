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

// D294: every screen is TypeScript. A `.js` source file in any lwc folder (outside its __tests__) is a screen left unconverted, or a stale one beside the
// `.ts` that replaced it (two sources for one screen, which deploy-copy.mjs refuses too).
test('no screen file or helper in any lwc folder is JavaScript', () => {
    expect(require('./lib/sourceFiles').screenJavaScript(root)).toEqual([]);
});

test('the guard sees a lone .js, a stale .js beside a helper\'s .ts, and an .mjs, and leaves a test and a .ts alone (planted)', () => {
    const { screenJavaScript } = require('./lib/sourceFiles');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-lwc-'));
    try {
        const put = (rel, text = 'export const a = 1;\n') => {
            fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
            fs.writeFileSync(path.join(dir, rel), text);
        };
        put('app/lwc/lone/lone.js');
        put('app/lwc/y/y.ts');
        put('app/lwc/y/helper.ts');
        put('app/lwc/y/helper.js');
        put('app/lwc/y/tool.mjs');
        put('app/lwc/y/__tests__/y.test.js');
        put('app/lwc/z/z.ts');
        for (const hidden of ['public', 'dist', 'target', 'coverage', '.screen-check']) put(`app/lwc/z/${hidden}/${hidden.replace('.', '')}.js`);
        put('app/other/not-a-screen.js');
        expect(screenJavaScript(dir)).toEqual(['app/lwc/lone/lone.js', 'app/lwc/y/helper.js', 'app/lwc/y/tool.mjs', 'app/lwc/z/.screen-check/screen-check.js', 'app/lwc/z/coverage/coverage.js', 'app/lwc/z/dist/dist.js', 'app/lwc/z/public/public.js', 'app/lwc/z/target/target.js']);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

// T30: a screen can be a .ts, so a test or tool that lists source files by ending must name .ts as well as .js,
// or the screen is quietly left out of what is held to every screen. The way to list them is scripts/lib/sourceFiles.js;
// a hand-written pattern that names `.js` alone is refused below unless it is on the short list with its reason.

/** The `.js`-only file patterns a line can hold: a regex ending in js (`/\.js$/`, `/\.[cm]?js$/`, `/\.(js|html)$/`), `.endsWith('.js')`, a glob `*.js`. */
const JS_ONLY = [/(?<!test)\\\.(?:\[cm\]\?|\[mc\]\?|m\?|\(m\|c\)\?|\(\?:m\|c\)\?|c?m?\??)js\)?\$/, /(?<!test)\\\.\((?:\?:)?(?:\w+\|)*js(?:\|\w+)*\)\$/, /\.endsWith\(\s*(['"`])\.[cm]?js\1\s*\)/, /\*\.(?:\{[\w,]*\}|[cm]?js)\b/,
    // path.extname(f) === '.js'; slice(-3) === '.js'; split('.').pop() === 'js'; a regex that is only /\.js/ with no end.
    /extname\([^)]*\)\s*[!=]==?\s*(['"`])\.?[cm]?js\1/, /slice\(\s*-[34]\s*\)\s*[!=]==?\s*(['"`])\.[cm]?js\1/, /split\(\s*(['"`])\.\1\s*\)\.pop\(\)\s*[!=]==?\s*(['"`])[cm]?js\2/, /(?<![\w\\])\/\\\.[cm]?js\/[a-z]*\.test\(/
];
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
 * The few patterns that name `.js` alone on purpose, and why: scripts/lib/jsOnlyOnPurpose.json, [file, text of the line, reason]
 * each (a JSON file, so this guard's own text holds no pattern for itself to trip on). Every entry has a non-empty text and a reason.
 * A tool that must read only JavaScript says so there; a screen's files are never one of these.
 */
const JS_ONLY_ON_PURPOSE = JSON.parse(fs.readFileSync(path.join(root, 'scripts/lib/jsOnlyOnPurpose.json'), 'utf8'));
const EXAMPLES = JSON.parse(fs.readFileSync(path.join(root, 'scripts/lib/jsOnlyExamples.json'), 'utf8'));

test('no test or tool lists source files by `.js` alone, unless it is on the short list with its reason', () => {
    const { sourcesUnder } = require('./lib/sourceFiles');
    const found = [];
    for (const dir of ['scripts', 'salesforce', 'core', 'skills', 'windows', 'cloudflare']) {
        for (const full of sourcesUnder(path.join(root, dir))) {
            const rel = path.relative(root, full).split(path.sep).join('/');
            if (rel.startsWith('core/engine/wasm/') || rel.startsWith('core/preview/dist/') || path.basename(rel) === 'compiled.js') continue;
            const lines = fs.readFileSync(full, 'utf8').split('\n');
            for (const n of jsOnlyPatterns(lines.join('\n'))) {
                if (!JS_ONLY_ON_PURPOSE.some(({ file, text }) => file === rel && lines[n - 1].includes(text))) found.push(`${rel}:${n}: ${lines[n - 1].trim()}`);
            }
        }
    }
    expect(found).toEqual([]);
});

test('the short list holds only what is there, each with a text and a reason (none with an empty text, which would excuse a whole file)', () => {
    expect(JS_ONLY_ON_PURPOSE.length).toBeGreaterThan(0);
    for (const { file, text, why } of JS_ONLY_ON_PURPOSE) {
        expect([file, typeof text === 'string' && text.length > 5, typeof why === 'string' && why.length > 10]).toEqual([file, true, true]);
        expect([file, text, fs.readFileSync(path.join(root, file), 'utf8').includes(text)]).toEqual([file, text, true]);
    }
});

test('the `.js`-only guard catches every pattern the review used, and not one that names .ts as well (planted)', () => {
    expect(EXAMPLES.caught.length).toBeGreaterThanOrEqual(10);
    for (const text of EXAMPLES.caught) expect([text, jsOnlyPatterns(text).length > 0]).toEqual([text, true]);
    for (const text of EXAMPLES.passed) expect([text, jsOnlyPatterns(text)]).toEqual([text, []]);
    // A pattern on the line above its `.ts` partner is read as listed (the partner follows on the next line); one two lines away is not.
    expect(jsOnlyPatterns("f.endsWith('.js') ||\n f.endsWith('.ts')")).toEqual([]);
    expect(jsOnlyPatterns(`const a = 1;\n${EXAMPLES.caught[0]}\n`)).toEqual([2]);
    expect(jsOnlyPatterns('')).toEqual([]);
});

// ---------- a screen file named by its path (T31): every screen file is `.ts`, so a `.js` name of one is stale ----------

/**
 * The `.js` names in a text that point at a file now written `.ts`, as [name, line text]. A name with a folder in it (`kvellImport/importPlan` and `cloudflare/trial/kept`, each with its old ending) is stale when no such `.js` is there from the root or from an `lwc` folder and the `.ts` is; a bare name
 * (`screens`, with its old ending) is stale when no `.js` of that name is anywhere in Kvell and a `.ts` of it is in an `lwc` folder.
 */
function staleJsNames(text, { root: base, lwcs, allJs, lwcBases }) {
    const found = [];
    text.split('\n').forEach((line) => {
        for (const m of line.matchAll(/(?<![\w./-])((?:[\w.-]+\/)*[\w.-]+)\.js(?![\w-])/g)) {
            const name = m[1];
            const stale = name.includes('/')
                ? ![base, ...lwcs].some((dir) => allJs.has(path.relative(base, path.join(dir, `${name}.js`)).split(path.sep).join('/')))
                    && [base, ...lwcs].some((dir) => fs.existsSync(path.join(dir, `${name}.ts`)))
                : !allJs.has(`${name}.js`) && lwcBases.has(name);
            if (stale) found.push([`${name}.js`, line]);
        }
    });
    return found;
}

function staleContext() {
    const { walk, screenTypeScript, lwcFolders } = require('./lib/sourceFiles');
    const allJs = new Set();
    for (const f of walk(root, { keep: (n) => /\.[cm]?js$/.test(n) })) {
        const rel = path.relative(root, f).split(path.sep).join('/');
        allJs.add(rel);
        allJs.add(path.basename(rel));
    }
    const lwcBases = new Set(screenTypeScript(root).map((f) => path.basename(f, '.ts')));
    return { root, lwcs: lwcFolders(root), allJs, lwcBases };
}

test('no file of Kvell (screens and Salesforce\'s kvellPart included, history in tickets.md left out) names a screen file by its old `.js`', () => {
    const { walk } = require('./lib/sourceFiles');
    const context = staleContext();
    const files = walk(root, { keep: (n) => /\.(?:[cm]?js|ts|md|json|ya?ml)$/.test(n) && !/\.d\.ts$/.test(n) && n !== 'package-lock.json' })
        .filter((f) => !f.includes(`${path.sep}.screen-check`) && path.relative(root, f).split(path.sep).join('/') !== 'docs/engineering/tickets.md');
    expect(files.length).toBeGreaterThan(300);
    const stale = [];
    for (const f of files) {
        for (const [name, line] of staleJsNames(fs.readFileSync(f, 'utf8'), context)) stale.push(`${path.relative(root, f)}: ${name}: ${line.trim().slice(0, 90)}`);
    }
    expect(stale).toEqual([]);
});

test('the guard on old names catches each kind a review found, and leaves a name that is still a `.js` alone (planted)', () => {
    const js = '.js';
    const context = {
        root: '/r', lwcs: ['/r/core/screens/lwc'],
        allJs: new Set(['core/preview/part.js', 'part.js', 'core/screens/lwc/kvellApp/__tests__/kvellApp.test.js', 'kvellApp.test.js']),
        lwcBases: new Set(['screens', 'kvellPart', 'programs', 'leaveRequests'])
    };
    const fake = (text) => staleJsNames(text, { ...context, root: '/nonexistent-root-for-the-test' }).map((x) => x[0]);
    // A bare helper name, from a comment in a screen.
    expect(fake(`// the navigation fields (screens${js})`)).toEqual([`screens${js}`]);
    expect(fake(`// \`programs${js}\` and \`leaveRequests${js}\``)).toEqual([`programs${js}`, `leaveRequests${js}`]);
    // A bare name that is a real `.js` somewhere, a test, and a name that is no screen's.
    expect(fake(`core/preview/part${js}, kvellApp.test${js}, rollup.config${js}`)).toEqual([]);
}
);

test('a name with a folder in it is stale only when the `.ts` is there and the `.js` is not (planted, on disk)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-names-'));
    try {
        const put = (rel) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), 'x\n'); };
        put('salesforce/lwc/kvellPart/kvellPart.ts');
        put('cloudflare/trial/kept.ts');
        put('core/screens/lwc/kvellImport/importPlan.ts');
        put('core/preview/part.js');
        const js = '.js';
        const context = { root: dir, lwcs: [path.join(dir, 'core/screens/lwc'), path.join(dir, 'salesforce/lwc')], allJs: new Set(['core/preview/part.js', 'part.js']), lwcBases: new Set(['kvellPart', 'importPlan']) };
        const names = (text) => staleJsNames(text, context).map((x) => x[0]);
        expect(names(`salesforce/lwc/kvellPart/kvellPart${js} and kvellPart/kvellPart${js}`)).toEqual([`salesforce/lwc/kvellPart/kvellPart${js}`, `kvellPart/kvellPart${js}`]);
        expect(names(`cloudflare/trial/kept${js} and kvellImport/importPlan${js}`)).toEqual([`cloudflare/trial/kept${js}`, `kvellImport/importPlan${js}`]);
        expect(names(`core/preview/part${js} and lwc/notAScreen/x${js}`)).toEqual([]);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('every shared screen bundle has the deployment metadata for its erased JavaScript', () => {
    const lwc = path.join(root, 'core/screens/lwc');
    const bundles = fs.readdirSync(lwc, { withFileTypes: true }).filter(entry => entry.isDirectory());
    expect(bundles.length).toBeGreaterThan(0);
    expect(bundles.map(entry => entry.name).filter(name =>
        !fs.existsSync(path.join(lwc, name, name + '.js-meta.xml'))
    )).toEqual([]);
});
