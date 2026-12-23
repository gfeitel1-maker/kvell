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

// T30: a screen can be a .ts, so a test that lists a screen's files by ending must name .ts as well as .js,
// or the screen is quietly left out of what the test holds every screen to.
test('every test that lists the screens\' files by .js also lists .ts', () => {
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(__dirname);
    const bad = [];
    for (const name of fs.readdirSync(dir).filter((f) => /\.test\.js$/.test(f) && f !== 'typescript.test.js')) {
        const lines = fs.readFileSync(path.join(dir, name), 'utf8').split('\n');
        lines.forEach((line, i) => {
            if (!/readdirSync/.test(line) || !/\blwc\b|\bLWC\b/.test(line + (lines[i - 1] ?? ''))) return;
            const window = lines.slice(i, i + 4).join(' ');
            if (/\.js\b|\(js\|/.test(window) && !/\[jt\]s|\(js\|ts\||\|ts\|/.test(window)) bad.push(`${name}:${i + 1}`);
        });
    }
    expect(bad).toEqual([]);
});
