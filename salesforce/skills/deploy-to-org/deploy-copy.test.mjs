// The copy Salesforce is sent (deploy-copy.mjs, T30): what is sent is what the repository holds, a screen written
// in TypeScript as its erased JavaScript, and anything that could leave a screen out or send a stale one stops
// the copy. Nothing here talks to Salesforce.
import { test } from 'node:test';
import { clearTimeout, setTimeout } from 'node:timers';
import process from 'node:process';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOT_HERE, copyFolder, deployFolders, inTemporaryFolder, makeCopy, makeCopyOrClean, nodeProblem, filesNotKnowingJobs, olderFiles, readOptions } from './deploy-copy.mjs';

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

// The tool is only ever run with a PATH that holds the stand-in's folder (or no `sf` at all) and /usr/bin:/bin, and `node` by its full
// path, so no test can reach a real `sf` (one did once, and a check-only job reached the org).
const NO_SF = mkdtempSync(join(tmpdir(), 'kvell-nosf-'));
process.on('exit', () => rmSync(NO_SF, { recursive: true, force: true }));
const toolEnv = (bin) => ({ ...process.env, PATH: `${bin ?? NO_SF}:/usr/bin:/bin` });
/** Where `sf` resolves to for this PATH, or null. */
function whereSf(env) {
    const r = spawnSync('/bin/sh', ['-c', 'command -v sf'], { env, encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
}
/** The environment for one run: `sf` must be the stand-in in `bin`, or must not be found at all when no `bin` is given. */
function safeEnv(bin) {
    const env = toolEnv(bin);
    assert.equal(whereSf(env), bin ? join(bin, 'sf') : null, 'sf resolves to the stand-in, or to nothing');
    return env;
}
/** Runs the tool to its end, with a PATH that can't reach a real `sf`. */
const tool = (args, { bin, cwd } = {}) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd, env: safeEnv(bin) });

test('the tests cannot reach a real `sf`: the PATH they give holds the stand-in or nothing', () => {
    assert.equal(whereSf(toolEnv(undefined)), null);
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\nexit 0\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        assert.equal(whereSf(toolEnv(join(dir, 'bin'))), join(dir, 'bin/sf'));
    });
    assert.ok(process.execPath.startsWith('/'));
});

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
            const decorators = (text) => (text.match(/@(?:api|track|wire)\b/g) || []).length;
            assert.equal(decorators(js), decorators(readFileSync(join(repo, from), 'utf8')), `${to} keeps every decorator`);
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
    const r = tool(['deploy', '--dry-run']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Name the org/);
    assert.equal(tool(['deploy', '--target-org']).status, 1);
    assert.equal(tool(['unknown']).status, 1);
});

test('`make` writes a copy outside the repository, to a folder that isn\'t there yet', () => {
    scratch((dir) => {
        const out = join(dir, 'copy');
        assert.match(tool(['make', '--this-node-anyway', out]).stdout, /kvellMonth\.js/);
        assert.ok(existsSync(join(out, 'core/screens/lwc/kvellMonth', `${'kvellMonth'}.js`)));
        assert.equal(tool(['make', '--this-node-anyway', out]).status, 1);
        assert.equal(tool(['make', '--this-node-anyway', join(repo, 'inside-the-repo')]).status, 1);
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
        const r = tool(['deploy', '--this-node-anyway', '-o', 'kvell', '--dry-run'], { bin: join(dir, 'bin') });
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
        const r = tool(['deploy', '--this-node-anyway', '--target-org=kvell', '--results-dir', 'results'], { bin: join(dir, 'bin'), cwd: dir });
        assert.equal(r.status, 0, r.stderr);
        assert.ok(r.stdout.includes(`--results-dir ${join(realpathSync(dir), 'results')}`) || r.stdout.includes(`--results-dir ${join(dir, 'results')}`), r.stdout);
    });
});

test('an option that points into the repository sends nothing', () => {
    const r = tool(['deploy', '--this-node-anyway', '-o', 'kvell', '--results-dir', join(repo, 'results')]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /points into the repository.*Nothing was sent/);
});

test('after a successful --async deploy it says, on stderr, to follow it with its own report (and not after one without --async or one that failed)', () => {
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\ncase "$*" in *FAIL*) exit 1;; esac\necho started\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        const bin = join(dir, 'bin');
        const md = join(dir, 'md');
        put(dir, 'md/package.xml', '<Package/>');
        const run = (...more) => tool(['deploy', '--this-node-anyway', '--target-org', 'kvell', '--metadata-dir', md, ...more], { bin });
        const asyncRun = run('--async');
        assert.equal(asyncRun.status, 0, asyncRun.stderr);
        assert.match(asyncRun.stderr, /deploy-copy\.mjs report --job-id <id> --target-org kvell \(the same for resume, cancel and quick\)/);
        assert.doesNotMatch(asyncRun.stdout, /deploy-copy/);
        assert.doesNotMatch(run().stderr, /To follow this deploy/);
        assert.doesNotMatch(run('--async', 'FAIL').stderr, /To follow this deploy/);
        assert.doesNotMatch(tool(['report', '--this-node-anyway', '--job-id', '0Af', '--target-org', 'kvell', '--async'], { bin }).stderr, /To follow this deploy/);
    });
});

// ---------- report, resume, cancel, quick: in a small project outside the repository ----------

test('report, resume, cancel and quick run in a small temporary project, never in the repository, which is gone afterwards', () => {
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\necho "ARGS $*"\necho "CWD $(pwd)"\ncat sfdx-project.json\nls\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        const bin = join(dir, 'bin');
        for (const command of ['report', 'resume', 'cancel', 'quick']) {
            const r = tool([command, '--this-node-anyway', '--job-id', '0Af000000000001', '--target-org', 'kvell'], { bin, cwd: repo });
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
        const none = tool(['report', '--this-node-anyway', '--job-id', '0Af000000000001'], { bin });
        assert.equal(none.status, 1);
        assert.match(none.stderr, /Name the org/);
        assert.equal(tool(['report', '--this-node-anyway', '-o', 'maple'], { bin }).status, 1);
    });
});

// ---------- the CLI, the answer, the copy that is left behind ----------

test('a stand-in `sf` that prints JSON on stdout: it parses, because our own line is on stderr', () => {
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\necho \'{"status":0,"result":{"id":"0Af"}}\'\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        for (const command of ['deploy', 'report']) {
            const r = tool([command, '--this-node-anyway', '--target-org', 'kvell', '--json'], { bin: join(dir, 'bin') });
            assert.deepEqual(JSON.parse(r.stdout), { status: 0, result: { id: '0Af' } });
            assert.match(r.stderr, /copy|temporary project/);
        }
    });
});

test('without `sf` on the PATH it says so in words, and sends nothing', () => {
    scratch((dir) => {
        mkdirSync(join(dir, 'empty'));
        for (const command of ['deploy', 'report']) {
            const r = tool([command, '--this-node-anyway', '--target-org', 'kvell'])
            assert.equal(r.status, 1);
            assert.match(r.stderr, /Salesforce CLI \(sf\) isn't installed, or isn't on this PATH/);
        }
    });
});

/** Runs the tool with a stand-in `sf` that says where it is and then waits; sends `signal` to the tool once `sf` is up. Resolves to its exit status and the copy's place. */
function interruptedWith(signal, dir, { ignore = false, twice = false } = {}) {
    // `ignore`: a stand-in that takes no notice of the first signal, as a stuck `sf` might.
    put(dir, 'bin/sf', ignore ? '#!/bin/sh\ntrap "" INT TERM HUP\necho "CWD $(pwd)"\nwhile :; do sleep 0.2; done\n' : '#!/bin/sh\necho "CWD $(pwd)"\nexec sleep 30\n');
    chmodSync(join(dir, 'bin/sf'), 0o755);
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [script, 'deploy', '--this-node-anyway', '--target-org', 'kvell'], { env: safeEnv(join(dir, 'bin')) });
        let out = '';
        let cwd;
        const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`not stopped by ${signal}: ${out}`)); }, 20000);
        child.stdout.on('data', (d) => {
            out += d;
            const m = /CWD (.+)\n/.exec(out);
            if (m && !cwd) {
                cwd = m[1];
                child.kill(signal);
                if (twice) setTimeout(() => child.kill(signal), 1000);
            }
        });
        child.on('close', (code) => { clearTimeout(timer); resolve({ code, cwd }); });
    });
}

test('told to stop (Ctrl-C, SIGTERM) while sf runs, it stops sf, removes the copy, and ends with the signal\'s status', async () => {
    for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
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

test('a second Ctrl-C ends an `sf` that took no notice of the first', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kvell-copy-test-'));
    try {
        const r = await interruptedWith('SIGINT', dir, { ignore: true, twice: true });
        assert.equal(r.code, 130);
        assert.ok(!existsSync(r.cwd), 'the copy is removed');
    } finally {
        rmSync(dir, { recursive: true, force: true });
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
        assert.equal(tool(['make', '--this-node-anyway', join(dir, 'taken')]).status, 1);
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
    const r = tool(['deploy', '--target-org', 'kvell', '--dry-run']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /npx -y node@/);
});

// ---------- round 3: what may have been sent, the Node only where types are erased, real paths, joined options ----------

test('a deploy that ends in an error says it may have been sent, and where to look; a refusal before sf and a missing sf do not', () => {
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\necho "Error (MetadataTransferError): Metadata API request failed: fetch failed" >&2\nexit 1\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        const r = tool(['deploy', '--this-node-anyway', '--target-org', 'kvell', '--dry-run'], { bin: join(dir, 'bin') });
        assert.equal(r.status, 1);
        assert.match(r.stderr, /may have been sent: look at the org's deploy list.*before running it again/);
        // Reading a job is not a deploy.
        assert.doesNotMatch(tool(['report', '--target-org', 'kvell'], { bin: join(dir, 'bin') }).stderr, /may have been sent/);
        // A refusal, and a missing sf, sent nothing.
        assert.doesNotMatch(tool(['deploy', '--this-node-anyway', '--dry-run']).stderr, /may have been sent/);
        assert.doesNotMatch(tool(['deploy', '--this-node-anyway', '--target-org', 'kvell']).stderr, /may have been sent/);
    });
});

test('the Node check and the copy are only for what erases types: a metadata-folder deploy and reading or ending a job need neither', () => {
    scratch((dir) => {
        put(dir, 'bin/sf', '#!/bin/sh\necho "ARGS $*"\nls\n');
        chmodSync(join(dir, 'bin/sf'), 0o755);
        const bin = join(dir, 'bin');
        for (const args of [['report', '--job-id', '0Af', '--target-org', 'kvell'], ['cancel', '--job-id', '0Af', '--target-org', 'kvell'], ['deploy', '--target-org', 'kvell', '--metadata-dir', join(dir, 'md'), '--dry-run']]) {
            const r = tool(args, { bin });
            assert.equal(r.status, 0, `${args[0]}: ${r.stderr}`);
            assert.doesNotMatch(r.stderr, /\.nvmrc/);
            // No copy of the repository's folders: only the small project.
            assert.doesNotMatch(r.stdout, /\bcore\b|\bsalesforce\b/);
        }
        const withMetadata = tool(['deploy', '--target-org', 'kvell', '--metadata-dir', join(dir, 'md')], { bin });
        assert.ok(withMetadata.stdout.includes(`--metadata-dir ${join(dir, 'md')}`) || withMetadata.stdout.includes('--metadata-dir '), withMetadata.stdout);
    });
    // `make` and a deploy of the repository's folders do erase, so they stop on the wrong Node.
    const pinned = Number(readFileSync(join(repo, '.nvmrc'), 'utf8').split('.')[0]);
    if (Number(process.versions.node.split('.')[0]) !== pinned) {
        assert.match(tool(['make', join(tmpdir(), 'kvell-never-made')]).stderr, /\.nvmrc.*Nothing was written/);
        assert.equal(existsSync(join(tmpdir(), 'kvell-never-made')), false);
    }
});

test('paths are compared as they really are: a link or .. into the repository is refused, and a link out of it is told so', () => {
    scratch((dir) => {
        const real = join(dir, 'kvell');
        mkdirSync(join(real, 'core/screens'), { recursive: true });
        symlinkSync(real, join(dir, 'link'));
        const opts = { cwd: join(dir, 'elsewhere'), repo: real };
        mkdirSync(opts.cwd);
        assert.throws(() => readOptions(['-o', 'kvell', '--results-dir', join(dir, 'link/out')], opts), /points into the repository/);
        assert.throws(() => readOptions(['-o', 'kvell', '--results-dir', '../link/out'], opts), /points into the repository/);
        assert.throws(() => readOptions(['-o', 'kvell', '--results-dir', '../kvell/x/../out'], opts), /points into the repository/);
        assert.throws(() => readOptions(['-o', 'kvell', '--metadata-dir', join(dir, 'link/core')], opts), /points into the repository/);
        assert.throws(() => readOptions(['-o', 'kvell', '--source-dir', join(dir, 'link/core/screens')], opts), /points into the repository itself/);
        // A relative --source-dir that leads out by .. or by a link is not the copy's.
        assert.throws(() => readOptions(['-o', 'kvell', '--source-dir', '../elsewhere'], opts), /leads out of the repository/);
        symlinkSync(dir, join(real, 'escape'));
        assert.throws(() => readOptions(['-o', 'kvell', '--source-dir', 'escape'], opts), /leads out of the repository/);
        // Outside, fine.
        assert.deepEqual(readOptions(['-o', 'kvell', '--results-dir', 'out'], opts).args, ['--target-org', 'kvell', '--results-dir', join(dir, 'elsewhere/out')]);
    });
});

test('options written joined to their value (-okvell, -ukvell, -dcore/screens, -xfile) are refused in words; written apart or with = they are read', () => {
    for (const joined of ['-okvell', '-ukvell', '-dcore/screens', '-x/tmp/package.xml']) {
        assert.throws(() => readOptions([joined, '-o', 'kvell'], here2), /written joined to its value.*a space between/, joined);
    }
    assert.deepEqual(readOptions(['-u', 'kvell'], here2).args, ['--target-org', 'kvell']);
    assert.deepEqual(readOptions(['-u=kvell'], here2).args, ['--target-org', 'kvell']);
    assert.throws(() => readOptions(['-o', 'kvell', '-u', 'kvell'], here2), /named 2 times/);
    assert.match(tool(['deploy', '--this-node-anyway', '-okvell']).stderr, /written joined to its value.*Nothing was sent/);
});

// ---------- an older version, and a center moved over to People and access ----------

const ASKS = 'if (KvellAccessStore.movedOver()) return;';
/** Runs a deploy of a folder outside the repository against a stand-in `sf` that answers a query with `answer` (its exit status is `status`), and says what else it is run with. */
const deployOf = (dir, folder, answer, status = 0) => {
    put(dir, 'answer.json', typeof answer === 'string' ? answer : JSON.stringify(answer));
    put(dir, 'bin/sf', `#!/bin/sh\necho "$*" >> "${dir}/asked"\nif [ "$1" = data ]; then cat "${dir}/answer.json"; exit ${status}; fi\necho "ARGS $*"\n`);
    chmodSync(join(dir, 'bin/sf'), 0o755);
    rmSync(join(dir, 'asked'), { force: true });
    const r = tool(['deploy', '--target-org', 'kvell', '--metadata-dir', join(dir, folder)], { bin: join(dir, 'bin') });
    const asked = existsSync(join(dir, 'asked')) ? readFileSync(join(dir, 'asked'), 'utf8').trim().split('\n') : [];
    return { ...r, queries: asked.filter((a) => a.startsWith('data query')), sent: asked.some((a) => a.startsWith('project deploy start')) };
};

test('what this repository sends asks whether the center is moved over, and an older version is told from it, a comment aside', () => {
    assert.deepEqual(olderFiles(join(repo, 'salesforce/force-app')), []);
    scratch((dir) => {
        put(dir, 'new/classes/KvellAccess.cls', `public class KvellAccess { static void a() { ${ASKS} } }`);
        put(dir, 'new/classes/Other.cls', 'public class Other {}');
        assert.deepEqual(olderFiles(join(dir, 'new')), []);
        put(dir, 'old/classes/KvellAccess.cls', `/* ${ASKS} */ public class KvellAccess {} // ${ASKS}`);
        put(dir, 'old/triggers/KvellCenter.trigger', 'trigger KvellCenter on Kvell_Center__c (before insert) {}');
        assert.deepEqual(olderFiles(join(dir, 'old')).sort(), ['KvellAccess.cls', 'KvellCenter.trigger']);
        assert.deepEqual(olderFiles(join(dir, 'not-there')), []);
        assert.deepEqual(olderFiles(join(dir, 'new/classes/Other.cls')), [], 'a file, as a zip is');
    });
});

test('ACCESS-76 an older version is refused by an org whose center is moved over, before anything is sent, and goes to one that is not', () => {
    scratch((dir) => {
        put(dir, 'new/classes/KvellAccess.cls', `public class KvellAccess { static void a() { ${ASKS} } }`);
        put(dir, 'old/classes/KvellAccess.cls', 'public class KvellAccess {}');
        const count = (totalSize) => ({ status: 0, result: { totalSize, done: true, records: [] } });

        const moved = deployOf(dir, 'old', count(1));
        assert.equal(moved.status, 1);
        assert.match(moved.stderr, /The center in kvell is moved over to People and access, and this version of Kvell doesn't know that \(KvellAccess\.cls\)\..*Nothing was sent\./);
        assert.equal(moved.sent, false);
        assert.deepEqual(moved.queries, ['data query --target-org kvell --query SELECT COUNT() FROM Kvell_Access__c --json'], 'asked of the org the command names');

        const notMoved = deployOf(dir, 'old', count(0));
        assert.equal(notMoved.status, 0, notMoved.stderr);
        assert.equal(notMoved.queries.length, 2, 'the record, and the entries in case it is lost');
        assert.equal(notMoved.sent, true);
        const never = deployOf(dir, 'old', { status: 1, name: 'INVALID_TYPE', message: "sObject type 'Kvell_Access__c' is not supported." }, 1);
        assert.equal(never.sent, true, 'an org that has no such object');

        for (const [answer, status] of [['no answer', 1], [{ status: 1, name: 'NoOrgFound', message: 'No authorization' }, 1], [{ status: 0, result: {} }, 0]]) {
            const unknown = deployOf(dir, 'old', answer, status);
            assert.equal(unknown.status, 1);
            assert.match(unknown.stderr, /couldn't be asked whether its center is moved over to People and access\. Nothing was sent\./);
            assert.equal(unknown.sent, false);
        }

        const newer = deployOf(dir, 'new', count(1));
        assert.equal(newer.sent, true, 'a version that knows goes to either');
        assert.deepEqual(newer.queries, [], 'and nothing is asked for it');
    });
});

test('DATA-74 a version that does not know one person may have several jobs is refused by an org where someone has, before anything is sent, and goes to one where nobody has', () => {
    assert.deepEqual(filesNotKnowingJobs(join(repo, 'salesforce/force-app')), []);
    scratch((dir) => {
        const asks = 'if (KvellPersonJobs.isJoined(t.Id)) return;';
        put(dir, 'new/classes/KvellErase.cls', `public class KvellErase { static void a() { ${asks} } }`);
        put(dir, 'old/classes/KvellErase.cls', `public class KvellErase {} // ${asks}`);
        put(dir, 'old/classes/KvellAccess.cls', `public class KvellAccess { static void a() { ${ASKS} } }`);
        const count = (totalSize) => ({ status: 0, result: { totalSize, done: true, records: [] } });

        const joined = deployOf(dir, 'old', count(2));
        assert.equal(joined.status, 1);
        assert.match(joined.stderr, /Someone in kvell has several jobs, and this version of Kvell doesn't know that one person may \(KvellErase\.cls\)\..*Nothing was sent\./);
        assert.equal(joined.sent, false);
        assert.deepEqual(joined.queries, ['data query --target-org kvell --query SELECT COUNT() FROM Kvell_Person_Job__c --json'], 'asked of the org the command names');

        assert.equal(deployOf(dir, 'old', count(0)).sent, true, 'nobody there is joined');
        assert.equal(deployOf(dir, 'old', { status: 1, name: 'INVALID_TYPE', message: "sObject type 'Kvell_Person_Job__c' is not supported." }, 1).sent, true, 'an org that has no such object');
        const unknown = deployOf(dir, 'old', 'no answer', 1);
        assert.match(unknown.stderr, /couldn't be asked whether anyone there has several jobs\. Nothing was sent\./);
        assert.equal(unknown.sent, false);

        const newer = deployOf(dir, 'new', count(2));
        assert.equal(newer.sent, true, 'a version that knows goes to either');
        assert.deepEqual(newer.queries, [], 'and nothing is asked for it');
    });
});

test('owner validation prints a report command for the same org', () => {
    scratch((dir) => {
        const bin = join(dir, 'bin');
        put(dir, 'bin/sf', '#!/bin/sh\necho "$@"\n');
        chmodSync(join(bin, 'sf'), 0o755);
        put(dir, 'md/package.xml', '<Package/>');
        const run = tool(['deploy', '--other-org', '-u=maple', '--metadata-dir', join(dir,'md'), '--dry-run', '--async'], {bin});
        assert.equal(run.status, 0, run.stderr);
        assert.match(run.stdout,/project deploy start .*--dry-run --async/);
        const hint = run.stderr.match(/deploy-copy\.mjs (report .*?) \(the same/);
        assert.ok(hint, run.stderr);
        const report = tool(hint[1].replace('<id>', '0Af000000000001').split(' '), {bin});
        assert.equal(report.status, 0, report.stderr);
        assert.equal(report.stdout.trim(), 'project deploy report --job-id 0Af000000000001 --target-org maple');
    });
});
