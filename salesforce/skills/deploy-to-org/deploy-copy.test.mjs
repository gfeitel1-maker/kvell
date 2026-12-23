// The copy Salesforce is sent (deploy-copy.mjs, T30): what is sent is what the repository holds, a screen written
// in TypeScript as its erased JavaScript, and anything that could leave a screen out or send a stale one stops
// the copy. Nothing here talks to Salesforce.
import { test } from 'node:test';
import process from 'node:process';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOT_HERE, copyFolder, deployFolders, makeCopy } from './deploy-copy.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const script = join(here, 'deploy-copy.mjs');

/** A scratch folder, removed after `use`. */
function scratch(use) {
    const dir = mkdtempSync(join(tmpdir(), 'kvell-copy-test-'));
    try {
        return use(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
const put = (root, file, text = '') => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
};

test('the repository\'s copy has every file of every deploy folder, each screen\'s .ts as its .js, and no .ts', () => {
    scratch((dir) => {
        const out = join(dir, 'copy');
        const made = makeCopy(repo, out);
        const folders = deployFolders(JSON.parse(readFileSync(join(repo, 'sfdx-project.json'), 'utf8'))).map((d) => d.path);
        const all = (root) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(root.length + 1));
        for (const folder of folders) {
            const want = all(join(repo, folder)).map((f) => f.replace(/\.ts$/, '.js')).sort();
            assert.deepEqual(all(join(out, folder)).sort(), want, folder);
        }
        assert.ok(made.length >= 1, 'at least the one screen written in TypeScript');
        for (const [from, to] of made) {
            assert.ok(existsSync(join(repo, from)) && !existsSync(join(repo, to)), `${to} is only in the copy, never beside its .ts`);
            const js = readFileSync(join(out, to), 'utf8');
            assert.ok(!/:\s*string\b|\bas ShadowRoot\b/.test(js), `${to} has its types erased`);
            // A decorator and a class field stay as the source wrote them: Salesforce's compiler reads them.
            if (/@api/.test(readFileSync(join(repo, from), 'utf8'))) assert.match(js, /@api\s+\w+\s*=/);
        }
        assert.equal(readFileSync(join(out, '.forceignore'), 'utf8'), readFileSync(join(repo, '.forceignore'), 'utf8'));
        // The project file the CLI is sent: the repository's, without the folder that stops a deploy from the repository.
        const sent = JSON.parse(readFileSync(join(out, 'sfdx-project.json'), 'utf8'));
        const ours = JSON.parse(readFileSync(join(repo, 'sfdx-project.json'), 'utf8'));
        assert.deepEqual(sent.packageDirectories.map((d) => d.path), ours.packageDirectories.map((d) => d.path).filter((p) => p !== NOT_HERE));
        assert.deepEqual({ ...sent, packageDirectories: 0 }, { ...ours, packageDirectories: 0 });
        for (const d of sent.packageDirectories) assert.ok(existsSync(join(out, d.path)), `${d.path} is in the copy`);
    });
});

test('a .ts directly in a screen\'s folder (its own or a helper) is erased; a .ts anywhere else stops the copy', () => {
    scratch((dir) => {
        put(dir, 'repo/pkg/main/default/lwc/aThing/aThing.ts', 'export default 1;');
        put(dir, 'repo/pkg/main/default/lwc/aThing/helper.ts', 'export const x: number = 1;');
        const made = copyFolder(join(dir, 'repo'), 'pkg', join(dir, 'out'));
        assert.deepEqual(made.map(([, to]) => to).sort(), ['pkg/main/default/lwc/aThing/aThing.js', 'pkg/main/default/lwc/aThing/helper.js']);
        for (const [file, words] of [['repo2/pkg/classes/Thing.ts', /Thing\.ts is TypeScript/], ['repo3/pkg/lwc/a/sub/b.ts', /b\.ts is TypeScript/], ['repo4/pkg/lwc/a/b.d.ts', /b\.d\.ts is TypeScript/], ['repo5/pkg/lwc/a/__tests__/t.ts', /t\.ts is TypeScript/], ['repo6/pkg/lwc/x.ts', /x\.ts is TypeScript/]]) {
            put(dir, file, 'export const x = 1;');
            assert.throws(() => copyFolder(join(dir, file.split('/')[0]), 'pkg', join(dir, `out-${file.split('/')[0]}`)), words, file);
        }
    });
});

test('a .js beside the .ts it would come from stops the copy: one source, no stale copy', () => {
    scratch((dir) => {
        put(dir, 'repo/pkg/lwc/aThing/aThing.ts', 'export default 1;');
        put(dir, 'repo/pkg/lwc/aThing/aThing.js', 'export default 0;');
        assert.throws(() => copyFolder(join(dir, 'repo'), 'pkg', join(dir, 'out')), /made twice/);
    });
});

test('a package folder that isn\'t there stops the copy', () => {
    scratch((dir) => {
        mkdirSync(join(dir, 'repo'));
        assert.throws(() => copyFolder(join(dir, 'repo'), 'pkg', join(dir, 'out')), /isn't there/);
    });
});

test('a .ts screen is erased by the build step, so the copy holds the code its types leave', () => {
    scratch((dir) => {
        put(dir, 'repo/pkg/lwc/aThing/aThing.ts', "import { api } from 'lwc';\nexport default class A {\n    @api label: string = 'x';\n    pick(e: CustomEvent): void {\n        e.stopPropagation();\n    }\n}\n");
        put(dir, 'repo/pkg/lwc/aThing/aThing.html', '<template></template>');
        const made = copyFolder(join(dir, 'repo'), 'pkg', join(dir, 'out'));
        assert.deepEqual(made, [['pkg/lwc/aThing/aThing.ts', 'pkg/lwc/aThing/aThing.js']]);
        const js = readFileSync(join(dir, 'out/pkg/lwc/aThing/aThing.js'), 'utf8');
        assert.match(js, /@api label\s+= 'x';/);
        assert.equal(js.split("\n").length, 8, 'every line stays where it was');
        assert.equal(readFileSync(join(dir, 'out/pkg/lwc/aThing/aThing.html'), 'utf8'), '<template></template>');
    });
});

test('deploying without naming the org sends nothing and says so', () => {
    const r = spawnSync(process.execPath, [script, 'deploy', '--dry-run'], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Name the org/);
    assert.equal(spawnSync(process.execPath, [script, 'deploy', '--target-org'], { encoding: 'utf8' }).status, 1);
    assert.equal(spawnSync(process.execPath, [script, 'unknown'], { encoding: 'utf8' }).status, 1);
});

test('`make` writes a copy outside the repository, to a folder that isn\'t there yet', () => {
    scratch((dir) => {
        const out = join(dir, 'copy');
        assert.match(execFileSync(process.execPath, [script, 'make', out], { encoding: 'utf8' }), /kvellMonth\.js/);
        assert.ok(existsSync(join(out, 'core/screens/lwc/kvellMonth/kvellMonth.js')));
        assert.equal(spawnSync(process.execPath, [script, 'make', out], { encoding: 'utf8' }).status, 1);
        assert.equal(spawnSync(process.execPath, [script, 'make', join(repo, 'inside-the-repo')], { encoding: 'utf8' }).status, 1);
        assert.ok(!existsSync(join(repo, 'inside-the-repo')));
    });
});

test('no screen has a .js beside its .ts in the repository', () => {
    const lwc = join(repo, 'core/screens/lwc');
    for (const dir of readdirSync(lwc)) assert.ok(!(existsSync(join(lwc, dir, `${dir}.ts`)) && existsSync(join(lwc, dir, `${dir}.js`))), dir);
});

test('deploy runs `sf project deploy start` with the options, inside a fresh copy that holds the .js and is gone afterwards', () => {
    scratch((dir) => {
        // A stand-in for sf that only says where it ran and what it was given.
        put(dir, 'bin/sf', '#!/bin/sh\necho "ARGS $*"\necho "CWD $(pwd)"\nls core/screens/lwc/kvellMonth\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        const r = spawnSync(process.execPath, [script, 'deploy', '--target-org', 'kvell', '--dry-run'], { encoding: 'utf8', env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` } });
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /ARGS project deploy start --target-org kvell --dry-run/);
        assert.match(r.stdout, /kvellMonth\.js/);
        assert.doesNotMatch(r.stdout.split('CWD')[1], /kvellMonth\.ts/);
        const cwd = /CWD (.+)/.exec(r.stdout)[1];
        assert.ok(!cwd.startsWith(repo), 'not inside the repository');
        assert.ok(!existsSync(cwd), 'the copy is removed after the deploy');
    });
});

test('a plain `sf project deploy start` in the repository is stopped by us: its project file ends with a package folder that is never there', () => {
    const project = JSON.parse(readFileSync(join(repo, 'sfdx-project.json'), 'utf8'));
    const last = project.packageDirectories[project.packageDirectories.length - 1];
    assert.equal(last.path, NOT_HERE);
    assert.equal(project.packageDirectories.filter((d) => d.path === NOT_HERE).length, 1);
    assert.ok(!existsSync(join(repo, NOT_HERE)), 'nothing may be made at that path');
    // Every other folder is real, so Jest (which reads this file by this name) finds the screens.
    for (const d of project.packageDirectories.slice(0, -1)) assert.ok(existsSync(join(repo, d.path)), d.path);
    assert.ok(project.packageDirectories[0].default, 'the default folder stays first');
});
