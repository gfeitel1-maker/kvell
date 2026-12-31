/** Read-only owner preflight. No packages, Git, shell, accounts or network. */
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
function problem(name, reason) {
    process.exitCode = 1;
    console.error(name + ': ' + reason);
}

function read(name) {
    try {
        const file = resolve(root, name);
        if (!file.startsWith(root + sep) || realpathSync(file) !== file || !statSync(file).isFile()) {
            throw new Error('Expected a local file');
        }
        const data = readFileSync(file);
        if (data.length) return data;
    } catch {
        // Report the package-relative path, never machine details or file contents.
    }
    problem(name, 'missing, empty or outside the delivery');
    return undefined;
}

const version = read('.nvmrc')?.toString().trim();
if (version && version !== process.versions.node) problem('.nvmrc', 'use Node ' + version);
const guide = read('OWNER.md')?.toString() ?? '';
const links = new Set();
function inspect(source, text) {
    for (const match of text.matchAll(/\]\(([^)]*)\)/g)) {
        const [path, anchor] = match[1].split('#');
        const name = !path ? source : source === 'OWNER.md' ? path :
            path === '../OWNER.md' ? path.slice(3) : 'skills/' + path;
        if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(name) || name.split('/').some(part => part === '..' || part === '.')) {
            problem(source, 'expected a relative path inside the delivery');
            continue;
        }
        links.add(name);
        if (anchor) {
            const body = read(name)?.toString() ?? '';
            const sections = [...body.matchAll(/^#+ (.+)$/gm)].map(m => m[1].trim().toLowerCase().replaceAll(' ', '-'));
            if (!sections.includes(anchor)) problem(name, 'missing section ' + anchor);
        }
    }
}
inspect('OWNER.md', guide);
const map = read('skills/README.md')?.toString().split(/^## Read a skill\s*$/m)[0] ?? '';
for (const section of ['set-up','choose-independent-departments','organization-and-permissions','maintain','recover']) {
    if (!map.includes('](../OWNER.md#' + section + ')')) problem('skills/README.md','missing task ' + section);
}
inspect('skills/README.md', map);
for (const route of ['skills/use/README.md','skills/deliver/set-up-security/SKILL.md','skills/deliver/build-to-order/SKILL.md',
    'cloudflare/skills/put-kvell-on-cloudflare/SKILL.md',
    'windows/skills/build-windows-program/SKILL.md', 'salesforce/skills/deploy-to-org/SKILL.md',
    'docs/engineering/department-template.md', 'skills/change/change-kvell/SKILL.md', 'skills/move/move-kvell/SKILL.md']) {
    if (!links.has(route)) problem('OWNER.md', 'missing route to ' + route);
}
for (const name of [...links, 'cloudflare/combined/calendar.ts', 'scripts/installation.mjs', 'scripts/installation.test.mjs', 'LICENSE.md', 'package.json', 'package-lock.json',
    'cloudflare/package-lock.json', 'core/engine/rust-toolchain.toml', 'core/engine/Cargo.lock']) read(name);
for (const name of ['core/screens/staticresources/kvellRules.resource', 'core/door/kvellDoor.wasm']) {
    const binary = read(name);
    if (binary && !WebAssembly.validate(binary)) problem(name, 'invalid WebAssembly');
}
if (!process.exitCode) console.log('Owner guide links, selected build files and WASM format checked. No live checks run.');
