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
        const actions = ['cloudflare/combined/action-grants.ts', 'cloudflare/combined/recovery.test.mjs', 'cloudflare/combined/recovery.ts',
            'docs/engineering/inbound-staffing.md'];
        const links = [...actions, cloud, change, recovery, storage, editions, 'skills/README.md', 'MENU.md', 'docs/protocol/README.md',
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
        for (const file of [storage, editions]) {
            fs.unlinkSync(path.join(dir, file));
            expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining(file) });
            copy(file);
        }
        const start = path.join(dir, 'OWNER.md');
        fs.writeFileSync(start, guide + '\n[Setup](OWNER.md#setup)\n');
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
