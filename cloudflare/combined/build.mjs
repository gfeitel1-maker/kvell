import { createHash } from 'node:crypto';
// Run from the repository root with an empty output path. The trial stays separate.
import { execFileSync as run } from 'node:child_process';
import { lstatSync, renameSync, existsSync, readFileSync as read, readdirSync, writeFileSync as write, mkdirSync, copyFileSync, appendFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { verify } from './verify.mjs';
import { screens } from '../../core/build/screens.mjs';
import erase from '../../core/build/eraseTypes.cjs';
import { rollup } from 'rollup';
import school, { combinedPreview } from '../trial/rollup.config.mjs';
import replace from '@rollup/plugin-replace';
import { departments, locations, qualified, people } from './room.ts';
import { localProfile } from './department.ts';
import assert from 'node:assert/strict';

// Standalone builds exclude the school adapter and room service.
import { editions, installedSelection, selection, localExamples } from './editions.ts';

const localOnly = rooms => ({
    name: 'local-assignment-host',
    resolveId(id, from) {
        if (!from) return;
        if (from === resolve('core/preview/placement.js') && id === './app') return '\0school-off';
        if (!rooms && id.endsWith('/shared.ts') && resolve(from, '..', id) === resolve('cloudflare/combined/shared.ts')) return '\0rooms-off';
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
                assert(!id.endsWith('/core/preview/app.js') && (rooms || !id.endsWith('/combined/shared.ts')), 'Unexpected adapter '+id);
            }
        }
    },
});

function standalonePage(html, edition, rooms) {
    const title = selection([edition]).get(edition);
    assert(title);
    const page = html.replace('<html lang="en">', '<html lang="en" data-edition="'+edition+'">')
        .replace(/<section id="school"[\s\S]*?<\/section>/, '')
        .replace(/<dialog id="overview"[\s\S]*?<\/dialog>/, '')
        .replace(/<dialog id="staffing"[\s\S]*?<\/dialog>/, match => rooms ? match : '')
        .replace('Camp · Kvell', title+' · Kvell').replace('Opening Camp…', 'Opening '+title+'…');
    assert(page.includes('<dialog')===rooms && page.includes('data-edition='));
    return page;
}

function checkLocal(file, edition, rooms) {
    const js = read(file('camp.js'),'utf8');
    assert.equal(js.includes('/api/staffing'), rooms);
    assert.doesNotMatch(js, /\/front-desk|mountCombined/);
    const html = readdirSync(file('.')).filter(name => name.endsWith('.html'));
    assert.deepEqual(html,['index.html']);
    for (const [id, fixture] of [['camp','Willow Day Camp'],['camp','Woodworking'],['camp','Liv Moss'],['camp','Pathfinders'],['front-desk','Welcome Center'],['security','Campus Security'],['fitness','Community Fitness'],['fitness','Strength class'],['facilities','Willow Facilities']]) {
        assert.equal(js.includes(fixture), id === edition, fixture);
    }
    for (const {id,name} of localExamples) {
        assert.equal(js.includes('"name": '+JSON.stringify(name)), id === edition, name);
    }
}

const files = ['camp.js', 'camp.wasm', 'kvellRules.wasm'];
const digest = bytes => createHash('sha256').update(bytes).digest();
const integrity = hash => 'sha256-' + hash.toString('base64');
const folder = hashes => 'v-' + digest(Buffer.concat(hashes)).toString('hex') + '/';

function checkEdition(id) {
    assert(typeof id === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(id) && editions.has(id), 'Invalid combined edition');
}

// Keep exactly the last document's files, never a recursive copy of the last build.
function retain(out, previous, current, edition) {
    const html = read(join(previous, 'index.html'), 'utf8');
    const match = html.match(/<script type="module" integrity="([^"]+)" data-engine="([^"]+)" src="\/(?:([a-z][a-z0-9-]{0,60})\/)?(v-[a-f0-9]{64}\/)?camp\.js">/);
    assert(match && (match[3] ?? '') === edition && (edition ? html.includes('data-edition="'+edition+'"') : html.includes('id="staffing"')), 'Expected a previous combined preview');
    const [, script, engine, , dir = ''] = match;
    assert(lstatSync(join(previous, dir.slice(0, -1))).isDirectory(), 'Expected a previous release directory');
    const assets = files.map(name => {
        const path = join(previous, dir, name);
        assert(lstatSync(path).isFile());
        return read(path);
    });
    const hashes = assets.map(digest);
    assert(script === integrity(hashes[0]) && engine === integrity(hashes[1]) &&
        (!dir || dir === folder(hashes)), 'Previous preview files disagree');
    if (dir === current) return;
    if (dir) mkdirSync(join(out, dir));
    files.forEach((name, i) => write(join(out, dir, name), assets[i], {flag:'wx'}));
}

// Both engines load beside the script. Any byte change gives all three a new URL.
export function publish(out, template, standalone, previous, edition = '') {
    if (edition !== '') checkEdition(edition);
    const hashes = files.map(name => digest(read(join(out, name))));
    const dir = standalone ? '' : folder(hashes);
    if (dir) {
        mkdirSync(join(out, dir));
        for (const name of files) renameSync(join(out, name), join(out, dir, name));
        if (previous) retain(out, previous, dir, edition);
    }
    return template.replace('SCRIPT_HASH', integrity(hashes[0]))
        .replace('ENGINE_HASH', integrity(hashes[1]))
        .replace('src="/camp.js"', 'src="/' + (edition ? edition+'/' : '') + dir + 'camp.js"');
}

const shared = read('core/screens/lwc/kvellStyles/kvellStyles.css', 'utf8').replaceAll(':host', ':root');

async function bundle({ output, ...options }, file = output.file) {
    const app = await rollup(options);
    try {
        await app.write({ ...output, file });
    } finally {
        await app.close();
    }
}

// The public host and static examples never receive a storage capability.
function installation(enabled) {
    return replace({preventAssignment:true, 'import.meta.kvellInstalled': String(enabled)});
}

function installedPage(page,id,season) {
    if (season) page=page.replace('<html ', '<html data-first="'+season.first+'" data-weeks="'+season.weeks+'" ');
    page = page.replace(/<script type="module"([^>]*) src="([^"]+)"><\/script>/,
        '<script type="application/json"$1 data-department="'+id+'" data-editor="$2"></script><script type="module" src="./access.js"></script>');
    assert(page.includes('data-editor='));
    return page.replaceAll('Kvell (preview)', 'Kvell')
        .replace('Fictional data only · Reload to reset', '')
        .replace('</header>', '<span class="kv-status" role="status" id="installation-status">Opening saved data…</span></header>');
}

let engine;
// Only the combined synthetic host offers these destinations. Independent builds stay local.
const directory = [...installedSelection(['eclc', ...editions.keys()])].map(([key, label]) => {
    if (key === 'eclc') return {key, label, places:'Rooms', path:'/'};
    const {words} = localProfile(key);
    const places = words.rooms[0].toUpperCase() + words.rooms.slice(1);
    const path = ['camp','front-desk'].includes(key) ? '/' + key + '.html' : '/' + key + '/';
    return {key, label, places, path};
});
function combinedDirectory(page) {
    return page.replace(/<div class="bar" id="department-banner">.*?<\/div>/, '').replace('<body>', `<body data-directory='${JSON.stringify(directory)}'>`);
}

async function build(destination, edition, previous, installed = false, rooms = false) {
    const profile = edition && edition !== 'eclc' && localProfile(edition);
    if (rooms) {
        const room = departments.indexOf(editions.get(edition));
        assert(room >= 0 && !installed);
        assert.deepEqual(profile.example.groups.slice(0,locations[room].length).map(g=>g.name),locations[room]);
        for(const {post} of profile.restrictions){
            if(post>locations[room].length)continue;
            assert(edition==='security' && locations[room][post-1]==='Visitor gate');
            assert.deepEqual(people.filter((_,i)=>qualified(room,i,post-1)),['Jess Lake']);
        }
        Object.assign(profile, {room, shared:true});
    }
    const out = resolve(destination);
    mkdirSync(out);
    const file = name => join(out, name);
    const trial = name => copyFileSync('cloudflare/trial/' + name, file(name));
    trial('_headers');
    copyFileSync('core/brand/kvell-mark.svg', file('kvell-mark.svg'));
    copyFileSync('core/brand/kvell.ico', file('favicon.ico'));
    run(process.execPath, ['core/build/page.mjs', '--css', file('kvell-page.css')]);
    if (edition === 'eclc') {
        trial('index.html');
        if (!installed) return bundle(school, file('app.js'));
        const inject = {
            name: 'school-storage',
            transform(code, id) {
                if (id !== resolve('core/preview/app.js')) return;
                return "import { openStorage } from '../../cloudflare/combined/storage.ts';\n" +
                    code.replace('globalThis.kvellOpenStorage(', 'openStorage(');
            },
        };
        return bundle({...school, plugins:[inject, installation(true), ...school.plugins]}, file('app.js'));
    }
    copyFileSync('core/brand/kvell-logo.svg', file('kvell-logo.svg'));
    appendFileSync(file('_headers'), '\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n');
    appendFileSync(
        file('kvell-page.css'),
        '@media(max-width:600px){.bar{height:auto;position:static;min-height:var(--kv-target-touch)}.bar header{flex-wrap:wrap;row-gap:var(--kv-space-1)}.bar ~ :is(#app,#camp-app){--kv-host-top:0}.bar #status{display:none}.picker select{max-width:35vw}}',
    );
    await bundle(screens('core/preview/placement.js', file('camp.js'), {
        part: 'core/preview/part.js',
        first: [
            installation(installed),
            replace({preventAssignment:true, 'import.meta.kvellEdition': String(Boolean(edition)), 'import.meta.kvellProfile': edition ? JSON.stringify(profile) : 'undefined'}),
            ...(edition ? [localOnly(rooms)] : []),
            combinedPreview().plugins[0],
        ],
    }));
    // All selected staffing departments run the same engine. Compile it once per build.
    if (!engine) {
        run('rustc', [
            '--edition', '2024', '--crate-type', 'cdylib', '--target', 'wasm32-unknown-unknown',
            '-C', 'opt-level=s', '-C', 'strip=symbols', 'door/examples/camp.rs', '-o', file('camp.wasm'),
        ], { cwd: 'core/engine', stdio: 'inherit' });
        engine = read(file('camp.wasm'));
    } else write(file('camp.wasm'), engine);

    const invites = departments.map((label,i) =>
        `<label class="kv-field">${label} code<input id="invite-${i}" readonly class="kv-input"></label>`).join('');
    const page = publish(out, read('cloudflare/combined/camp.html', 'utf8').replace('<!-- director invitations -->', invites), Boolean(edition), previous)
        .replace(
            '/* shared */',
            () => read(file('kvell-page.css'), 'utf8').replaceAll('.bar ~ #app', '.bar ~ :is(#app,#camp-app)') + shared,
        );
    if (edition) {
        write(file('index.html'), standalonePage(page, edition, rooms));
        checkLocal(file, edition, rooms);
    } else {
        write(file('camp.html'), combinedDirectory(page));
        copyFileSync(file('camp.html'), file('index.html'));
        write(file('front-desk.html'),combinedDirectory(page).replace('Camp · Kvell','Front Desk · Kvell').replace('Opening Camp…','Opening Front Desk…'));
        // The independent post host contains neither the school mount nor room services.
        for (const id of editions.keys()) {
            if (id==='camp' || id==='front-desk') continue;
            checkEdition(id);
            const dir = file(id);
            await build(dir, id, undefined, false, departments.includes(editions.get(id)));
            const prior = previous && join(previous, id);
            const entry = join(dir, 'index.html');
            write(entry, publish(dir, combinedDirectory(read(entry, 'utf8')), false, prior && existsSync(prior) ? prior : undefined, id));
        }
        await verify(out);
    }
}

async function independent(destination, ids, installed, seasons={}) {
    const selected = installed ? installedSelection(ids) : selection(ids);
    const root = resolve(destination);

    const copy = (from, to) => copyFileSync(from, join(root, to));
    const multi = selected.size > 1;
    const admin = '<a data-organization hidden href="?organization">Organization and permissions</a>';
    if (multi) mkdirSync(root);
    const access = installed && await rollup({input:'cloudflare/combined/installedAccess.ts',plugins:[erase.eraseTypes()]});
    if(access && multi)await access.write({file:join(root,'access.js'),format:'es'});
    for (const [id, label] of selected) {
        const dir = multi ? join(root, id) : root;
        await build(dir, id, undefined, installed);
        if(installed && id==='eclc')appendFileSync(join(dir,'kvell-page.css'),shared);
        if(installed){
            const styles=read(join(dir,'index.html'),'utf8')+read(join(dir,'kvell-page.css'),'utf8');
            assert(styles.includes('.kv-staff-row') && styles.includes('.kv-panel-card'), 'Missing schedule styles for '+id);
        }
        if(access)await access.write({file:join(dir,'access.js'),format:'es'});
        const js = read(join(dir, id === 'eclc' ? 'app.js' : 'camp.js'), 'utf8');
        assert.equal(js.includes('/api/kvell/v1/departments/'), installed, 'Wrong storage mode for ' + id);
        if (multi || installed) {
            const page = join(dir, 'index.html');
            const source = read(page, 'utf8');
            const html = source.replace('src="/camp.js"', 'src="./camp.js"')
                .replace('href="/favicon.ico"', 'href="./favicon.ico"')
                .replace('<h1>Kvell (preview)</h1>', '<h1><a href="../">Departments</a> · ' + label + '</h1>');
            const content = multi ? html : installed ? source.replace('</header>',admin+'</header>') : source;
            write(page, installed ? installedPage(content,id,seasons[id]) : content);
        }
    }
    if (multi) {
        const first = ids[0] + '/';
        for (const file of ['_headers', 'kvell-page.css', 'favicon.ico', 'kvell-mark.svg']) copy(join(root, first, file), file);
        if(!installed || ids[0]!=='eclc')appendFileSync(join(root, 'kvell-page.css'), shared);
        const links = [...selected].map(([id, label]) => '<a data-department="'+id+'" class="kv-button kv-button_secondary" href="./' + id + '/">' + label + '</a>').join('');
        const body = installed
            ? '<nav class="kv-actions"></nav>'+admin+'<template>'+links+'</template><script type="module" src="./access.js"></script>'
            : '<p>Fictional data only. Leaving a department resets its changes.</p><nav class="kv-actions">'+links+'</nav>';
        const html = read('cloudflare/trial/index.html', 'utf8')
            .replace(/<div id="app">[\s\S]*?<\/script>/, '<main class="kv-panel-card"><h2>Departments</h2>'+body+'</main>');
        write(join(root, 'index.html'), installed ? html.replaceAll('Kvell (preview)', 'Kvell') : html);
    }
}

if (import.meta.main) {
    const [destination, mode, ...args] = process.argv.slice(2);
    if (!destination) throw new Error('Supply a fresh output directory');
    run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'], { stdio: 'inherit' });
    if (mode === '--record') {
        assert.equal(args.length,0,'Pipe a verified installation record through standard input');
        const {installationRecord}=await import('../../scripts/installation.mjs');
        const plan=installationRecord(read(0,'utf8'));
        await independent(destination,plan.departments,plan.mode==='installed',plan.seasons);
    } else if (mode === '--only' || mode === '--install') await independent(destination, args, mode === '--install');
    else if (mode === '--previous') {
        assert(args.length === 1 && args[0], 'Supply one previous combined build');
        await build(destination, undefined, args[0]);
    } else {
        if (args.length || (mode !== undefined && !editions.has(mode))) throw new Error('Unknown department');
        await build(destination, mode);
    }
}
