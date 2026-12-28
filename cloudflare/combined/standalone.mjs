// A single-department static preview has no school adapter or shared room service.
import { resolve } from 'node:path';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';

export const editions = new Map([['camp','Camp'],['front-desk','Front Desk'],['security','Security']]);

export const localOnly = {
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

export function standalonePage(html, edition) {
    const title = editions.get(edition);
    assert(title);
    const page = html.replace('<html lang="en">', '<html lang="en" data-edition="'+edition+'">')
        .replace(/<section id="school"[\s\S]*?<\/section>/, '')
        .replace(/<a class="camp-link"[^>]*>ECLC<\/a>/, '')
        .replace(/<dialog id="overview"[\s\S]*?<script type="module"/, '<script type="module"')
        .replace('Camp · Kvell', title+' · Kvell').replace('Opening Camp…', 'Opening '+title+'…');
    assert(!page.includes('<dialog') && page.includes('data-edition=') && page.includes('src="/camp.js"'));
    return page;
}

export function checkLocal(file, edition) {
    const js = readFileSync(file('camp.js'),'utf8');
    assert.doesNotMatch(js, /\/api\/staffing|\/front-desk|mountCombined|sharedStaffing\(/);
    const html = readdirSync(file('.')).filter(name => name.endsWith('.html'));
    assert.deepEqual(html,['index.html']);
    for (const [id, fixture] of [['camp','Willow Day Camp'],['front-desk','Welcome Center'],['security','Campus Security']]) {
        assert.equal(js.includes(fixture), id === edition, fixture);
    }
}
