// The copy Salesforce is sent (deploy-copy.mjs, T30): what is sent is what the repository holds, a screen written
// in TypeScript as its erased JavaScript, and anything that could leave a screen out or send a stale one stops
// the copy. Nothing here talks to Salesforce.
import { test } from 'node:test';
import { clearTimeout, setTimeout } from 'node:timers';
import process from 'node:process';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOT_HERE, copyFolder, deployFolders, inTemporaryFolder, makeCopy, makeCopyOrClean, nodeProblem, readOptions } from './deploy-copy.mjs';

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
        const r = spawnSync(process.execPath, [script, 'deploy', '--this-node-anyway', '-o', 'kvell', '--dry-run'], { encoding: 'utf8', env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` } });
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /ARGS project deploy start --target-org kvell --dry-run\n/);
        // Our own line is on stderr, so the CLI's `--json` answer on stdout stays whole.
        assert.match(r.stderr, /Sending a fresh copy/);
        assert.doesNotMatch(r.stdout, /Sending a fresh copy/);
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

// ---------- the options, the org, the paths ----------

const here2 = { cwd: '/work/elsewhere', repo: '/work/kvell' };

test('the org is named once, as kvell, in any of the CLI\'s ways of writing it; any other needs --other-org in words', () => {
    for (const given of [['--target-org', 'kvell'], ['-o', 'kvell'], ['--target-org=kvell'], ['-o=kvell']]) {
        assert.deepEqual(readOptions([...given, '--dry-run'], here2).args, ['--target-org', 'kvell', '--dry-run'], given.join(' '));
    }
    assert.throws(() => readOptions(['--dry-run'], here2), /Name the org/);
    assert.throws(() => readOptions(['--target-org'], here2), /needs a value/);
    assert.throws(() => readOptions(['-o', '--dry-run'], here2), /needs a value/);
    assert.throws(() => readOptions(['--target-org', 'kvell', '-o', 'kvell'], here2), /named 2 times/);
    assert.throws(() => readOptions(['--target-org', 'kvell', '--target-org=maple'], here2), /named 2 times/);
    assert.throws(() => readOptions(['--target-org', 'maple'], here2), /not kvell.*--other-org/);
    assert.throws(() => readOptions(['--target-org=maple'], here2), /--other-org/);
    const other = readOptions(['--other-org', '-o', 'maple', '--wait', '20'], here2);
    assert.deepEqual(other.args, ['--target-org', 'maple', '--wait', '20']);
    assert.equal(other.org, 'maple');
    assert.equal(readOptions(['--this-node-anyway', '-o', 'kvell'], here2).anyNode, true);
});

test('a path that points into the repository where the copy is not used is refused in words; the others land where the person ran the command', () => {
    // The repository's own folders are named as the repository writes them, and are found in the copy.
    assert.deepEqual(readOptions(['-o', 'kvell', '--source-dir', 'core/screens', '-d', 'salesforce/force-app'], here2).args, ['--target-org', 'kvell', '--source-dir', 'core/screens', '-d', 'salesforce/force-app']);
    assert.throws(() => readOptions(['-o', 'kvell', '--source-dir', '/work/kvell/core/screens'], here2), /points into the repository itself.*core\/screens/);
    assert.throws(() => readOptions(['-o', 'kvell', '-d=/work/kvell/core/screens'], here2), /points into the repository/);
    // A results folder is made absolute from where the command was run, so it isn't lost with the copy.
    assert.deepEqual(readOptions(['-o', 'kvell', '--results-dir', 'out'], here2).args, ['--target-org', 'kvell', '--results-dir', '/work/elsewhere/out']);
    assert.deepEqual(readOptions(['-o', 'kvell', '--results-dir=/tmp/r'], here2).args, ['--target-org', 'kvell', '--results-dir', '/tmp/r']);
    assert.throws(() => readOptions(['-o', 'kvell', '--results-dir', '/work/kvell/out'], here2), /--results-dir .* points into the repository/);
    assert.throws(() => readOptions(['-o', 'kvell', '--results-dir', '../kvell/out'], here2), /points into the repository/);
    // A folder or file read from outside is read from where the person is, not from the copy; inside the repository it is refused.
    assert.deepEqual(readOptions(['-o', 'kvell', '--metadata-dir', 'mdapi'], here2).args, ['--target-org', 'kvell', '--metadata-dir', '/work/elsewhere/mdapi']);
    assert.throws(() => readOptions(['-o', 'kvell', '--metadata-dir', '/work/kvell/mdapi'], here2), /points into the repository/);
    assert.throws(() => readOptions(['-o', 'kvell', '-x=/work/kvell/package.xml'], here2), /points into the repository/);
    // The repository itself, in any spelling.
    assert.throws(() => readOptions(['-o', 'kvell', '--results-dir', '/work/kvell'], here2), /points into the repository/);
});

test('the CLI is told where it was run: the options reach `sf` as read (a results folder absolute, the org as --target-org)', () => {
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\necho "ARGS $*"\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        const r = spawnSync(process.execPath, [script, 'deploy', '--this-node-anyway', '--target-org=kvell', '--results-dir', 'results'], { encoding: 'utf8', cwd: dir, env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` } });
        assert.equal(r.status, 0, r.stderr);
        assert.ok(r.stdout.includes(`--results-dir ${join(realpathSync(dir), 'results')}`) || r.stdout.includes(`--results-dir ${join(dir, 'results')}`), r.stdout);
    });
});

test('an option that points into the repository sends nothing', () => {
    const r = spawnSync(process.execPath, [script, 'deploy', '--this-node-anyway', '-o', 'kvell', '--results-dir', join(repo, 'results')], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /points into the repository.*Nothing was sent/);
});

// ---------- report, resume, cancel, quick: in a small project outside the repository ----------

test('report, resume, cancel and quick run in a small temporary project, never in the repository, which is gone afterwards', () => {
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\necho "ARGS $*"\necho "CWD $(pwd)"\ncat sfdx-project.json\nls\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        const env = { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
        for (const command of ['report', 'resume', 'cancel', 'quick']) {
            const r = spawnSync(process.execPath, [script, command, '--this-node-anyway', '--job-id', '0Af000000000001', '--target-org', 'kvell'], { encoding: 'utf8', cwd: repo, env });
            assert.equal(r.status, 0, `${command}: ${r.stderr}`);
            assert.match(r.stdout, new RegExp(`ARGS project deploy ${command} --job-id 0Af000000000001 --target-org kvell\\n`));
            const cwd = /CWD (.+)/.exec(r.stdout)[1];
            assert.ok(!cwd.startsWith(repo), `${command} is not run in the repository`);
            assert.ok(!existsSync(cwd), `${command}: its project is removed after`);
            const project = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'), r.stdout.lastIndexOf('}') + 1));
            assert.deepEqual(project.packageDirectories, [{ path: 'force-app', default: true }]);
            assert.equal(project.sourceApiVersion, JSON.parse(readFileSync(join(repo, 'sfdx-project.json'), 'utf8')).sourceApiVersion);
            assert.match(r.stdout, /force-app/);
            assert.doesNotMatch(r.stdout, new RegExp(NOT_HERE));
        }
        // The org is required here as for a deploy.
        const none = spawnSync(process.execPath, [script, 'report', '--this-node-anyway', '--job-id', '0Af000000000001'], { encoding: 'utf8', env });
        assert.equal(none.status, 1);
        assert.match(none.stderr, /Name the org/);
        assert.equal(spawnSync(process.execPath, [script, 'report', '--this-node-anyway', '-o', 'maple'], { encoding: 'utf8', env }).status, 1);
    });
});

// ---------- the CLI, the answer, the copy that is left behind ----------

test('a stand-in `sf` that prints JSON on stdout: it parses, because our own line is on stderr', () => {
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\necho \'{"status":0,"result":{"id":"0Af"}}\'\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        for (const command of ['deploy', 'report']) {
            const r = spawnSync(process.execPath, [script, command, '--this-node-anyway', '--target-org', 'kvell', '--json'], { encoding: 'utf8', env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` } });
            assert.deepEqual(JSON.parse(r.stdout), { status: 0, result: { id: '0Af' } });
            assert.match(r.stderr, /copy|temporary project/);
        }
    });
});

test('without `sf` on the PATH it says so in words, and sends nothing', () => {
    scratch((dir) => {
        mkdirSync(join(dir, 'empty'));
        for (const command of ['deploy', 'report']) {
            const r = spawnSync(process.execPath, [script, command, '--this-node-anyway', '--target-org', 'kvell'], { encoding: 'utf8', env: { ...process.env, PATH: join(dir, 'empty') } });
            assert.equal(r.status, 1);
            assert.match(r.stderr, /Salesforce CLI \(sf\) isn't installed, or isn't on this PATH/);
        }
    });
});

/** Runs the tool with a stand-in `sf` that says where it is and then waits; sends `signal` to the tool once `sf` is up. Resolves to its exit status and the copy's place. */
function interruptedWith(signal, dir) {
    put(dir, 'bin/sf', '#!/bin/sh\necho "CWD $(pwd)"\nexec sleep 30\n');
    chmodSync(join(dir, 'bin/sf'), 0o755);
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [script, 'deploy', '--this-node-anyway', '--target-org', 'kvell'], { env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` } });
        let out = '';
        let cwd;
        const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`not stopped by ${signal}: ${out}`)); }, 20000);
        child.stdout.on('data', (d) => {
            out += d;
            const m = /CWD (.+)\n/.exec(out);
            if (m && !cwd) {
                cwd = m[1];
                child.kill(signal);
            }
        });
        child.on('close', (code) => { clearTimeout(timer); resolve({ code, cwd }); });
    });
}

test('told to stop (Ctrl-C, SIGTERM) while sf runs, it stops sf, removes the copy, and ends with the signal\'s status', async () => {
    for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
        const dir = mkdtempSync(join(tmpdir(), 'kvell-copy-test-'));
        try {
            const r = await interruptedWith(signal, dir);
            assert.equal(r.code, code, signal);
            assert.ok(r.cwd && !r.cwd.startsWith(repo), 'the copy was made outside the repository');
            assert.ok(!existsSync(r.cwd), `${signal}: the copy is removed`);
            assert.ok(!existsSync(dirname(r.cwd)), `${signal}: so is the folder it was in`);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }
});

test('a copy that cannot be made is removed, for `make` and for a deploy', async () => {
    scratch((dir) => {
        put(dir, 'repo/sfdx-project.json', JSON.stringify({ packageDirectories: [{ path: 'pkg' }], sourceApiVersion: '62.0' }));
        put(dir, 'repo/pkg/lwc/a/a.html', '<template></template>');
        put(dir, 'repo/pkg/classes/Thing.ts', 'export const x = 1;');
        const out = join(dir, 'out');
        assert.throws(() => makeCopyOrClean(join(dir, 'repo'), out), /Thing\.ts is TypeScript/);
        assert.ok(!existsSync(out), 'what was written before the stop is removed');
    });
    let seen;
    await assert.rejects(inTemporaryFolder(async (out) => {
        seen = join(out, '..');
        mkdirSync(out);
        writeFileSync(join(out, 'half'), 'x');
        throw new Error('stopped half way');
    }), /stopped half way/);
    assert.ok(!existsSync(seen), 'the temporary folder is gone');
    assert.ok(!seen.startsWith(repo + sep));
    // And the command line's `make` leaves nothing where it was told to put the copy when it fails: a folder that is there is refused first.
    scratch((dir) => {
        mkdirSync(join(dir, 'taken'));
        assert.equal(spawnSync(process.execPath, [script, 'make', join(dir, 'taken')], { encoding: 'utf8' }).status, 1);
    });
});

// ---------- the Node that erases ----------

test('a Node whose major version is not .nvmrc\'s is refused in words, with the command that uses the right one', () => {
    assert.equal(nodeProblem('22.23.5\n', '22.23.5'), null);
    assert.equal(nodeProblem('22.23.5\n', '22.15.0'), null);
    assert.equal(nodeProblem('v22.23.5', '22.1.0'), null);
    for (const running of ['26.11.1', '20.18.0', '24.0.0']) assert.match(nodeProblem('22.23.5\n', running), new RegExp(`This is Node ${running.replace(/\./g, '\\.')}.*\\.nvmrc.*npx -y node@22\\.23\\.5 .*--this-node-anyway.*Nothing was sent`));
    assert.throws(() => nodeProblem('lts/*\n', '22.1.0'), /doesn't hold a Node version/);
    // .nvmrc is the one Node every check uses: the tool reads that file.
    assert.match(readFileSync(join(repo, '.nvmrc'), 'utf8'), /^\d+\.\d+\.\d+\n$/);
});

test('run by a Node of another major version it stops before sending anything, unless told with --this-node-anyway', () => {
    const pinned = Number(readFileSync(join(repo, '.nvmrc'), 'utf8').split('.')[0]);
    if (Number(process.versions.node.split('.')[0]) === pinned) return; // this Node is the right one: the refusal is held by the test above
    const r = spawnSync(process.execPath, [script, 'deploy', '--target-org', 'kvell', '--dry-run'], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /npx -y node@/);
});
