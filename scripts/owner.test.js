/** Exercise the delivered command with no repository, credentials or installed packages. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const command = 'scripts/check-owner.mjs';
const cloud = 'cloudflare/skills/put-kvell-on-cloudflare/SKILL.md';
const editions = 'cloudflare/combined/editions.ts';
const storage = 'cloudflare/combined/storage.ts';
const change = 'skills/change/change-kvell/SKILL.md';
const recovery = 'skills/move/move-kvell/SKILL.md';

test('An owner can check a clean copy and identify missing or broken delivery files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-owner-'));
    const copy = (name) => {
        const dest = path.join(dir, name);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(root, name), dest);
    };
    const check = () => spawnSync(process.execPath, [command], {
        cwd: dir, encoding: 'utf8', env: { HOME: dir, PATH: '' }
    });
    try {
        const guide = fs.readFileSync(path.join(root, 'OWNER.md'), 'utf8');
        // Independent inventory. Do not use the checker's parser to build the fixture.
        const actions = ['cloudflare/combined/supervision.ts', 'cloudflare/combined/organization.ts', 'cloudflare/combined/organizationEditor.ts', 'cloudflare/combined/installedAccess.ts', 'cloudflare/combined/action-grants.ts', 'cloudflare/combined/recovery.test.mjs', 'cloudflare/combined/recovery.ts',
            'docs/engineering/inbound-staffing.md'];
        const routes = ['skills/use/README.md','skills/deliver/set-up-security/SKILL.md','skills/deliver/build-to-order/SKILL.md','cloudflare/combined/calendar.ts','scripts/installation.mjs','scripts/installation.test.mjs'];
        const links = [...routes, ...actions, cloud, change, recovery, storage, editions, 'skills/README.md', 'MENU.md', 'docs/protocol/README.md',
            'cloudflare/skills/run-kvell-cloud-here/SKILL.md', 'windows/skills/build-windows-program/SKILL.md',
            'salesforce/skills/deploy-to-org/SKILL.md', 'skills/test/screen-check/SKILL.md', 'docs/SECURITY.md',
            'docs/engineering/department-template.md'];
        for (const name of ['OWNER.md', command, '.nvmrc', 'LICENSE.md', 'package.json', 'package-lock.json',
            'cloudflare/package-lock.json', 'core/engine/rust-toolchain.toml', 'core/engine/Cargo.lock',
            'core/screens/staticresources/kvellRules.resource', 'core/door/kvellDoor.wasm', ...links]) {
            expect(path.resolve(dir, name).startsWith(dir + path.sep)).toBe(true);
            copy(name);
        }
        expect(check()).toMatchObject({ status: 0, stderr: '' });
        for (const file of [...actions, cloud, change, recovery, storage, editions, 'core/door/kvellDoor.wasm', 'OWNER.md']) {
            fs.writeFileSync(path.join(dir, file), file.endsWith('.wasm') ? 'broken' : '');
            expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining(file) });
            copy(file);
        }
        for (const file of [...routes, storage, editions]) {
            fs.unlinkSync(path.join(dir, file));
            expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining(file) });
            copy(file);
        }
        const map = path.join(dir, 'skills/README.md');
        fs.writeFileSync(map, fs.readFileSync(map,'utf8').replace('#maintain)', '#missing-section)'));
        expect(check().status).toBe(1);
        copy('skills/README.md');
        fs.writeFileSync(map, fs.readFileSync(map,'utf8').replace('#recover)', '#maintain)'));
        expect(check().status).toBe(1);
        copy('skills/README.md');
        const start = path.join(dir, 'OWNER.md');
        fs.writeFileSync(start, guide + '\n[Setup](OWNER.md#set-up)\n');
        expect(check().status).toBe(0);
        for (const bad of ['../outside.md#setup', 'missing.md#step', 'https://example.invalid/missing#section']) {
            fs.writeFileSync(start, guide + '\n[Extra guide](' + bad + ')\n');
            expect(check()).toMatchObject({ status: 1 });
        }
        fs.writeFileSync(start, guide.replace(cloud, '../wiki/private.md'));
        expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining('OWNER.md') });
        copy('OWNER.md');
        fs.unlinkSync(path.join(dir, cloud));
        expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining(cloud) });
        copy(cloud);
        expect(check().status).toBe(0);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test.each(['AGENTS.md', 'CLAUDE.md', 'README.md', 'skills/README.md'])('%s directs owners to the guide first', (file) => {
    expect(fs.readFileSync(path.join(root, file), 'utf8').split('\n').slice(0, 5).join('\n')).toContain('OWNER.md');
});

test('The owner guide lists Facilities for both installation and standalone builds', () => {
    const guide = fs.readFileSync(path.join(root, 'OWNER.md'), 'utf8');
    const paragraph = title => guide.split('## ' + title + '\n\n')[1].split('\n\n')[0];
    expect(paragraph('Persist an independent installation')).toContain('`facilities`');
    expect(paragraph('Build a single department')).toContain('`facilities`');
});

test('ACCESS-78 the installation probes each department without loading records or exposing delegated actions', () => {
    const run = spawnSync(process.execPath, ['--input-type=module','-e',`
        import assert from 'node:assert/strict';
        import {departmentRequest} from './cloudflare/combined/storage.ts';
        for(const department of ['eclc','camp','front-desk','security','fitness','facilities']){
            const probe = grant => departmentRequest(new Request('https://example.invalid/api/kvell/v1/departments/'+department,{method:'HEAD'}),
                async(id,write)=>id===department && !write ? grant : null);
            const deny = () => { throw Error('Unexpected read'); };
            const schedule = {kind:'view-schedule',department,schedule:deny};
            assert.equal((await probe(schedule)).headers.get('X-Kvell-Access'),'schedule');
            assert.equal((await probe({load:deny,commit:deny})).headers.get('X-Kvell-Access'),'editor');
            assert.equal((await probe(null)).status,403);
            assert.equal((await probe({...schedule,department:'elsewhere'})).status,403);
            assert.equal((await probe({kind:'assign-group',actor:'Director',load:deny,allows:deny,seed:deny,commitIfAvailable:deny})).status,403);
        }
    `], {cwd:root,encoding:'utf8'});
    if (run.status !== 0) throw Error(run.stderr);
});

test('ACCESS-79 an owner grant is required even for a direct organization link', () => {
    const run=spawnSync(process.execPath,['--input-type=module','-e',`
        import assert from 'node:assert/strict';
        import {organizationRequest} from './cloudflare/combined/organization.ts';
        const origin='https://example.invalid';
        for(const method of ['GET','PUT','HEAD']){
            const response=await organizationRequest(new Request(origin+'/api/kvell/v1/organization',
                {method,headers:{Origin:origin}}),async()=>null);
            assert.equal(response.status,403);
            assert.equal(response.headers.get('Cache-Control'),'no-store');
        }
    `],{cwd:root,encoding:'utf8'});
    if(run.status!==0)throw Error(run.stderr);
});

test('the shipped installation record works without a provider', () => {
    const result = spawnSync(process.execPath,['--test','scripts/installation.test.mjs'],{cwd:root,encoding:'utf8'});
    if (result.status !== 0) throw Error(result.stdout + result.stderr);
}, 30000);

test('independent handoff reaches storage and recovery without a builder checkout', () => {
    const text = fs.readFileSync(path.join(root,'skills/deliver/build-to-order/SKILL.md'),'utf8');
    const independent = text.split('## Execute')[1].split('1. **Read the menu')[0];
    for (const route of ['choose-independent-departments','persist-an-independent-installation','recover']) {
        expect(independent).toContain('](../../../OWNER.md#' + route + ')');
    }
    expect(independent).not.toMatch(/step [3-7]|Back up or move|on `main`/i);
});
