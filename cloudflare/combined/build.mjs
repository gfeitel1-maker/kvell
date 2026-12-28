import { createHash } from 'node:crypto';
// Run from the repository root with an empty output path. The trial stays separate.
import { execFileSync as run } from 'node:child_process';
import { readFileSync as read, writeFileSync as write, mkdirSync, copyFileSync, appendFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { verify } from './verify.mjs';
import { screens } from '../../core/build/screens.mjs';
import { rollup } from 'rollup';
import { combinedPreview } from '../trial/rollup.config.mjs';
import replace from '@rollup/plugin-replace';
import { localProfile } from './department.ts';
import { editions, localOnly, standalonePage, checkLocal } from './standalone.mjs';
const edition = process.argv[3];
if (process.argv.length > 4 || (edition !== undefined && !editions.has(edition))) throw new Error('Unknown department');
const out = resolve(process.argv[2]);
mkdirSync(out);
const file = (name) => join(out, name);
const input = combinedPreview();
if (!edition) write(file('app.js'), "import './camp.js';");
for (const [name, source] of Object.entries({
    'kvell-mark.svg': 'core/brand/kvell-mark.svg',
    'kvell-logo.svg': 'core/brand/kvell-logo.svg',
    'favicon.ico': 'core/brand/kvell.ico',
    _headers: 'cloudflare/trial/_headers',
}))
    copyFileSync(source, file(name));
appendFileSync(file('_headers'), '\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n');
run(process.execPath, ['core/build/page.mjs', '--css', file('kvell-page.css')]);
appendFileSync(
    file('kvell-page.css'),
    '.camp-link{color:var(--kv-blue-deep);font-size:var(--kv-text-sm);white-space:nowrap}@media(max-width:600px){.bar{height:auto;position:static;min-height:var(--kv-target-touch)}.bar header{flex-wrap:wrap;row-gap:var(--kv-space-1)}.bar ~ :is(#app,#camp-app){--kv-host-top:0}.bar #status{display:none}.picker select{max-width:35vw}}',
);
const shared = read('core/screens/lwc/kvellStyles/kvellStyles.css', 'utf8').replaceAll(':host', ':root');
// The preview uses the same TypeScript checks, erasure and LWC compiler as the application.
run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'], { stdio: 'inherit' });
const { output: target, ...options } = screens('core/preview/placement.js', file('camp.js'), {
    part: 'core/preview/part.js',
    first: [
        replace({preventAssignment:true, 'import.meta.kvellEdition': String(Boolean(edition)), 'import.meta.kvellProfile': edition ? JSON.stringify(localProfile(edition)) : 'undefined'}),
        ...(edition ? [localOnly] : []),
        input.plugins[0],
    ],
});
const workspace = await rollup(options);
try {
    await workspace.write(target);
} finally {
    await workspace.close();
}
run(
    'rustc',
    [
        '--edition',
        '2024',
        '--crate-type',
        'cdylib',
        '--target',
        'wasm32-unknown-unknown',
        '-C',
        'opt-level=s',
        '-C',
        'strip=symbols',
        'door/examples/camp.rs',
        '-o',
        file('camp.wasm'),
    ],
    { cwd: 'core/engine', stdio: 'inherit' },
);

// Bind each document to the module and engine built together.
const integrity = (name) => 'sha256-' + createHash('sha256').update(read(file(name))).digest('base64');
const page = read('cloudflare/combined/camp.html', 'utf8')
        .replace('SCRIPT_HASH', integrity('camp.js'))
        .replace('ENGINE_HASH', integrity('camp.wasm'))
        .replace(
        '/* shared */',
        () => read(file('kvell-page.css'), 'utf8').replaceAll('.bar ~ #app', '.bar ~ :is(#app,#camp-app)') + shared,
    );
if (edition) {
    write(file('index.html'), standalonePage(page, edition));
    checkLocal(file, edition);
} else {
    write(file('camp.html'), page);
    copyFileSync(file('camp.html'), file('index.html'));
    write(file('front-desk.html'),read(file('camp.html'),'utf8').replace('Camp · Kvell','Front Desk · Kvell').replace('Opening Camp…','Opening Front Desk…'));
    await verify(out);
}
