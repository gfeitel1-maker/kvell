import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { copyVerdicts, sameCode } from './same-code.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');

const before = `import { LightningElement, api } from 'lwc';
export default class Box extends LightningElement {
    @api records;
    get count() { return this.records.rooms.length; }
}
`;

test('types written as comments, and a cast in brackets, are the same code', () => {
    const after = `// @ts-check
/** @import { Records } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
export default class Box extends LightningElement {
    /** @type {Records | undefined} */
    @api records;
    /** @returns {number} */
    get count() {
        return /** @type {Records} */ (this.records).rooms.length;
    }
}
`;
    assert.equal(sameCode(before, after), true);
});

test('a change of one character in the code is caught', () => {
    assert.equal(sameCode(before, before.replace('rooms', 'room')), false);
    assert.equal(sameCode(before, before.replace('.length', '?.length')), false);
    assert.equal(sameCode('const a = 1;', 'const a = 2;'), false);
    assert.equal(sameCode("const a = 'x';", "const a = 'y';"), false);
    assert.equal(sameCode('const a = 1n;', 'const a = 2n;'), false);
});

test('brackets around the left side of = are code: they change the name a function gets', () => {
    assert.equal(sameCode('let x; x = function () {};', 'let x; (x) = function () {};'), false);
    assert.equal(sameCode('let a; [a = function () {}] = [];', 'let a; [(a) = function () {}] = [];'), false);
    assert.equal(sameCode('let a; ({ b: a = () => 1 } = {});', 'let a; ({ b: (a) = () => 1 } = {});'), false);
    assert.equal(sameCode('let x; x = () => 1;', 'let x; x = /** @type {() => number} */ (() => 1);'), true);
});

test('every JavaScript file Salesforce deploys parses, so none falls outside the check', () => {
    const folders = JSON.parse(readFileSync(join(root, 'sfdx-project.json'), 'utf8')).packageDirectories.map((d) => d.path).filter((p) => existsSync(join(root, p))); // all but the folder that is never there (deploy-copy.mjs)
    const walk = (dir) =>
        readdirSync(dir).flatMap((n) => {
            const p = join(dir, n);
            if (statSync(p).isDirectory()) return walk(p);
            return /\.m?js$/.test(n) ? [p] : [];
        });
    const files = folders.flatMap((f) => walk(join(root, f)));
    assert.ok(files.length > 50);
    for (const f of files) {
        const text = readFileSync(f, 'utf8');
        assert.equal(sameCode(text, text), true, f);
    }
});

test('run from a folder with a space: comments pass; a rename, an odd file name or a .forceignore change fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'same code '));
    try {
        // The script in a folder with a space, finding its packages through node_modules beside it.
        mkdirSync(join(dir, 'tool kit'));
        copyFileSync(join(here, 'same-code.mjs'), join(dir, 'tool kit', 'same-code.mjs'));
        symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
        const repo = join(dir, 'the repo');
        const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: repo, stdio: 'pipe' });
        mkdirSync(join(repo, 'pkg', 'lwc', 'a'), { recursive: true });
        writeFileSync(join(repo, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: 'pkg' }] }));
        writeFileSync(join(repo, 'pkg', 'lwc', 'a', 'a.js'), 'export const a = 1;\n');
        writeFileSync(join(repo, 'pkg', 'lwc', 'a', 'é.js'), 'export const e = 1;\n');
        writeFileSync(join(repo, '.forceignore'), '**/jsconfig.json\n');
        g('init', '-q', '-b', 'base');
        g('add', '-A');
        g('commit', '-q', '-m', 'base');
        const run = () => spawnSync('node', [join(dir, 'tool kit', 'same-code.mjs'), 'base'], { cwd: repo, encoding: 'utf8' });
        const change = (edit) => {
            g('checkout', '-q', '-B', 'work', 'base');
            edit();
            g('add', '-A');
            g('commit', '-q', '-m', 'work');
            return run();
        };

        let r = change(() => writeFileSync(join(repo, 'pkg', 'lwc', 'a', 'a.js'), '// @ts-check\n/** @type {number} */\nexport const a = 1;\n'));
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.match(r.stdout, /same code: pkg\/lwc\/a\/a\.js\nComments only\./);

        r = change(() => g('mv', 'pkg/lwc/a/a.js', 'a.js'));
        assert.equal(r.status, 1, r.stdout);
        assert.match(r.stdout, /removed: pkg\/lwc\/a\/a\.js/);

        r = change(() => writeFileSync(join(repo, 'pkg', 'lwc', 'a', 'é.js'), 'export const e = 2;\n'));
        assert.equal(r.status, 1, r.stdout);
        assert.match(r.stdout, /code changed: pkg\/lwc\/a\/é\.js/);

        r = change(() => {
            writeFileSync(join(repo, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: './pkg/' }] }));
            g('add', '-A');
            g('commit', '-q', '-m', 'a folder written as ./pkg/');
            g('branch', '-f', 'base');
            writeFileSync(join(repo, 'pkg', 'lwc', 'a', 'a.js'), 'export const a = 3;\n');
        });
        assert.equal(r.status, 1, r.stdout);
        assert.match(r.stdout, /code changed: pkg\/lwc\/a\/a\.js/);

        r = change(() => writeFileSync(join(repo, '.forceignore'), ''));
        assert.equal(r.status, 1, r.stdout);
        assert.match(r.stdout, /changed \(what Salesforce deploys\): \.forceignore/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('--copy: a file that is only in the copy (untracked, so on no commit) fails it; the project file without its stop-folder entry does not', () => {
    const dir = mkdtempSync(join(tmpdir(), 'same-code-copy-'));
    const was = process.cwd();
    try {
        const repo = join(dir, 'repo');
        const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: repo, stdio: 'pipe' });
        mkdirSync(join(repo, 'pkg', 'lwc', 'a'), { recursive: true });
        writeFileSync(join(repo, 'sfdx-project.json'), '{"packageDirectories":[{"path":"pkg"}]}');
        writeFileSync(join(repo, '.forceignore'), '');
        writeFileSync(join(repo, 'pkg', 'lwc', 'a', 'a.js'), 'export const a = 1;\n');
        g('init', '-q', '-b', 'base');
        g('add', '-A');
        g('commit', '-q', '-m', 'base');
        // The project file as the repository has it later: with the folder that stops a deploy from it.
        writeFileSync(join(repo, 'sfdx-project.json'), '{"packageDirectories":[{"path":"pkg"}, { "path": "not-here" }]}');
        g('add', '-A');
        g('commit', '-q', '-m', 'the stop');
        g('branch', 'base2');
        g('checkout', '-q', '-b', 'work');
        // What deploy-copy.mjs does, in its plainest form: what is on disk, the project file without the stop entry.
        const makeCopy = (from, out) => {
            cpSync(join(from, 'pkg'), join(out, 'pkg'), { recursive: true });
            writeFileSync(join(out, 'sfdx-project.json'), '{"packageDirectories":[{"path":"pkg"}]}');
            copyFileSync(join(from, '.forceignore'), join(out, '.forceignore'));
        };
        process.chdir(repo);
        // Same as the base (the project file differs by the stop entry alone).
        let found = copyVerdicts(makeCopy, 'base2', 'not-here');
        assert.deepEqual(found.filter((f) => f.verdict !== 'same bytes'), [], 'nothing but the same bytes');
        // Without being told about the entry, the project file reads as changed.
        assert.ok(copyVerdicts(makeCopy, 'base2').some((f) => f.file === 'sfdx-project.json' && f.verdict === 'changed'));
        // A file only on disk, never added: it would be sent, and is on no commit.
        writeFileSync(join(repo, 'pkg', 'lwc', 'a', 'secret.js'), 'export const s = 1;\n');
        found = copyVerdicts(makeCopy, 'base2', 'not-here');
        assert.deepEqual(found.filter((f) => f.verdict !== 'same bytes'), [{ file: 'pkg/lwc/a/secret.js', verdict: 'only in the copy: not committed (untracked, or ignored by git), so on no commit' }]);
        // The command ends with a failure for it, in the tool itself (the verdicts that are not "same" fail it).
        assert.ok(found.some((f) => f.verdict !== 'same bytes' && !f.verdict.startsWith('same code')));
    } finally {
        process.chdir(was);
        rmSync(dir, { recursive: true, force: true });
    }
});
