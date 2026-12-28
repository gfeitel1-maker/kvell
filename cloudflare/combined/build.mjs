import { publish } from './assets.mjs';
// Run from the repository root with an empty output path. The trial stays separate.
import { execFileSync as run } from 'node:child_process';
import { existsSync, readFileSync as read, readdirSync, writeFileSync as write, mkdirSync, copyFileSync, appendFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { verify } from './verify.mjs';
import { screens } from '../../core/build/screens.mjs';
import { rollup } from 'rollup';
import { combinedPreview } from '../trial/rollup.config.mjs';
import replace from '@rollup/plugin-replace';
import { localProfile } from './department.ts';
import assert from 'node:assert/strict';

// Standalone builds exclude the school adapter and room service.
import { editions } from './editions.mjs';

const localOnly = {
    name: 'local-assignment-host',
    resolveId(id, from) {
        if (!from) return;
        if (from === resolve('core/preview/placement.js') && id === './app') return '\0school-off';
        if (id.endsWith('/shared.ts') && resolve(from, '..', id) === resolve('cloudflare/combined/shared.ts')) return '\0rooms-off';
    },
    load(id) {
        if (id === '\0school-off') return 'export const refreshSchool=null,canCompare=null,schoolWeek=null;';
        if (id === '\0rooms-off') return `
            export const poolDay=()=>({staff:[],partial:[]}), bookings=()=>[], needsCampCheck=()=>false,
              checkCampPlan=null, floatIndex=null, placeFloat=null, poolWeek=null,
              projectSchool=null, saveSchool=null, sharedStaffing=null;`;
    },
    generateBundle(_, bundle) {
        for (const item of Object.values(bundle)) {
            for (const id of Object.keys(item.modules ?? {})) {
                assert(!id.endsWith('/core/preview/app.js') && !id.endsWith('/combined/shared.ts'), 'Unexpected adapter '+id);
            }
        }
    },
};

function standalonePage(html, edition) {
    const title = editions.get(edition);
    assert(title);
    const page = html.replace('<html lang="en">', '<html lang="en" data-edition="'+edition+'">')
        .replace(/<section id="school"[\s\S]*?<\/section>/, '')
        .replace(/<a class="camp-link"[^>]*>ECLC<\/a>/, '')
        .replace(/<dialog id="overview"[\s\S]*?<script type="module"/, '<script type="module"')
        .replace('Camp · Kvell', title+' · Kvell').replace('Opening Camp…', 'Opening '+title+'…');
    assert(!page.includes('<dialog') && page.includes('data-edition='));
    return page;
}

function checkLocal(file, edition) {
    const js = read(file('camp.js'),'utf8');
    assert.doesNotMatch(js, /\/api\/staffing|\/front-desk|mountCombined|sharedStaffing\(/);
    const html = readdirSync(file('.')).filter(name => name.endsWith('.html'));
    assert.deepEqual(html,['index.html']);
    for (const [id, fixture] of [['camp','Willow Day Camp'],['front-desk','Welcome Center'],['security','Campus Security']]) {
        assert.equal(js.includes(fixture), id === edition, fixture);
    }
}

const [, , destination, mode, previous] = process.argv;
if (mode === '--previous') {
    assert(previous && process.argv.length === 5, 'Supply one previous combined build');
} else if (process.argv.length > 4 || (mode !== undefined && !editions.has(mode))) throw new Error('Unknown department');
const edition = previous ? undefined : mode;
const out = resolve(destination);
mkdirSync(out);
const file = (name) => join(out, name);
const input = combinedPreview();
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

const page = publish(out, read('cloudflare/combined/camp.html', 'utf8'), Boolean(edition), previous)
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
    // The independent post host contains neither the school mount nor room services.
    const security = file('security');
    run(process.execPath, ['cloudflare/combined/build.mjs', security, 'security'], {stdio:'inherit'});
    const prior = previous && join(previous, 'security');
    const entry = join(security, 'index.html');
    write(entry, publish(security, read(entry, 'utf8'), false, prior && existsSync(prior) ? prior : undefined, true));
    await verify(out);
}
