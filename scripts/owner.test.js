/** Exercise the delivered command with no repository, credentials or installed packages. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const command = 'scripts/check-owner.mjs';
const cloud = 'cloudflare/skills/put-kvell-on-cloudflare/SKILL.md';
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
        const links = [...guide.matchAll(/\]\(([^)#]+)\)/g)].map((m) => m[1]);
        expect(links).toEqual(expect.arrayContaining([cloud, change, recovery]));
        for (const name of ['OWNER.md', command, '.nvmrc', 'LICENSE.md', 'package.json', 'package-lock.json',
            'cloudflare/package-lock.json', 'core/engine/rust-toolchain.toml', 'core/engine/Cargo.lock',
            'core/screens/staticresources/kvellRules.resource', 'core/door/kvellDoor.wasm', ...links]) {
            expect(path.resolve(dir, name).startsWith(dir + path.sep)).toBe(true);
            copy(name);
        }
        expect(check()).toMatchObject({ status: 0, stderr: '' });
        for (const file of [cloud, change, recovery, 'core/door/kvellDoor.wasm', 'OWNER.md']) {
            fs.writeFileSync(path.join(dir, file), file.endsWith('.wasm') ? 'broken' : '');
            expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining(file) });
            copy(file);
        }
        const start = path.join(dir, 'OWNER.md');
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
