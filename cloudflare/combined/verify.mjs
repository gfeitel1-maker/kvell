// Compare the two actual routes in one throwaway Chromium session.
// No component names, font values or measurements are read from the candidate's source.
import { editions } from './editions.ts';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { startChrome, sleep } from '../../skills/tools/browser.mjs';

export async function verify(out) {
    const files = new Set(readdirSync(out, {recursive:true, withFileTypes:true})
        .filter(entry => entry.isFile())
        .map(entry => relative(out, join(entry.parentPath, entry.name)).split(sep).join('/')));
    const script = readFileSync(join(out, 'index.html'), 'utf8').match(/src="\/(v-[a-f0-9]{64}\/camp\.js)"/)[1];
    const engine = script.replace('camp.js', 'camp.wasm');
    for (const bundle of [...files].filter(name => /\.[cm]?[jt]s$/.test(name))) {
        assert.doesNotMatch(
            readFileSync(join(out, bundle), 'utf8'),
            /\b(localStorage|sessionStorage|indexedDB|XMLHttpRequest|sendBeacon|WebSocket)\b|\/api\/kvell\/v1\/departments\//,
            'The combined examples must stay in memory',
        );
    }
    const mime = {
        html: 'text/html',
        css: 'text/css',
        js: 'text/javascript',
        wasm: 'application/wasm',
        svg: 'image/svg+xml',
        ico: 'image/x-icon',
    };
    const csp = readFileSync(join(out, '_headers'), 'utf8').match(/Content-Security-Policy: (.*)/)[1];
    // Hold one department's engine while the other is ready. Neither menu is safe yet.
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    let stale, served;
    const server = createServer(async (request, response) => {
        const name = request.url.split('?')[0].slice(1).replace(/(^|\/)$/, '$1index.html');
        if (request.method !== 'GET' || !files.has(name) || name === '_headers') {
            response.writeHead(404).end();
            return;
        }
        if (name === engine) await pending;
        response.writeHead(200, { 'Content-Type': mime[name.split('.').at(-1)], 'Content-Security-Policy': csp });
        if (request.url === '/camp.html?fixture') {
            // Only this loopback server provides a second installation. No public query switch.
            const fixture = {
                name: 'Workshop', minimum: 1, ideal: 2, imports: 'disabled',
                words: {center:'Workshop', teacher:'maker', teachers:'makers', room:'studio', rooms:'studios', ageGroup:'team', ageGroups:'teams'}
            };
            response.end(readFileSync(join(out, name),'utf8').replace('</head>',
                `<meta name="assignment-profile" content='${JSON.stringify(fixture)}'></head>`));
            return;
        }
        const bytes = readFileSync(join(out, name));
        // Still executable, but from a different build. Only integrity checks should reject these.
        if (stale === name) {
            served = name;
            response.end(Buffer.concat([bytes, name === script ? Buffer.from('\n') : Buffer.from([0, 1, 0])]));
            return;
        }
        response.end(bytes);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    let chrome;
    try {
        const url = 'http://127.0.0.1:' + server.address().port + '/';
        chrome = await startChrome({
            port: 0,
            width: 1280,
            height: 900,
            profile: mkdtempSync(join(tmpdir(), 'kvell-compare-')),
            args: ['--disable-background-networking'],
        });
        const waitFor = async (selector) => {
            for (let i = 0; i < 100; i++) {
                if (await chrome.js('return deep(document,' + JSON.stringify(selector) + ').length>0;')) return;
                await sleep(75);
            }
            assert.fail('Missing shared control ' + selector);
        };
        await chrome.send('Page.navigate', { url: url + 'camp.html' });
        try {
            await waitFor('#school c-kvell-app');
            assert(await chrome.js(`return ['school','summer'].every(id => !document.getElementById(id).getClientRects().length)`),
                'A department became interactive before the combined workspace was ready');
        } finally {
            release();
        }
        await waitFor('#summer:not([hidden]) [data-overview]');
        await chrome.js(`document.querySelector('#summer footer a[href="?organization"]').click();`);
        await waitFor('main form fieldset textarea');
        assert.equal(await chrome.js(`
            const form=document.querySelector('main form');
            const jobs=form.querySelector('textarea');
            jobs.value='Instructor';
            jobs.dispatchEvent(new Event('input',{bubbles:true}));
            form.requestSubmit();
            return form.querySelectorAll('fieldset').length;
        `), editions.size+1);
        await waitFor('main form:not([inert]) fieldset');
        assert(await chrome.js(`return document.querySelector('main [role=status]').textContent.startsWith('Saved changes');`));
        const rejected = new Set();
        chrome.on('Log.entryAdded', ({ entry }) => {
            if (/integrity/i.test(entry.text)) {
                for (const asset of [script, engine]) {
                    if (entry.text.includes(url + asset)) rejected.add(asset);
                }
            }
        });
        await chrome.send('Log.enable');
        for (const asset of [script, engine]) {
            stale = asset;
            await chrome.send('Page.navigate', { url: url + 'front-desk.html?stale=' + asset });
            for (let i = 0; i < 100 && !rejected.has(asset); i++) await sleep(50);
            assert.equal(served, asset);
            assert(rejected.has(asset), 'Browser did not reject ' + asset);
            assert(await chrome.js(`return document.querySelector('#loading a')?.getClientRects().length > 0 &&
                ['school','summer'].every(id => !document.getElementById(id).getClientRects().length)`), 'Mixed build opened ' + asset);
            stale = undefined;
            await chrome.js("document.querySelector('#loading a').click()");
            await waitFor('#summer:not([hidden]) c-kvell-app');
            await waitFor('.day-slot button');
            assert(await chrome.js("return deep(document,'.day-slot button').some(b => b.getClientRects().length) && !document.querySelector('#loading')"));
        }
        await chrome.send('Log.disable');
        await checkDepartmentSwitch(chrome, waitFor, 1280);
        await checkDepartmentSwitch(chrome, waitFor, 390);
        const fitness = await chrome.js("return new URL(JSON.parse(document.body.dataset.directory).find(d=>d.key==='fitness').path,location.href).href");
        const security = await chrome.js("return new URL(JSON.parse(document.body.dataset.directory).find(d=>d.key==='security').path,location.href).href");
        await chrome.send('Page.navigate', { url: fitness });
        await waitFor('#summer:not([hidden]) c-kvell-home');
        await verifySeries(chrome, waitFor);
        await chrome.send('Page.navigate', { url: url + 'facilities/' });
        await verifyFacilities(chrome,waitFor);
        await chrome.send('Page.navigate', { url: security });
        await waitFor('.day-slot button');
        assert(await chrome.js(`return document.title.includes('Security') && document.querySelector('#staffing #invite-5') && !document.querySelector('.picker, #school, #loading')`));
        await checkCampPhoneMove(chrome, waitFor, url);
        await chrome.send('Emulation.setDeviceMetricsOverride', {width:320,height:850,deviceScaleFactor:1,mobile:false});
        await checkPlacementBoards(chrome, waitFor, url, 320);
        for (const width of [1280, 768, 375, 320]) {
            await chrome.send('Emulation.setDeviceMetricsOverride', {
                width,
                height: 900,
                deviceScaleFactor: 1,
                mobile: false,
            });
            await checkPlacementBoards(chrome, waitFor, url, width);
            await chrome.send('Page.navigate', { url: fitness });
            await waitFor('#summer:not([hidden]) c-kvell-home');
            await waitFor('.day-slot button');
            assert(await chrome.js(`return document.title.includes('Fitness') && document.querySelector('#invite-3') && !document.querySelector('.picker, #school, #loading') &&
                document.documentElement.scrollWidth <= innerWidth`), 'Fitness must open independently at '+width);
            await chrome.js(`deep(document,'[data-screen="setup"]')[0].click()`);
            await waitFor('[data-action="fitness"]');
            assert(await chrome.js(`
                const form=document.querySelector('[data-action="fitness"]');
                form.closest('details').open=true;
                if (!form.getClientRects().length || document.documentElement.scrollWidth>innerWidth) return false;
                form.elements.sessionEnd.value='08:30';
                form.requestSubmit();
                if(!document.querySelector('#notice').textContent.includes('before')) return false;
                form.elements.sessionEnd.value='11:00';
                form.elements.classLabel.value='Morning mobility';
                form.elements.awayStart.value='08:45';
                const current=()=>document.querySelector('form[data-action="fitness"]');
                const add=key=>current().querySelector('button[data-fitness="'+key+'"]:not([data-remove])').click();
                add('sessions');
                add('training');
                const fields=current().elements;
                fields.classLabel1.value='Spin';
                fields.sessionDay1[0].checked=true;
                fields.awayDay1[0].checked=true;
                for(const field of ['session','away']){
                    current().requestSubmit();
                    if(!document.querySelector('#notice').textContent.includes('overlap'))return false;
                    fields[field+'Start1'].value=field==='session'?'13:00':'14:00';
                    fields[field+'End1'].value=field==='session'?'14:00':'15:00';
                }
                current().requestSubmit();
                return document.querySelector('#notice').textContent.includes('updated');
            `),'Fitness setup must reject invalid times and accept corrections at '+width);
            await chrome.js(`deep(document,'[data-screen="home"]')[0].click()`);
            await waitFor('.day-slot button');
            await chrome.js(`deep(document,'.day-slot button')[0].click(); deep(document,'[data-screen="leave"]')[0].click()`);
            await waitFor('[data-action="away:3"]');
            assert(await chrome.js(`const text=document.querySelector('#content').textContent;
                return text.includes('Spin') && text.includes('Training 2:00 PM–3:00 PM') && text.includes('Morning mobility') && text.includes('Training 8:45 AM–10:00 AM')`));

            await waitFor('[data-action="away:3"]');
            await chrome.js(`document.querySelector('[data-action="away:3"]').click()`);
            await waitFor('[data-action="relieve:3:0:0"]');
            assert(await chrome.js(`
                const relief=document.querySelector('[data-action="relieve:3:0:0"]');
                const {person,start,end}=relief.elements;
                if (!person.options[1].disabled || person.options[2].disabled ||
                    start.value!=='10:00' || end.value!=='11:00') return false;
                // Removing a disabled attribute must never grant instructor clearance.
                person.options[1].disabled=false;
                person.value='1';
                relief.requestSubmit();
                if(!document.getElementById('notice').textContent.includes('clearance')) return false;
                person.value='2';
                start.value='11:00';
                end.value='12:00';
                relief.requestSubmit();
                if(!document.getElementById('notice').textContent.includes('gap')) return false;
                start.value='10:00';
                end.value='11:00';
                relief.requestSubmit();
                return true;
            `),'Only a qualified substitute can take the class');
            await openShifts(chrome,5);
            await waitFor('[data-action="shift:5:3:0"]');
            assert(await chrome.js(`
                const later=document.querySelector('[data-action="relieve:3:0:0"]');
                if(later.elements.start.value!=='13:00' || later.elements.end.value!=='14:00')return false;
                later.elements.person.value='2';
                later.requestSubmit();
                return !!document.querySelector('template[data-shift="5:3:0:1"]');
            `),'The same substitute can cover a second class without filling the break');
            await chrome.js(`deep(document,'[data-screen="setup"]')[0].click()`);
            await waitFor('[data-action="fitness"]');
            await chrome.js(`
                const form=document.querySelector('[data-action="fitness"]');
                form.closest('details').open=true;
                for(const day of [...form.elements.awayDay,...form.elements.awayDay1]) day.checked=false;
                form.requestSubmit();
                deep(document,'[data-screen="day"]')[0].click();
            `);
            await waitFor('c-kvell-daily-view');
            assert(await chrome.js(`return deep(document,'[data-coverage-place]').length===3 && deep(document,'[data-open-place]').length===1 && deep(document,'[data-coverage-place]')[0].hasAttribute('data-open-place') &&
                !document.querySelector('#content').textContent.includes('Training 08:45')`),'Turning off training must preserve ordinary post and class coverage');
            assert(await chrome.js(`return !document.querySelector('[data-action="relieve:3:0:0"]') &&
                document.documentElement.scrollWidth<=innerWidth`),'Confirmed class relief must close the gap');
            let reference, rooms, screens;
            for (const route of ['index.html', 'camp.html','front-desk.html']) {
                const desk=route==='front-desk.html';
                await chrome.send('Page.navigate', { url: url + route });
                for (let i = 0; i < 80; i++) {
                    if (
                        await chrome.js(
                            'return location.pathname=== ' +
                                JSON.stringify('/' + route) +
                                ' && document.readyState==="complete"',
                        )
                    )
                        break;
                    await sleep(80);
                }
                assert.equal(await chrome.js('return location.pathname'), '/' + route);
                await waitFor(desk ? '#summer:not([hidden]) c-kvell-app' : route === 'camp.html' ? '#summer:not([hidden]) [data-overview]' : '#school:not([hidden]) [data-overview]');
                await waitFor('c-kvell-home');
                await waitFor('.day-slot button');
                const metrics = await chrome.js(`
                    await document.fonts.ready;
                    const first=(sel)=>deep(document,sel)[0];
                    const frame=first('c-kvell-app');
                    if(!frame||!first('c-kvell-nav'))throw Error('Shared frame required');
                    const heading=innerWidth>900?first('c-kvell-heading').shadowRoot.querySelector('h1'):frame.shadowRoot.querySelector('.toolbar h1');
                    const home=first('c-kvell-home');
                    const tiles=[...home.shadowRoot.querySelectorAll('.day-slot .day')];
                    const week=home.shadowRoot.querySelector('.week');
                    const box=(el)=>{const style=getComputedStyle(el);return ['fontFamily','fontSize','fontWeight','lineHeight','padding','borderRadius','color','backgroundColor'].map(k=>style[k]);};
                    const rect=week.getBoundingClientRect();
                    const panels = [...home.shadowRoot.querySelectorAll('[data-panel]')].map(el=>el.dataset.panel);
                    const actions = [...home.shadowRoot.querySelectorAll('[data-count], [data-panel="plan"] [data-action]')];
                    const nav = [...first('c-kvell-nav').shadowRoot.querySelectorAll('[data-screen]')].map(el=>el.dataset.screen);
                    const selected=tiles.find(t=>t.classList.contains('kv-selected'));
                    const label=selected.querySelector('.day-name');
                    const tone=getComputedStyle(label).getPropertyValue('--kv-'+(label.classList.contains('kv-today-name')?'blue':'ink')).trim();
                    const rgb=tone.match(/^#([0-9a-f]{6})$/i)?.[1].match(/../g).map(h=>parseInt(h,16));
                    return {selected:box(selected),label:box(label),labelColor:rgb?'rgb('+rgb.join(', ')+')':tone,
                        panels,nav,dates:tiles.map(t=>t.querySelector('.day-name').textContent + t.dataset.date),look:[...actions.map(box),box(heading),box(first('c-kvell-nav').shadowRoot.querySelector('[data-screen="home"]')),box(week),box(tiles[0]),box(tiles[0].querySelector('.day-name'))],
                        edges:[Math.round(rect.left),Math.round(document.documentElement.clientWidth-rect.right)],sizes:tiles.map(t=>[t.offsetWidth,t.offsetHeight]),
                        overflow:document.documentElement.scrollWidth>innerWidth};
                `);
                assert.equal(metrics.overflow, false, route + ' at ' + width);
                let coverageHeader;
                const compareRooms = async () => {
                    await chrome.js(`deep(document,'[data-screen="rooms"]')[0].click()`);
                    await waitFor('c-kvell-rooms');
                    await waitFor('[data-bar="add-room"]');
                    await waitFor('.board-card');
                    await waitFor('.kv-placement .group .card-name');
                    const header=await boardHeader(chrome);
                    if (route==='camp.html') assert.deepEqual(header,coverageHeader,'Groups and Coverage header geometry at '+width);
                    const placement = await personAppearance(chrome, '.kv-placement .group .card-name');
                    assert.deepEqual(actual[0].person, placement, 'Coverage person must match placement at ' + width);
                    return chrome.js(`
                        const root=deep(document,'c-kvell-rooms')[0].shadowRoot;
                        const style=e=>{const s=getComputedStyle(e);return [s.fontSize,s.padding,s.borderRadius,s.gap];};
                        return {
                            picks:deep(document,'select[data-pick]').map(e=>[e.dataset.pick,...style(e)]),
                            actions:deep(document,'button[data-bar]').map(e=>[e.dataset.bar,...style(e)]),
                            lists:[...root.querySelectorAll('[data-list]')].map(e=>[e.dataset.list,...style(e)]),
                            board:style(root.querySelector('c-kvell-usual-rooms').shadowRoot.querySelector('.board-card'))
                        };
                    `);
                };
                const actual = await screenContract(chrome, waitFor, value => { coverageHeader = value; });
                if (!reference) {
                    screens = actual;
                    rooms = await compareRooms();
                    reference = metrics;
                    continue;
                }
                assert.deepEqual(actual, screens, 'Shared route, toolbar or token drift at ' + width);
                if(desk) {
                    assert.deepEqual(metrics.dates.map(date=>date.slice(0,3)),['Tue','Wed','Thu','Fri','Sat']);
                    assert.equal(await chrome.js("return document.querySelectorAll('#summer [data-overview]').length"),1);
                } else assert.deepEqual(metrics.dates,reference.dates,'Week dates must follow ECLC across year boundaries');
                assert.deepEqual(metrics.panels,reference.panels,'Weekly panel order at ' + width);
                assert.deepEqual(metrics.nav.filter(k=>k!=='people'),reference.nav.filter(k=>k!=='people'),'Menu order at ' + width);
                if(desk){
                    // Monday is closed at the desk. Compare the selected tile in each calendar
                    // and verify its label against the shared today or future token.
                    assert.deepEqual(metrics.look.slice(0,-2),reference.look.slice(0,-2));
                    assert.deepEqual(metrics.selected,reference.selected);
                    const expected=[...reference.label];
                    expected[6]=metrics.labelColor;
                    assert.deepEqual(metrics.label,expected);
                } else assert.deepEqual(metrics.look, reference.look, 'Shared heading, rail and week token drift at ' + width);
                assert.deepEqual(metrics.edges, reference.edges, 'Shared page gutters at ' + width);
                assert.equal(metrics.sizes.length, 5);
                const actions = await chrome.js(`
                    const root=deep(document,'c-kvell-home')[0].shadowRoot;
                    const plan = root.querySelector('nav[data-panel="plan"]');
                    const toggle=plan?.querySelector('button[aria-expanded]');
                    const visible=el=>!!el?.getClientRects().length && getComputedStyle(el).visibility==='visible';
                    const state=open=>{
                        if(!visible(toggle)||toggle.disabled||toggle.getAttribute('aria-expanded')!==String(open))throw Error('Share plan state');
                        if(!visible(plan.querySelector('[data-action="print"]')))throw Error('Print plan missing');
                        for(const key of ['email','text']){
                            if(visible(plan.querySelector('[data-action="'+key+'"]'))!==open)throw Error('Plan visibility '+key);
                        }
                    };
                    state(false);
                    toggle.click();
                    await new Promise(requestAnimationFrame);
                    state(true);
                    if(!plan.classList.contains('kv-screen-only'))throw Error('Plan must stay off ordinary print');
                    const actions=[...root.querySelectorAll('[data-count], [data-panel="rooms"], [data-panel="plan"] [data-action]')]
                        .map(el=>el.dataset.count||el.dataset.action||el.dataset.panel);
                    toggle.click();
                    await new Promise(requestAnimationFrame);
                    state(false);
                    return actions;
                `);
                assert.deepEqual(actions, ['print','email','text','rooms','coverage','timeOff','messages','requests'],
                    'Missing weekly actions at ' + width);
                for (const i of [0, 1]) {
                    const sizes = metrics.sizes.map((d) => d[i]);
                    assert(Math.max(...sizes) - Math.min(...sizes) <= 1, 'Unequal day boxes at ' + width);
                }
                if(desk) {
                    assert.deepEqual(await compareRooms(),rooms,'Front Desk post board must match Rooms');
                    continue;
                }
                if (width === 1280) await verifySeason(chrome, waitFor);
                await verifyQueues(chrome, waitFor);
                await verifyMorning(chrome, waitFor);
                for (const [key, host] of [
                    ['teachers', 'c-kvell-teachers'],
                    ['day', 'c-kvell-daily-view'],
                ]) {
                    await chrome.js('deep(document,\'[data-screen="' + key + '"]\')[0].click();');
                    await waitFor(host);
                }
                assert.deepEqual(await compareRooms(), rooms, 'Groups must match Rooms at ' + width);
                await verifyGroups(chrome, waitFor);
                await verifyIntake(chrome, waitFor, width);
                await verifyTools(chrome, waitFor);
                await verifyStaffWeeks(chrome, waitFor, url);
                await verifyDutyCover(chrome, waitFor, url);
                await verifyRecipient(chrome, waitFor, url);
                await verifySeasonalLeave(chrome, waitFor, url);
                console.log('Shared screens and equal day boxes passed at ' + width);
            }
        }
        await chrome.send('Page.navigate', { url: url + 'camp.html?manual' });
        await waitFor('#summer:not([hidden]) [data-overview]');
        await verifyManualMove(chrome, waitFor);
        await chrome.send('Page.navigate', { url: url + 'camp.html?fixture' });
        await waitFor('meta[name="assignment-profile"]');
        await waitFor('#summer:not([hidden]) c-kvell-home');
        await waitFor('c-kvell-home');
        for (const [key, component] of [
            ['rooms','rooms'], ['day','daily-view'], ['teachers','teachers'], ['calendar','school-year'],
            ['leave','leave'], ['tosend','to-send'], ['setup','setup'], ['home','home']
        ]) {
            await chrome.js(`deep(document,'[data-screen="${key}"]')[0].click()`);
            await waitFor('#summer c-kvell-app');
            await waitFor('c-kvell-'+component);
            assert(await chrome.js(`
                const find = sel => deep(document,sel).find(el=>el.getClientRects().length);
                return !!find('c-kvell-${component}') && !find('[data-action="room"],[data-action="go:import"],[data-section="import"],[data-overview]');
            `), 'Unexpected workshop screen or capabilities on '+key);
            if (key === 'teachers') {
                await chrome.js("deep(document,'[data-bar=add]')[0].click()");
                await waitFor('form[data-action^="staff:"]');
                assert(await chrome.js(`
                    const form=document.querySelector('form[data-action^="staff:"]');
                    if (!form.textContent.includes('Home studio')) return false;
                    form.querySelector('[name=name]').value='Taylor Sample';
                    form.querySelector('[name=group]').value='1';
                    form.requestSubmit();
                    return document.getElementById('notice').textContent.includes('Makers saved');
                `), 'Workshop must be able to add a local maker with a home studio');
            }
            if (key === 'day') assert(await chrome.js("return !document.querySelector('[data-day-summary]') && deep(document,'[data-coverage-place]').length===14 && !deep(document,'[data-open-place]').length"));
        }
        await chrome.js("document.getElementById('access').click()");
        await waitFor('[data-screen="people"]');
        await chrome.js(`deep(document,'[data-screen="people"]')[0].click()`);
        await waitFor('[data-action="review"]');
        assert(await chrome.js(`return !document.querySelector('#content [data-action^="match:"],#content [data-action^="stale:"],#content [data-action="recover"]')`),
            'A standalone profile cannot inherit Camp job links');
        console.log('Workshop inherited the assignment screens with independent targets and restricted capabilities');
        await chrome.send('Page.navigate', {url:url+'front-desk.html'});
        await waitFor('#summer:not([hidden]) c-kvell-app');
        await waitFor('#summer:not([hidden]) c-kvell-home');
        const deskClick=async selector=>{
            await waitFor(selector);
            await chrome.js('deep(document,'+JSON.stringify(selector)+')[0].click()');
        };
        assert.equal(await chrome.js("return deep(document,'.moment b')[0].textContent"), '1 needed in 1 post');
        await deskClick('.room[data-room-id="1"]');
        await waitFor('dialog[open][data-room-id="1"]');
        assert.deepEqual(await chrome.js(`
            const box = document.querySelector('dialog[open][data-room-id="1"]');
            const fields = box.querySelector('form').elements;
            const result = [box.dataset.start,box.dataset.end,fields.start.value,fields.end.value,box.contains(document.activeElement)];
            box.close();
            return result;
        `), ['16:00','16:15','16:00','16:15',true], 'This week opens the exact post interval');
        await waitFor('c-kvell-daily-view');
        await sleep(100);
        assert.equal(await chrome.js("return deep(document,'c-kvell-daily-view')[0].shadowRoot.activeElement?.dataset.roomId"),'1',
            'This week must focus the selected post in Coverage');
        const deskText=()=>chrome.js("return document.getElementById('content').innerText");
        assert.match(await deskText(),/4:00 PM–4:15 PM · 1 short of 3/);
        assert.equal(await chrome.js("return document.querySelector('[data-open-places]').dataset.openPlaces"),'1');
        await deskClick('[data-gap]');
        assert.deepEqual(await chrome.js(`
            const dialog=document.querySelector('dialog[open]');
            return [dialog.dataset.roomId,dialog.querySelector('[name=start]').value,dialog.querySelector('[name=end]').value];
        `),['1','16:00','16:15'],'Relief must open the exact Welcome desk interval');
        const anchor=()=>chrome.js(`
            const el=deep(document,'[data-coverage-place="1"]')[0], r=el.getBoundingClientRect();
            return [Math.round(r.x),Math.round(r.y)];
        `);
        const reliefAction=await chrome.js("return document.querySelector('dialog[open] form').dataset.action");
        assert.match(reliefAction,/^relieve:1:[0-4]:0$/);
        const origin=await anchor();
        await chrome.js(`
            const form=document.querySelector('dialog[open] form');
            form.elements.namedItem('person').selectedIndex=1;
            form.requestSubmit();
        `);
        await waitFor('[data-revert]');
        await sleep(200);
        assert.deepEqual(await anchor(),origin,'Filling a gap must leave the post in place');
        assert.equal(await chrome.js("return deep(document,'c-kvell-daily-view')[0].shadowRoot.activeElement?.dataset.roomId"),'1');
        await deskClick('[data-revert]');
        await waitFor('[data-gap]');
        await sleep(200);
        assert.deepEqual(await anchor(),origin,'Undo must keep the post in place');
        await waitFor('[data-action="'+reliefAction+'"]');
        await deskClick('[data-action="layout:0"]');
        await deskClick('[data-action="day:4"]');
        await waitFor('[data-column="2"]');
        assert.match(await deskText(),/Sat/);
        assert.doesNotMatch(await deskText(),/Mon |Counselor|Acorns/);
        await chrome.js(`
            const ivy=deep(document,'.card-name').find(b=>b.textContent==='Ivy Hart');
            ivy.scrollIntoView({block:'center'});
            ivy.click();
        `);
        await deskClick('[data-action="move-to"]');
        await waitFor('select[data-field="to"]');
        await chrome.js(`
            const field=deep(document,'select[data-field="to"]')[0];
            field.value=[...field.options].find(o=>o.textContent.includes('Welcome desk')).value;
            field.dispatchEvent(new Event('change'));
        `);
        await deskClick('[data-action="confirm-move"]');
        assert.equal(await chrome.js("return document.querySelector('[data-open-places]').dataset.openPlaces"),'0');
        await deskClick('[data-action="day:3"]');
        assert.equal(await chrome.js("return document.querySelector('[data-open-places]').dataset.openPlaces"),'1');
        await deskClick('[data-action="day:4"]');
        assert.equal(await chrome.js("return document.querySelector('[data-open-places]').dataset.openPlaces"),'0');
        // A Saturday booking changes the actual Tuesday–Saturday board.
        const deskRoom=await chrome.js(`
            const original=window.fetch;
            try {
                let monday;
                window.fetch=async (_,options)=>{
                    monday=JSON.parse(options.body).create;
                    return Response.json({monday,codes:['owner','camp','school','desk'],department:-1,
                        expires:Date.now()+60000,rows:[{id:1,person:0,day:40,start:1,end:4,department:2,place:1}],revision:1},{status:201});
                };
                document.querySelector('[data-action="room"]').click();
                document.getElementById('room-create').click();
                for(let i=0;i<50 && document.getElementById('refresh-room').disabled;i++)await new Promise(resolve=>setTimeout(resolve,20));
                const fields=document.getElementById('booking').elements;
                const result={weekday:new Date(monday).getUTCDay(),department:fields.department.value,
                    dates:[...fields.day.options].slice(0,6).map(o=>o.value),
                    code:document.getElementById('invite-2').value,
                    visible:document.getElementById('content').innerText.includes('Alex River')};
                document.getElementById('room-leave').click();
                document.getElementById('room-close').click();
                return result;
            } finally {window.fetch=original;}
        `);
        assert.deepEqual(deskRoom,{weekday:1,department:'2',dates:['1','2','3','4','40','6'],code:'desk',visible:true});
        assert.doesNotMatch(await deskText(),/Alex River/);
        const saveDesk=async (action,fields)=>{
            if(/^(shift|leg|remove|split):/.test(action))await openShifts(chrome,Number(action.split(':')[1]));
            return chrome.js(`
                const form=document.querySelector('form[data-action="'+${JSON.stringify(action)}+'"]');
                if(!form)throw Error('Missing desk editor');
                for(let p=form.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
                for(const [key,value] of Object.entries(${JSON.stringify(fields)}))form.elements.namedItem(key).value=value;
                form.requestSubmit();
                return document.getElementById('notice').textContent;
            `);
        };
        await deskClick('[data-action="day:3"]');
        const shifts=async()=>{
            await openShifts(chrome,0);
            return chrome.js(`
                const forms=[...document.querySelectorAll('form[data-action^="shift:0:"]')];
                return forms.map(f=>f.elements.start.value+'–'+f.elements.end.value).join(', ');
            `);
        };
        await saveDesk('split:0:1:3:0',{post:'2',at:'12:00'});
        assert.match(await shifts(),/08:30–12:00/);
        assert.match(await shifts(),/12:00–16:30/);
        assert.match(await saveDesk('shift:0:2:3:1',{start:'11:59'}),/overlap/);
        // Discard the rejected draft and read the saved schedule from a fresh render.
        await deskClick('[data-action="day:4"]');
        await deskClick('[data-action="day:3"]');
        assert.match(await shifts(),/12:00–16:30/);
        await deskClick('[data-screen="leave"]');
        await deskClick('[data-action="away:0"]');
        assert.doesNotMatch(await shifts(),/12:00–16:30/);
        await deskClick('[data-action="clear:0"]');
        assert.match(await shifts(),/12:00–16:30/);
        await saveDesk('remove:0:2:3:1',{});
        assert.doesNotMatch(await shifts(),/12:00–16:30/);
        await saveDesk('leg:0:1:3',{post:'2',start:'12:10',end:'14:00'});
        assert.match(await shifts(),/12:10–14:00/);
        await saveDesk('remove:0:2:3:1',{});
        await saveDesk('shift:0:1:3',{end:'16:30'});
        await deskClick('[data-screen="day"]');
        assert.match(await saveDesk('relieve:1:3:0',{}),/Choose available/);
        assert.match(await saveDesk('relieve:1:3:0',{person:'1',start:'15:00',end:'15:30'}),/covers part/);
        await saveDesk('relieve:1:3:0',{person:'1',start:'16:00',end:'16:10'});
        assert.match(await deskText(),/4:10 PM–4:15 PM · 1 short of 3/);
        assert.match(await deskText(),/No unassigned staff/);
        assert.equal(await chrome.js(`return !!document.querySelector('form[data-action^="relieve:"]')`),false);
        assert.match(await saveDesk('shift:6:1:3',{end:'15:55'}),/start before/);
        await saveDesk('shift:6:1:3',{end:'16:15'});
        assert.equal(await chrome.js("return document.querySelector('[data-open-places]').dataset.openPlaces"),'0');
        await deskClick('[data-screen="leave"]');
        await deskClick('[data-action="away:6"]');
        assert.match(await deskText(),/4:00 PM–4:15 PM · 1 short of 3/);
        await deskClick('[data-action="clear:6"]');
        assert.doesNotMatch(await deskText(),/short of/);
        assert.match(await saveDesk('need:2',{base:'0'}),/1 to 99/);
        await saveDesk('need:2',{base:'2',at:'13:30',peak:'4'});
        for(const index of [4,3]){
            await deskClick('.days .day-slot:nth-child('+(index+1)+') button');
            assert.match(await deskText(),/1:30 PM–4:30 PM · 1 short of 4/);
            assert.doesNotMatch(await deskText(),/short of 3/);
        }
        await deskClick('[data-screen="day"]');
        assert.equal(await chrome.js("return document.querySelector('[data-open-places]').dataset.openPlaces"),'1');
        console.log('Front Desk relief expiry, shift edits, absence recovery and post requirements passed');
        await deskClick('[data-screen="teachers"]');
        await deskClick('[data-bar=add]');
        await waitFor('form[data-action^="staff:"]');
        assert.deepEqual(await chrome.js("return [...document.querySelectorAll('[name=role] option')].map(o=>o.textContent)"),
            ['Associate','Supervisor','On call']);
        assert.match(await deskText(),/Home post/);
        console.log('Front Desk used shared Coverage, Saturday placements and Staff with a timed gap');
    } finally {
        if (chrome) await chrome.close();
        server.close();
    }
}

// Test the rendered workflow, including rejection, correction and the resulting roster.
async function verifyIntake(chrome, waitFor, width) {
    const staff = async () => {
        await chrome.js(`deep(document,'[data-screen="teachers"]')[0].click()`);
        await waitFor('button[data-action="go:import"]');
    };
    const open = async () => {
        await staff();
        await chrome.js(`document.querySelector('[data-action="go:import"]').click()`);
        await waitFor('textarea[name="rows"]');
    };
    const fill = (text) => chrome.js(`
        const input=document.querySelector('textarea[name="rows"]');
        input.value=${JSON.stringify(text)};
        input.dispatchEvent(new Event('input',{bubbles:true}));
    `);
    const submit = () => chrome.js(`document.querySelector('form[data-action="paste"] button').click()`);
    await open();
    await fill('\tCounselor\tAcorns');
    await submit();
    assert(await chrome.js(`return !document.querySelector('.intake') && document.querySelector('#notice').textContent.includes('row 1')`), 'Missing name shifted columns');
    await fill('Name\tRole\tDay\nPat Test\tCounselor\tMonday');
    await submit();
    assert(await chrome.js(`return !document.querySelector('.intake') && document.querySelector('#notice').textContent.includes('columns')`),'Day must never become a home group');
    await fill('Pat Test\tCounselor');
    await submit();
    await waitFor('.intake');
    const corrected = 'Group\tName\tJob / role\nAcornz\tCasey Test\tunit head\n\tRobin Example\tCounselor';
    await fill(corrected);
    assert(await chrome.js(`return !document.querySelector('form[data-action="commit"]')`), 'Stale rows can be committed');
    await open();
    assert.equal(await chrome.js(`return document.querySelector('textarea[name="rows"]').value`), corrected);
    await submit();
    const commit = () => chrome.js(`document.querySelector('form[data-action="commit"] button').click()`);
    await commit();
    assert(await chrome.js(`return document.querySelector('#notice').textContent.includes('Nothing added')`));
    await chrome.js(`
        const groups=document.querySelector('select[name="group0"]');
        groups.value=Array.from(groups.options).find(o=>o.textContent==='Acorns').value;
        groups.dispatchEvent(new Event('change',{bubbles:true}));
    `);
    await commit();
    await waitFor('c-kvell-teachers');
    await waitFor('.teacher > span:first-child');
    const names = await chrome.js(`return deep(document,'.teacher > span:first-child').map(el=>el.textContent)`);
    for (const name of ['Casey Test', 'Robin Example']) assert.equal(names.filter(n=>n===name).length,1);
    assert(!names.includes('Pat Test'));
    await openDirectoryPerson(chrome, waitFor, 'button[data-id="62"][aria-pressed]');
    await waitFor("[data-fact]");
    await chrome.js("deep(document,'[data-fact]')[0].click()");
    await waitFor('[data-action^="placeOpen:61:1:"]');
    await chrome.js(`document.querySelector('[data-action^="placeOpen:61:1:"]').click()`);
    assert(await chrome.js(`
        return document.getElementById('notice').textContent.includes('5 days') &&
            !document.querySelector('[data-action^="placeOpen:61:1:"]') &&
            !!document.querySelector('[data-action^="placeOpen:61:2:"]');
    `),'One explicit home placement affects only its chosen week');
    assert(await chrome.js(`
        const Native=Date, tuesday=new Native();
        const dow=(tuesday.getDay()+6)%7;
        tuesday.setDate(tuesday.getDate()+(dow<5?-dow:7-dow)+15);
        try {
            window.Date=class extends Native {constructor(...args){super(...(args.length?args:[tuesday.getTime()]));}};
            const choice=()=>document.querySelector('[data-action^="placeOpen:61:2:"]');
            choice().click();
            return document.getElementById('notice').textContent.includes('Review') &&
                choice()?.textContent==='Assign 4 days';
        } finally { window.Date=Native; }
    `),'An open tab must reject elapsed dates and refresh the displayed weekdays');
    assert(await chrome.js(`
        const el=document.querySelector('#camp-status');
        return el.matches("#summer > footer:last-child") && !el.closest("#workspace") && el.clientWidth>0 && el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight;
    `), 'Clipped preview notice at ' + width);
    assert(await chrome.js(`return !deep(document,'[data-screen="people"]').length && !document.querySelector('[data-action^="match:"]')`));
    await chrome.js("document.getElementById('access').click()");
    await waitFor('[data-screen="people"]');
    await chrome.js(`deep(document,'[data-screen="people"]')[0].click()`);
    await waitFor('[data-action="match:0"]');
    assert(await chrome.js(`
        const rows=[...document.querySelectorAll('#content .row')];
        return !rows.some(row=>/Casey Test|Robin Example/.test(row.textContent)&&row.querySelector('[data-action^="match:"]'));
    `),'A pasted job cannot be a verified fixture candidate');
    await chrome.js(`
        const click=action=>document.querySelector('[data-action="'+action+'"]').click();
        click('match:0');
        click('decline');
        click('match:0');
        click('recover');
        click('restore:56');
        click('reopen');
    `);
    await waitFor('[data-action="refresh:56"]');
    assert(!await chrome.js("return !!document.querySelector('[data-action^=\"link:\"]')"),'Pending matches must not survive recovery');
    await chrome.js(`
        document.querySelector('[data-action="refresh:56"]').click();
        document.getElementById('access').click();
        deep(document,'[data-screen="teachers"]')[0].click();
    `);
    await waitFor('c-kvell-teachers');
}

// Follow a real decision through the shared dialogs, then check its effects on the other surfaces.
async function verifyQueues(chrome, waitFor) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    const counts = () => chrome.js(`
        const root=deep(document,'c-kvell-home')[0].shadowRoot;
        return [...root.querySelectorAll('[data-count] .kv-figure')].map(el=>el.textContent);
    `);
    const badges = () => chrome.js(`
        const nav=deep(document,'c-kvell-nav')[0].shadowRoot;
        return ['leave','tosend'].map(key=>nav.querySelector('[data-screen="'+key+'"] .badge')?.textContent||'');
    `);
    assert.deepEqual(await counts(),['0','1','1','1']);
    assert.deepEqual(await badges(),['1','1']);
    await click('[data-count="requests"]');
    await click('c-kvell-leave');
    await click('button[data-id="request1"]');
    await click('[data-action="accept"]:enabled');
    await waitFor('[data-count="timeOff"]');
    assert.deepEqual(await counts(),['1','2','1','0']);
    await click('[data-count="timeOff"]');
    await waitFor('.out-name');
    assert(await chrome.js("return deep(document,'.out-name').some(el=>el.textContent==='Kai Bell')"));
    await click('[data-action="close"]');
    await click('[data-count="messages"]');
    await click('[data-key="send-all"]:enabled');
    await click('[data-action="send-all-yes"]');
    await waitFor('[data-count="coverage"]');
    assert.deepEqual(await counts(),['1','2','0','0']);
    assert.deepEqual(await badges(),['','']);
    await click('[data-count="coverage"]');
    await waitFor('c-kvell-daily-view');
    await click('[data-action="layout:0"]');
    await waitFor('c-kvell-usual-rooms');
    await waitFor('[data-column="2"]');
    assert(await chrome.js(`
        const maples = deep(document,'[data-column="2"]')[0];
        return document.querySelector('[data-action="day:3"][aria-current="true"]')?.textContent.startsWith('Thu ')
            && maples.querySelector('.room-name').textContent==='Maples' && maples.querySelectorAll('.card-name').length===1;
    `), 'Weekly Coverage must land on Thursday with Maples below two');
}

async function verifyGroups(chrome, waitFor) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    await chrome.js(`
        const pick=deep(document,'select[data-pick="ageGroup"]')[0];
        pick.value='2';
        pick.dispatchEvent(new Event('change'));
    `);
    await click('[data-bar="add-room"]');
    await waitFor('form[data-action="group:14"]');
    assert.equal(await chrome.js("return document.querySelector('select[name=unit]').value"), '1');
    const save = name => chrome.js(`
        const form=document.querySelector('form[data-action="group:14"]');
        form.querySelector('input').value=${JSON.stringify(name)};
        form.requestSubmit();
    `);
    await save('Oaks');
    assert(await chrome.js("return document.querySelector('#notice').textContent.includes('unique')"));
    await save('Birch');
    await click('[data-column="15"] .column-head');
    await waitFor('form[data-action="group:14"]');
    assert.equal(await chrome.js("return document.querySelector('input[name=name]').value"), 'Birch');
    await save('Birches');
    await waitFor('[data-column="15"]');
    assert(await chrome.js(`
        const group=deep(document,'[data-column="15"]')[0];
        return group.querySelector('.room-name').textContent==='Birches' &&
            !deep(document,'[data-column="1"]').length;
    `), 'Edited group should remain under the selected unit');
}

// Check every rendered group-day, independently of the assignment engine's counters.
const otherRoles = '[data-tray="other"]';
async function openOtherRoles(chrome, waitFor) {
    await waitFor(otherRoles);
    await chrome.js(`
        const tray=deep(document,'${otherRoles}')[0];
        if(tray.getAttribute('aria-expanded')==='false')tray.click();
    `);
    await waitFor('[data-tray="other"][aria-expanded="true"]');
}

async function verifySeason(chrome, waitFor) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    await click('[data-screen="day"]');
    await click('[data-action="layout:0"]');
    const first = new Date();
    while (first.getDay()===0 || first.getDay()===6) first.setDate(first.getDate()+1);
    first.setDate(first.getDate()-first.getDay()+1);
    const counselors = new Set();
    let prior;
    for (let week = 0; week < 8; week++) {
        if (week) await click('[data-nav="next"]');
        for (let day = 0; day < 5; day++) {
            await click('[data-action="day:' + day + '"]');
            await waitFor('[data-column="14"]');
            await openOtherRoles(chrome, waitFor);
            const roster = await chrome.js(`
                const root=deep(document,'c-kvell-usual-rooms')[0].shadowRoot;
                const columns=[...root.querySelectorAll('[data-column]:not([data-column=""])')];
                return {
                    groups:columns.map(el=>[...el.querySelectorAll('.card-name')].map(c=>c.textContent)),
                    duties:[...root.querySelectorAll('[data-column=""] .card-line')].map(c=>c.textContent),
                    date:document.querySelector('[data-action^="day:"][aria-current="true"]').textContent
                };
            `);
            assert.equal(roster.date, ['Mon','Tue','Wed','Thu','Fri'][day]+' '+new Date(first.getFullYear(),first.getMonth(),first.getDate()+7*week+day).getDate());
            assert.equal(roster.groups.length,14);
            assert(roster.groups.every(g=>g.length===2 || g.length===3));
            assert.equal(roster.groups.filter(g=>g.length===3).length, week===0 && day===1 ? 6 : 7);
            const names = roster.groups.flat();
            assert.equal(new Set(names).size, names.length);
            names.forEach(n=>counselors.add(n));
            if (!day) {
                const lineup=names.sort().join('|');
                assert.notEqual(lineup,prior);
                prior=lineup;
            }
            for (const [role,expected] of [['Specialist',14],['Unit head',5]]) {
                const roles=roster.duties.filter(d=>d.startsWith(role+' · '));
                assert.equal(roles.length,expected);
                assert.equal(new Set(roles).size,expected);
            }
        }
    }
    assert.equal(counselors.size,42);
    // Capture the creation payload while the director is looking at week eight.
    const requested = await chrome.js(`
        const original = window.fetch;
        try {
            let monday;
            window.fetch = async (_, options) => {
                monday = JSON.parse(options.body).create;
                return Response.json({monday,codes:['owner','camp','school'],department:-1,
                    expires:Date.now()+60000,rows:[],revision:0},{status:201});
            };
            document.querySelector('#summer [data-overview]').click();
            document.getElementById('open-room').click();
            document.getElementById('room-create').click();
            for(let i=0;i<50 && document.getElementById('refresh-room').disabled;i++)
                await new Promise(resolve=>setTimeout(resolve,20));
            const board=()=>deep(document,'c-kvell-usual-rooms')[0].shadowRoot;
            const floats=()=>[...board().querySelectorAll('.card-name')].filter(el=>el.textContent==='Alex River (shared)').length;
            const joined=floats();
            const length = document.querySelector('#booking [name=day]').options.length;
            document.getElementById('room-leave').click();
            document.getElementById('room-close').click();
            await new Promise(resolve=>setTimeout(resolve,30));
            return {monday,length,joined,left:floats()};
        } finally { window.fetch=original; }
    `);
    assert.equal(requested.monday, new Date(Date.UTC(first.getFullYear(),first.getMonth(),first.getDate())).toISOString().slice(0,10));
    assert.equal(requested.length,40);
    assert.equal(requested.joined,1,'The real Camp board must show a joined float');
    assert.equal(requested.left,0,'Leaving removes shared staff');
    await click('[data-nav="today"]');
    await click('[data-screen="home"]');
    await waitFor('[data-count="requests"]');
}

async function verifyMorning(chrome, waitFor) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    await click('[data-screen="leave"]');
    await click('.days .day-slot:nth-child(1) button');
    await click('[data-action="away:3"]');
    await click('[data-action="relief:2:2"]');
    await click('#summer [data-overview]');
    await waitFor('dialog[open]');
    assert.match(await chrome.js("return document.getElementById('summary').textContent"), /Mon [0-9]+ · 0 below two · 1 off/);
    await click('#close');
    await click('[data-department="eclc"]');
    await click('[data-destination="eclc"][data-page="rooms"]');
    await waitFor('#school');
    await click('[data-screen="home"]');
    await waitFor('#school');
    await waitFor('.day-fact');
    const facts = await chrome.js(`return deep(document,'.day-fact').map(line=>[...line.children].map(f=>f.textContent).join(' · '))`);
    assert.equal(facts.length,5);
    await click('#school [data-overview]');
    await waitFor('dialog[open]');
    const summary = await chrome.js("return [...document.querySelectorAll('#summary .kv-row')].slice(5).map(row=>row.textContent.split(' · ').slice(1).join(' · '))");
    assert.deepEqual(summary,facts,'Director must see the same actionable gaps as ECLC');
    await click('#close');
    await waitFor('[data-department="camp"][aria-expanded="true"]');
    await click('[data-destination="camp"][data-page="rooms"]');
    await click('[data-screen="day"]');
    await click('[data-action="layout:0"]');
    await waitFor('[data-column="2"]');
    const team = n => chrome.js('return [...deep(document,`[data-column="'+n+'"]`)[0].querySelectorAll(".card-name")].map(el=>el.textContent.trim()).sort()');
    assert.deepEqual(await team(1),['Drew Fox','Robin West']);
    assert.deepEqual(await team(2),['Mika Green','Zoe Cole']);
    await click('[data-action="clear:3"]');
    await waitFor('[data-column="2"]');
    assert.deepEqual(await team(2),['Kai Bell','Mika Green','Zoe Cole']);
}

async function verifyTools(chrome, waitFor) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    await click('[data-screen="teachers"]');
    await click('[data-bar="add"]');
    await waitFor('form[data-action^="staff:"]');
    await click('[data-screen="leave"]');
    await waitFor('[data-bar="record"]');
    await waitFor('[data-bar="add"]');
    await click('[data-screen="tosend"]');
    await click('[data-bar="write"]');
    await waitFor('c-kvell-write-message');
    await click('[data-screen="calendar"]');
    await waitFor('c-kvell-school-year');
    const seasonDays = await chrome.js(`
        const year = deep(document,'c-kvell-school-year')[0];
        const step = dir => deep(document,'[data-nav="'+dir+'"]')[0];
        const open = new Set();
        for (let n=0;n<12 && !step('previous').disabled;n++) { step('previous').click(); await new Promise(r=>setTimeout(r,16)); }
        for (let n=0;n<12;n++) {
            for (const b of year.shadowRoot.querySelectorAll('button[data-date]')) open.add(b.dataset.date);
            if (step('next').disabled) break;
            step('next').click();
            await new Promise(r=>setTimeout(r,16));
        }
        for (let n=0;n<12 && !step('previous').disabled;n++) { step('previous').click(); await new Promise(r=>setTimeout(r,16)); }
        return open.size;
    `);
    assert.equal(seasonDays,40);
    await click('button[data-date]');
    await waitFor('c-kvell-daily-view');
    await waitFor('[data-room-id="2"]');
    assert(await chrome.js("return !document.querySelector('[data-day-summary]') && deep(document,'[data-coverage-place]').length===15"));
    const printed = await chrome.js(`
        const before=window.print;
        let text='';
        try {
            window.print=()=>{text=deep(document,'c-kvell-app')[0].shadowRoot.querySelector('.print-plan')?.textContent || '';};
            const tool=deep(document,'[data-tool="print"]')[0];
            if(!tool || tool.disabled || tool.getAttribute('aria-disabled')==='true')throw Error('Print day unavailable');
            tool.click();
            await new Promise(resolve=>setTimeout(resolve,60));
            window.dispatchEvent(new Event('afterprint'));
            return text;
        } finally {window.print=before;}
    `);
    assert.match(printed,/Day summary · /);
    assert.match(printed,/Absent: /);
    assert.match(printed,/short of 2/);
    assert.match(printed,/Maples/);
    assert.match(printed,/Mika Green/);
    await click('button[data-room-id="2"]');
    await waitFor('c-kvell-usual-rooms');
    await click('[data-action="room"]');
    await waitFor('#staffing[open]');
    await click('#room-close');
    await click('[data-tool="history"]');
    await waitFor('c-kvell-history');
    await click('[data-screen="setup"]');
    await waitFor('c-kvell-setup');
    const rename = value => chrome.js(`
        const name = deep(document,'c-kvell-setup')[0].shadowRoot.querySelector('input[data-field="name"]');
        name.value = ${JSON.stringify(value)};
        for (const type of ['input','change']) name.dispatchEvent(new Event(type,{bubbles:true}));
        return document.getElementById('notice').textContent;
    `);
    assert.match(await rename(''), /not saved/);
    await click('[aria-label="Previous section"]');
    await waitFor('c-kvell-history');
    await click('[aria-label="Next section"]');
    await waitFor('input[data-field="name"]');
    assert.equal(await chrome.js(`return deep(document,'c-kvell-setup')[0].shadowRoot.querySelector('input[data-field="name"]').value`), '');
    assert(await chrome.js(`return deep(document,'[data-section="setup"]')[0].textContent.includes('Not saved yet')`));
    assert.match(await rename('Summer Example'), /settings saved/);
    assert(await chrome.js(`
        const select=deep(document,'c-kvell-setup')[0].shadowRoot.querySelector('select');
        const options=[...select.options];
        if(options.map(o=>o.text).join('|')!=='No breaks|15 minutes|30 minutes|45 minutes|60 minutes')return false;
        select.value='2';
        select.dispatchEvent(new Event('change',{bubbles:true}));
        return select.selectedOptions[0].text==='30 minutes';
    `),'Setup duration must agree with the staff plan');
    await click('[data-screen="tosend"]');
    await waitFor('[data-action="copy"]');
    assert(await chrome.js("return document.getElementById('content').innerText.includes('30-minute break · time not assigned')"));
    await click('[data-screen="setup"]');
    await waitFor('c-kvell-setup');
    await click('[data-section="history"]');
    await waitFor('c-kvell-history');
    assert(await chrome.js("return deep(document,'c-kvell-history')[0].shadowRoot.textContent.includes('Summer Example')"));
    assert(await chrome.js("return deep(document,'c-kvell-history')[0].shadowRoot.textContent.includes('Mika Green')"));
}

// Compare actual rendered type and card edges across the two independently mounted screens.
async function personAppearance(chrome, selector) {
    return chrome.js(`
        const name=deep(document,'${selector}')[0];
        const type=getComputedStyle(name), card=getComputedStyle(name.parentElement);
        return {
            type:[type.fontFamily,type.fontSize,type.fontWeight,type.lineHeight,type.minHeight,type.padding],
            card:[card.borderTop,card.borderRadius,card.backgroundColor,card.padding]
        };
    `);
}

// Visit through the menu. Compare visible controls as well as their owning screens.
async function boardHeader(chrome) {
    return chrome.js(`
        await document.fonts.ready;
        // The page enters inside a shadow root. Compare settled coordinates, including on slower runners.
        for (const page of deep(document,'.kv-enter')) {
            await Promise.all(page.getAnimations().map(a=>a.finished.catch(()=>{})));
        }
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        const visible = s => deep(document,s).filter(e => e.getClientRects().length);
        const box = e => e.getBoundingClientRect();
        const center = (a,b,axis,size) => Math.abs(a[axis]+a[size]/2-b[axis]-b[size]/2);
        const pickers=visible('.kv-picker');
        if(!pickers.length) throw Error('Missing board selector');
        for(const picker of pickers){
            if(picker.querySelector('.kv-step')){
                for(const step of picker.querySelectorAll('.kv-step')){
                    const a=box(step), b=box(step.querySelector('.kv-icon'));
                    if(center(a,b,'x','width')>1 || center(a,b,'y','height')>1)throw Error('Day filter arrow off center');
                }
                continue;
            }
            const icon=picker.querySelector('.kv-icon');
            const field=picker.querySelector('select') || picker;
            const a=box(field), b=box(icon);
            if(!b.width || Math.abs(a.right-b.right-12)>1 || center(a,b,'y','height')>1 ||
                getComputedStyle(icon).pointerEvents!=='none' || (field.tagName==='SELECT' && getComputedStyle(field).appearance!=='none'))
                throw Error('Board chevron must be centered with a 12px inset');
        }
        const arrows=visible('.kv-board-date .step');
        if(arrows.length===2 && Math.abs(box(arrows[0]).top-box(arrows[1]).top)>1)throw Error('Date arrows wrapped');
        for(const count of visible('.kv-tray .kv-small-muted')){
            const range=document.createRange();
            range.selectNodeContents(count);
            if(range.getClientRects().length!==1 || box(count).right>box(count.closest('.kv-tray')).right)
                throw Error('Tray count must fit on one line');
        }
        const menu=visible('.toolbar[data-board] .menu-button')[0];
        if(!menu)return null;
        const a=box(menu), b=box(menu.querySelector('.menu-icon'));
        if(!b.width || center(a,b,'x','width')>1 || center(a,b,'y','height')>1) throw Error('Menu glyph off center');
        const bar=box(menu.closest('header'));
        const actions=visible('.kv-board-actions')[0];
        if(actions && actions.children.length===2 && actions.querySelectorAll('button').length===2){
            const [left,right]=Array.from(actions.querySelectorAll('button'),box);
            if(Math.abs(left.width-right.width)>2 || Math.abs(left.top-right.top)>1 || left.top<a.bottom-1)
                throw Error('Board actions must share a row below the title');
        }
        const last=box(pickers.at(-1));
        const unit=visible('details.kv-unit')[0];
        return [bar.height,last.top-bar.top,last.height,last.left,last.width,unit?box(unit).top-bar.top:0].map(Math.round);
    `);
}

async function screenContract(chrome, waitFor, recordHeader) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    const results = [];
    for (const [route, component, control] of [
        ['[data-screen="day"]','c-kvell-daily-view','.kv-view-picker summary'],
        ['[data-view="week"]','c-kvell-calendar','[data-card="week"]'],
        ['[data-view="month"]','c-kvell-calendar','[data-card="month"]'],
        ['[data-screen="calendar"]','c-kvell-school-year','.year-title'],
        ['[data-screen="setup"]','c-kvell-setup','[data-field="name"]'],
        ['[data-tool="history"]','c-kvell-setup','c-kvell-history']
    ]) {
        if (route.startsWith('[data-view=')) await click('.kv-view-picker summary');
        await click(route);
        await waitFor(component);
        await waitFor(control);
        const observed = await chrome.js(`
            const visible = el => el.getClientRects().length > 0;
            const root = deep(document,'${component}')[0];
            const item = deep(document,'${control}').find(visible);
            if (!item || !visible(root)) throw Error('Hidden screen or control on ${route}');
            const style = getComputedStyle(item);
            const tabs = deep(document,'[data-view]').map(e=>[e.dataset.view,e.ariaSelected]);
            const actions = deep(document,'[data-bar],[data-pick]').filter(visible).map(e=>e.dataset.bar||e.dataset.pick);
            return {tabs,actions,overflow:document.documentElement.scrollWidth>innerWidth,
                style:[style.fontFamily,style.fontSize,style.fontWeight,style.padding,style.borderRadius,style.lineHeight]};
        `);
        assert.equal(observed.overflow,false,route);
        if (component === 'c-kvell-daily-view') {
            await waitFor('c-kvell-room-card c-kvell-person-card .person');
            recordHeader(await boardHeader(chrome));
            if (await chrome.js('return innerWidth < 600')) {
                await click('[data-nav="next"]');
                await waitFor('.kv-board-date .today');
                assert(await chrome.js(`
                    const nav=deep(document,'.kv-board-date').find(el=>el.offsetWidth);
                    const rect=s=>nav.querySelector(s).getBoundingClientRect();
                    const date=rect('.date-button'), next=rect('[data-nav="next"]');
                    return rect('[data-nav="previous"]').right<=date.left+1 && date.right<=next.left+1 &&
                        next.bottom<=rect('.today').top+1;
                `),'Away date, arrows and Today must not overlap');
                await click('[data-nav="previous"]');
                await waitFor('.kv-person .person');
            }
            await click('.kv-view-picker summary');
            await click('[data-view-toggle]');
            await waitFor('.scroller');
            assert(await chrome.js(`
                const picker=deep(document,'.kv-view-picker summary')[0];
                return picker.getRootNode().activeElement===picker && picker.textContent.trim()==='Timeline';
            `),'Timeline must return keyboard focus to the view picker');
            await click('.kv-view-picker summary');
            assert(await chrome.js(`
                const day=deep(document,'[data-view="rooms"]')[0];
                const b=day.getBoundingClientRect();
                return day.getRootNode().elementFromPoint(b.left+b.width/2,b.top+b.height/2)===day;
            `),'Timeline must not cover the Day option');
            await click('[data-view="rooms"]');
            await waitFor('.kv-person .person');
            observed.person = await personAppearance(chrome, '.kv-person .person');
            if (await chrome.js("return !!deep(document,'[data-gap]').length")) {
                const gap = await personAppearance(chrome, '[data-gap]');
                assert.deepEqual(gap.type, observed.person.type, 'Cover and names must use identical typography');
            }
        }
        results.push(observed);
    }
    await click('[data-screen="home"]');
    await waitFor('c-kvell-home');
    return results;
}

// Simulate a director whose last room snapshot still shows a full-day booking.
// A local move must show the independent floor even if the booking has been released elsewhere.
async function verifyManualMove(chrome, waitFor) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    await click('[data-screen="day"]');
    await click('[data-action="layout:0"]');
    await click('[data-action="day:0"]');
    await click('#summer [data-overview]');
    await click('#open-room');
    await chrome.js(`
        window.fetch=async (_,options)=>Response.json(window.sampleRoom={
            monday:JSON.parse(options.body).create,codes:['owner','camp','school'],department:-1,
            expires:Date.now()+60000,revision:1,
            rows:[{id:1,person:0,department:0,place:1,day:0,start:0,end:9},
                {id:3,person:2,department:0,place:0,day:0,start:1,end:4},
                {id:2,person:1,department:0,place:2,day:39,start:0,end:1}]
        },{status:201});
        document.getElementById('room-create').click();
    `);
    await waitFor('#reservations button');
    assert(await chrome.js(`
        const controls=['room-leave','room-create','room-join','join-code','refresh-room'].map(id=>document.getElementById(id));
        const original=window.fetch;
        let release;
        try{
            window.fetch=()=>new Promise(done=>{release=done});
            document.getElementById('refresh-room').click();
            const waiting=controls.every(el=>el.disabled) && !document.getElementById('room-close').disabled;
            release(Response.json(window.sampleRoom));
            for(let k=0;k<30 && controls.some(el=>el.disabled);k++)await new Promise(done=>setTimeout(done,10));
            return waiting && controls.every(el=>!el.disabled);
        }finally{window.fetch=original;}
    `),'Room controls must reflect a pending refresh and recover together');
    await click('#room-close');
    await waitFor('[data-column="2"]');
    assert(await chrome.js(`
        const col=deep(document,'[data-column="2"]')[0];
        if(!col.textContent.includes('Alex River (shared)'))return false;
        const zoe=[...col.querySelectorAll('.card-name')].find(b=>b.textContent==='Zoe Cole');
        zoe.scrollIntoView({block:'center'});
        zoe.click();
        await new Promise(done=>requestAnimationFrame(done));
        deep(document,'[data-action="move-to"]')[0].click();
        return true;
    `));
    await waitFor('select[data-field="to"]');
    await chrome.js(`
        const field=deep(document,'select[data-field="to"]')[0];
        field.value=[...field.options].find(o=>o.textContent.includes('Acorns')).value;
        field.dispatchEvent(new Event('change'));
    `);
    await click('[data-action="confirm-move"]');
    await waitFor('[data-action^="proceed:"]');
    assert.match(await chrome.js("return document.querySelector('#content').textContent"), /Maples would have 1 left/);
    await chrome.js(`deep(document,'[data-action="day:0"]').find(b=>b.textContent==='Keep placement').click()`);
    await waitFor('[data-column="2"]');
    assert(await chrome.js(`return deep(document,'[data-column="2"]')[0].textContent.includes('Zoe Cole')`));
    await click('[data-screen="day"]');
    await waitFor('.kv-coverage-roster .person');
    assert(await chrome.js(`
        const names=deep(document,'.kv-coverage-roster .person').map(n=>n.parentElement.textContent.trim());
        return names.includes('Alex River') && names.includes('Jess Lake');
    `),'Full and partial shared bookings must display only the actual names');
    await click('[data-screen="tosend"]');
    await waitFor('#content [data-action="copy"]');
    assert(await chrome.js("return document.getElementById('content').innerText.includes('Jess Lake (shared) 9:00 AM–12:00 PM')"),'Partial shift missing from daily summary');
    await click('[data-overview]');
    await waitFor('#overview[open]');
    assert(await chrome.js("return document.getElementById('summary').textContent.includes('Jess Lake · 9:00 AM–12:00 PM · Camp · Acorns')"),'Owner needs exact shared intervals');
    await click('#close');
    const result=await chrome.js(`
        const descriptor=Object.getOwnPropertyDescriptor(navigator,'clipboard');
        let copied='',checks=0,unexpected=false;
        try{
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{copied=value}}});
            window.fetch=async (url,options)=>{
                checks++;
                if(url!=='/api/staffing'||options.body!==JSON.stringify({room:'owner'}))unexpected=true;
                return Response.json({...window.sampleRoom,revision:2,rows:[]});
            };
            const copy=document.querySelector('#content [data-action="copy"]');
            copy.click();
            await new Promise(resolve=>setTimeout(resolve,50));
            const notice=document.querySelector('#notice').textContent;
            let resolve;
            const delayed=new Promise(done=>{resolve=done});
            window.fetch=()=>{checks++;return delayed};
            copy.click();
            copy.click();
            deep(document,'.days .day-slot:nth-child(2) button')[0].click();
            resolve(Response.json(window.sampleRoom));
            await new Promise(done=>setTimeout(done,50));
            return {copied,checks,unexpected,notice};
        }finally{
            if(descriptor)Object.defineProperty(navigator,'clipboard',descriptor);
            else delete navigator.clipboard;
        }
    `);
    assert.equal(result.copied,'','Do not copy a booking released by another director');
    assert.equal(result.checks,2,'One verification per pending action');
    assert(!result.unexpected);
    assert.match(result.notice,/Refresh shared staffing/i);
    await click('[data-screen="home"]');
    await click('nav[data-panel="plan"] button[aria-expanded="false"]');
    await waitFor('a[data-action="email"]');
    const linkChecks=await chrome.js(`
        const home=deep(document,'c-kvell-home')[0].shadowRoot;
        const reached=[];
        let reads=0;
        for(const stale of [true,false]){
            window.fetch=async ()=>{
                reads++;
                return Response.json(stale?{...window.sampleRoom,revision:2,rows:[]}:window.sampleRoom);
            };
            for(const action of ['email','text']){
                const link=home.querySelector('a[data-action="'+action+'"]');
                const prevent=e=>{e.preventDefault();e.stopImmediatePropagation();reached.push([action,stale]);};
                link.addEventListener('click',prevent,true);
                link.click();
                await new Promise(resolve=>setTimeout(resolve,50));
                link.removeEventListener('click',prevent,true);
            }
        }
        return {reached,reads};
    `);
    assert.deepEqual(linkChecks,{reached:[['email',false],['text',false]],reads:4});
    await click('[data-screen="day"]');
    await waitFor('[data-tool="print"]');
    assert(await chrome.js(`
        window.dispatchEvent(new Event('beforeprint'));
        await new Promise(resolve=>setTimeout(resolve,40));
        const native=deep(document,'c-kvell-app')[0].shadowRoot.querySelector('.print-plan')?.textContent;
        window.dispatchEvent(new Event('afterprint'));
        return native?.includes('Print day') && !native.includes('Alex River');
    `),'A synchronous browser print must not expose unverified shared assignments');
    const attempts=await chrome.js(`
        const append=document.body.append, print=window.print;
        const outputs=[];
        try {
            window.print=()=>outputs.push('parent');
            document.body.append=function(frame){
                append.call(this,frame);
                if(frame.tagName==='IFRAME')frame.contentWindow.print=()=>outputs.push(frame.contentDocument.body.innerText);
            };
            for(const stale of [true,false]){
                window.fetch=async ()=>Response.json(stale?{...window.sampleRoom,revision:2,rows:[]}:window.sampleRoom);
                deep(document,'[data-tool="print"]')[0].click();
                await new Promise(resolve=>setTimeout(resolve,60));
            }
            return outputs;
        } finally {document.body.append=append; window.print=print;}
    `);
    assert.equal(attempts.length,1);
    assert.match(attempts[0],/Day summary · Tue/);
    await click('#access');
    await click('[data-screen="people"]');
    await click('[data-action="match:0"]');
    await click('[data-action="link:0"]');
    await click('[data-screen="leave"]');
    await click('.days .day-slot:nth-child(1) button');
    await click('[data-screen="tosend"]');
    await waitFor('[data-action="go:day"]');
    assert(await chrome.js(`
        return !deep(document,'c-kvell-to-send,[data-bar="send-all"],[data-action="copy"]').length &&
            deep(document,'.days button').length===5;
    `), 'Blocked sharing keeps the day chooser but no queue or copy action');
    await click('.days .day-slot:nth-child(2) button');
    await waitFor('.days .day-slot:nth-child(2) button[aria-current="true"]');
    assert(await chrome.js("return !deep(document,'c-kvell-to-send').length"),'Stale availability remains blocked across days');
    await click('[data-screen="people"]');
    await click('[data-action="refresh:0"]');
    await click('[data-screen="tosend"]');
    await waitFor('c-kvell-to-send');
    await click('[data-screen="people"]');
    await click('[data-action="stale:0"]');
    await click('[data-screen="tosend"]');
    await click('.days .day-slot:nth-child(1) button');
    await waitFor('[data-action="go:day"]');
    await click('[data-screen="day"]');
    await waitFor('[data-tool="print"][aria-disabled="true"]');
    assert(await chrome.js(`
        window.fetch=async ()=>Response.json({...window.sampleRoom,revision:2,rows:[]});
        const app=document.querySelector('#camp-app');
        const shared=app.innerText.includes('Alex River') || deep(document,'c-kvell-daily-view').length>0;
        window.dispatchEvent(new Event('beforeprint'));
        await new Promise(resolve=>setTimeout(resolve,40));
        const protectedPage=app.hidden && document.body.innerText.includes('Refresh staff availability');
        window.dispatchEvent(new Event('afterprint'));
        return shared && protectedPage && !app.hidden;
    `),'Native print must hide blocked Coverage and restore it afterwards');
    await click('[data-screen="people"]');
    await waitFor('[data-action="review"]');
    assert(await chrome.js(`
        const panel=document.querySelector('[data-action="review"]').closest('article');
        return [...panel.querySelectorAll('.row')].some(r=>r.textContent.includes('Cam Harper (shared)') &&
            r.textContent.includes('8:00 AM–9:00 AM'));
    `),'Include partial shared bookings even on the last day');
    await click('[data-action="review"]');
    await click('[data-action="disable"]');
    await waitFor('[data-action="review"]');
    assert(await chrome.js(`
        for(let i=0;i<30 && document.querySelector('[data-action=disable]');i++)
            await new Promise(resolve=>setTimeout(resolve,20));
        return !document.querySelector('[data-action=enable],[data-action=disable]') &&
            document.getElementById('notice').textContent.includes('Refresh Shared staffing');
    `),'Stale shared work must invalidate the review before disabling');
    await click('#summer [data-overview]');
    await click('#open-room');
    await click('#room-leave');
    await chrome.js(`
        const monday=new Date(Date.parse(window.sampleRoom.monday)+70*86400000).toISOString().slice(0,10);
        window.fetch=async()=>Response.json({...window.sampleRoom,monday},{status:201});
    `);
    await click('#room-create');
    await waitFor('#reservations button');
    await click('#room-close');
    await click('#summer [data-overview]');
    assert(!await chrome.js("return document.querySelector('#summary').textContent.includes('unbooked')"),
        'A different season must never be advertised as unbooked');
    await click('#close');
}

async function openDirectoryPerson(chrome, waitFor, selector) {
    await waitFor(selector);
    await chrome.js(`const row=deep(document,${JSON.stringify(selector)})[0]; row.scrollIntoView({block:'center'}); row.click();`);
}

async function verifyStaffWeeks(chrome, waitFor, url) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,'+JSON.stringify(selector)+')[0].click()');
    };
    await chrome.send('Page.navigate',{url:url+'camp.html?seasonal'});
    await waitFor('#summer:not([hidden]) [data-overview]');
    await click('[data-screen="teachers"]');
    const choose = async id => {
        await openDirectoryPerson(chrome, waitFor, 'button[aria-pressed][data-id="'+id+'"]');
    await waitFor("[data-fact]");
    await chrome.js("deep(document,'[data-fact]')[0].click()");
        await waitFor('form[data-action="staff:'+(id-1)+'"]');
    };
    const toggle = w => click('[data-week-index="'+(w-1)+'"]');
    const save = () => click('form[data-action^="staff:"] button:not([type])');
    const note = () => chrome.js("return document.querySelector('[data-week-review]').textContent");
    await choose(4);
    assert(await chrome.js(`
        const detail=document.querySelector('[data-personal] > details');
        detail.open=true;
        return detail.textContent.includes('staff3@example.invalid') &&
            detail.textContent.includes('Pending') && detail.textContent.includes('Maples') &&
            detail.querySelectorAll('c-kvell-time-off-form').length===1;
    `),'Saved staff preview must include that job’s schedule, request status and shared form');
    await toggle(1);
    await save();
    assert.match(await note(), /pending time off/);
    await choose(2);
    await toggle(1);
    await save();
    assert.match(await note(), /approved time off/);
    await choose(1);
    await save();
    assert.equal(await chrome.js("return document.getElementById('notice').textContent"),'No changes to save.');
    await toggle(2);
    await save();
    assert.match(await note(), /Acorns/);
    await toggle(2);
    assert(await chrome.js("return document.querySelector('[data-week-review]').hidden"));
    await toggle(2);
    await save();
    await save();
    await choose(2);
    await choose(1);
    assert.deepEqual(await chrome.js(`
        const buttons=[...document.querySelectorAll('[data-week-index]')];
        const widths=buttons.map(b=>b.getBoundingClientRect().width);
        if(Math.max(...widths)-Math.min(...widths)>1)throw Error('Unequal week controls');
        for(const b of buttons){
            if(!b.getClientRects().length || getComputedStyle(b).color===getComputedStyle(b).backgroundColor)
                throw Error('Week button unavailable');
        }
        if(document.documentElement.scrollWidth>innerWidth)throw Error('Staff editor overflow');
        return buttons.map(b=>b.ariaPressed);
    `), ['true','false','true','true','true','true','true','true']);
    await click('[data-bar="add"]');
    await waitFor('form[data-action="staff:61"]');
    await chrome.js(`
        const form=document.querySelector('form[data-action="staff:61"]');
        form.elements.namedItem('name').value='Jordan Sample';
        const role=form.elements.namedItem('role');
        role.value='3';
        role.dispatchEvent(new Event('input',{bubbles:true}));
        form.elements.namedItem('activity').value='Weaving';
    `);
    await toggle(1);
    await save();
    await choose(1);
    await choose(62);
    assert.equal(await chrome.js("return document.querySelector('[name=activity]').value"),'Weaving');
    await click('[data-screen="day"]');
    await click('[data-action="layout:0"]');
    const names = () => chrome.js("return deep(document,'.card-name').map(el=>el.textContent)");
    await waitFor('[data-column="14"]');
    assert((await names()).includes('Robin West'));
    assert.equal(await chrome.js(`return deep(document,'${otherRoles}')[0]?.getAttribute('aria-expanded')`), 'false',
        'Coverage placements must keep specialist jobs in the collapsed Other roles tray');
    await openOtherRoles(chrome, waitFor);
    assert((await names()).includes('Jo Park'));
    assert(!(await names()).includes('Jordan Sample'));
    await click(otherRoles);
    await waitFor('[data-tray="other"][aria-expanded="false"]');
    await click('[data-action="day:4"]');
    await click('[data-nav="next"]');
    await waitFor('[data-column="14"]');
    assert(!(await names()).includes('Robin West'));
    assert(!(await names()).includes('Jordan Sample'));
    await click(otherRoles);
    await waitFor('[data-tray="other"][aria-expanded="true"]');
    assert((await names()).includes('Jordan Sample'));
    await click('[data-screen="teachers"]');
    await choose(62);
    await chrome.js(`
        const form=document.querySelector('form[data-action="staff:61"]');
        const role=form.elements.namedItem('role');
        role.value='1';
        role.dispatchEvent(new Event('input',{bubbles:true}));
        form.elements.namedItem('head').value='2';
    `);
    await save();
    assert.match(await chrome.js("return document.getElementById('notice').textContent"),/Unit head · Trailblazers/);
    await choose(1);
    await choose(62);
    assert(await chrome.js(`return document.querySelector('[name=head]').value==='2' &&
        document.querySelector('[name=activity]').value==='' && document.querySelector('[data-activity]').hidden`));
}

// Check actual Monday cells, draft counts and the next day independently of the engine.
async function verifyDutyCover(chrome, waitFor, url) {
    const click=async selector=>{
        await waitFor(selector);
        await chrome.js('deep(document,'+JSON.stringify(selector)+')[0].click()');
    };
    const leave=()=>click('[data-screen="leave"]');
    const monday=()=>click('.days .day-slot:nth-child(1) button');
    const move=async()=>{
        await waitFor('form[data-action="duty:42"]');
        await chrome.js(`
            const form=document.querySelector('form[data-action="duty:42"]');
            form.closest('details').open=true;
            const select=form.elements.namedItem('sub');
            if(![...select.options].some(o=>o.textContent.includes('Mika Green')&&o.textContent.includes('2 left')))throw Error('Missing local spare');
            if([...select.options].some(o=>/Kai Bell|Jo Park/.test(o.textContent)))throw Error('Insufficient staff or self-cover offered');
            select.value='2';
            form.requestSubmit();
        `);
        await waitFor('[data-action="release-duty:42"]');
    };
    const counts=async()=>{
        await click('[data-screen="home"]');
        await waitFor('[data-count="messages"]');
        return chrome.js(`return deep(document,'[data-count="messages"]')[0].querySelector('.kv-figure').textContent`);
    };
    await chrome.send('Page.navigate',{url:url+'camp.html?duty'});
    await waitFor('#summer:not([hidden]) [data-overview]');
    await leave();
    await monday();
    await click('[data-action="away:42"]');
    await move();
    const dayOfWeek=await chrome.js('return new Date().getDay()');
    assert.equal(await counts(),dayOfWeek>=2 && dayOfWeek<=5?'1':'2');
    await click('nav[data-panel="plan"] button[aria-expanded="false"]');
    await waitFor('[data-plan="summary"]');
    const sheets=await chrome.js(`
        const home=deep(document,'c-kvell-home')[0].shadowRoot;
        const captured=[];
        const append=document.body.append;
        try {
            document.body.append=function(frame){
                append.call(this,frame);
                if(frame.tagName==='IFRAME')frame.contentWindow.print=()=>{
                    const doc=frame.contentDocument;
                    const rows=[...doc.querySelectorAll('.kv-label')];
                    if(!rows.length||!frame.contentWindow.getComputedStyle(rows[0]).getPropertyValue('--kv-text-xs'))
                        throw Error('Print lost the shared type scale');
                    captured.push(rows.map(row=>row.textContent));
                };
            };
            for(const key of ['all','summary']){
                home.querySelector('[data-plan="'+key+'"]').click();
                await Promise.resolve();
                home.querySelector('[data-action="print"]').click();
            }
        } finally {document.body.append=append;}
        return captured;
    `);
    assert.equal(sheets.length,2);
    assert(!sheets[0].join(' ').includes('Jo Park'));
    assert(sheets[1].includes('Absent: Jo Park'));
    for(const rows of sheets){
        assert(rows.includes('Archery (cover): Mika Green'));
        assert.equal(rows.filter(row=>row.includes('Mika Green')).length,1);
    }
    await click('[data-screen="day"]');
    await click('[data-action="layout:0"]');
    await waitFor('[data-column="1"]');
    const acorns=()=>chrome.js(`return [...deep(document,'[data-column="1"]')[0].querySelectorAll('.card-name')].map(c=>c.textContent).sort()`);
    assert.deepEqual(await acorns(),['Drew Fox','Robin West']);
    await click('[data-action="day:1"]');
    await waitFor('[data-column="1"]');
    assert.deepEqual(await acorns(),['Mika Green','Robin West']);
    await leave();
    await monday();
    await click('[data-action="release-duty:42"]');
    assert.equal(await counts(),'1');
    await leave();
    await monday();
    await move();
    await click('[data-action="away:2"]');
    await click('[data-action="clear:2"]');
    assert.equal(await counts(),'1','No notification for a withdrawn unsent duty after a second absence');
    await leave();
    await monday();
    await move();
    await click('[data-action="clear:42"]');
    assert.equal(await counts(),'1');
    await click('[data-screen="day"]');
    await click('[data-action="layout:0"]');
    await waitFor('[data-column="1"]');
    assert.deepEqual(await acorns(),['Drew Fox','Mika Green','Robin West']);
    await click('#access');
    await click('[data-screen="people"]');
    await waitFor('[data-action="review"]');
    assert(await chrome.js(`
        const panel=document.querySelector('[data-action="review"]').closest('article');
        return panel.textContent.includes('Pia Knox') && panel.textContent.includes('Bea May') &&
            panel.querySelectorAll(':scope > details').length===8;
    `),'Review all remaining weeks including specialist and unit duties');
    await click('[data-action="review"]');
    await waitFor('[data-action="disable"]');
    await leave();
    await click('.days .day-slot:nth-child(5) button');
    await click('[data-action="away:42"]');
    await click('[data-screen="people"]');
    await waitFor('[data-action="review"]');
    assert(!await chrome.js("return !!document.querySelector('[data-action=disable]')"));
    await click('[data-action="review"]');
    await click('[data-action="disable"]');
    await waitFor('[data-action="enable"]');
    await click('[data-tool="history"]');
    await waitFor('c-kvell-history');
    assert(await chrome.js("return deep(document,'c-kvell-history')[0].shadowRoot.textContent.includes('Camp disabled')"));
    await click('[data-screen="people"]');
    await click('[data-action="enable"]');
    await leave();
    await click('.days .day-slot:nth-child(5) button');
    await waitFor('[data-action="clear:42"]');
}

// Read the assignment as its recipient. One unsent draft can change, a sent one cannot.
async function verifyRecipient(chrome, waitFor, url) {
    const click=async selector=>{
        await waitFor(selector);
        await chrome.js('deep(document,'+JSON.stringify(selector)+')[0].click()');
    };
    const leave=()=>click('[data-screen="leave"]');
    const assign=async()=>{
        await waitFor('form[data-action="duty:42"]');
        await chrome.js(`
            const form=document.querySelector('form[data-action="duty:42"]');
            form.closest('details').open=true;
            form.elements.namedItem('sub').value='2';
            form.requestSubmit();
        `);
        await waitFor('[data-action="release-duty:42"]');
    };
    const draft='button[data-id^="cover-"]';
    const open=async()=>{
        await click('[data-screen="tosend"]');
        await click(draft);
        await waitFor('textarea[data-field="body"]');
        return chrome.js(`
            if(deep(document,'button[data-id^="cover-"]').length!==1)throw Error('Duplicate assignment notice');
            return deep(document,'textarea[data-field="body"]')[0].value;
        `);
    };
    await chrome.send('Page.navigate',{url:url+'camp.html?recipient'});
    await waitFor('#summer:not([hidden]) [data-overview]');
    // Week five repeats the opening rotation, and its Monday is never in the past.
    for(let i=0;i<4;i++)await click('[data-nav="next"]');
    await leave();
    await click('.days .day-slot:nth-child(1) button');
    await click('[data-action="away:42"]');
    await assign();
    const initial=await open();
    assert.match(initial,/Hi Mika,[\s\S]*Previous plan: .*Acorns[\s\S]*Current plan: .*Archery/);
    assert.doesNotMatch(initial,/Jo Park/);
    const output=await chrome.js(`
        const original=window.print,append=document.body.append;
        const clipboard=Object.getOwnPropertyDescriptor(navigator,'clipboard');
        let printed='',copied='';
        try{
            window.print=()=>{printed='Whole workspace'};
            document.body.append=function(frame){
                append.call(this,frame);
                if(frame.tagName==='IFRAME')frame.contentWindow.print=()=>{
                    printed=frame.contentDocument.body.innerText;
                };
            };
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{copied=text}}});
            document.querySelector('#content [data-action="copy"]').click();
            await Promise.resolve();
            document.querySelector('#content [data-action="print"]').click();
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});
            document.querySelector('#content [data-action="copy"]').click();
            await Promise.resolve();
            return {printed,copied,warning:document.querySelector('#notice').textContent,
                leaked:!!document.querySelector('iframe[title="Daily plan"]')};
        }finally{
            window.print=original;
            document.body.append=append;
            if(clipboard)Object.defineProperty(navigator,'clipboard',clipboard);
            else delete navigator.clipboard;
        }
    `);
    assert.equal(output.printed,output.copied,'To send must print only the chosen summary');
    assert.match(output.printed,/Archery \(cover\): Mika Green/);
    assert.doesNotMatch(output.printed,/Hi Mika|example\.invalid|Previous plan|To send/);
    assert.match(output.warning,/Clipboard unavailable/);
    assert.equal(output.leaked,false);
    assert(await chrome.js(`
        const Native=Date,future=new Native();
        future.setDate(future.getDate()+42);
        try {
            window.Date=class extends Native {constructor(...args){super(...(args.length?args:[future.getTime()]));}};
            deep(document,'[data-action="send"]')[0].click();
            await new Promise(resolve=>setTimeout(resolve,30));
            return document.getElementById('notice').textContent.includes('past');
        } finally { window.Date=Native; }
    `),'An open assignment draft must not be sent after the work date');
    await leave();
    assert.match(await open(),/Archery/);
    await click('[data-action="send"]:enabled');
    await click('[data-screen="teachers"]');
    await openDirectoryPerson(chrome, waitFor, 'button[aria-pressed][data-id="3"]');
    await waitFor("[data-fact]");
    await chrome.js("deep(document,'[data-fact]')[0].click()");
    await waitFor('[data-received]');
    assert(await chrome.js(`
        const messages=document.querySelectorAll('[data-received]');
        return messages.length===1 && messages[0].textContent.includes('Hi Mika') && messages[0].textContent.includes('Archery');
    `),'A simulated send reaches only the intended staff preview');
    await openDirectoryPerson(chrome, waitFor, 'button[aria-pressed][data-id="1"]');
    await waitFor("[data-fact]");
    await chrome.js("deep(document,'[data-fact]')[0].click()");
    await waitFor('form[data-action="staff:0"]');
    assert(!await chrome.js("return !!document.querySelector('[data-received]')"),'Another employee must not receive the message');
    await leave();
    await click('[data-action="release-duty:42"]');
    assert.match(await open(),/Another change[\s\S]*Previous plan: .*Archery[\s\S]*Current plan: .*Acorns/);
    await chrome.js(`
        const input=deep(document,'textarea[data-field="body"]')[0];
        input.value='Director edit';
        for(const event of ['input','change'])input.dispatchEvent(new Event(event,{bubbles:true}));
    `);
    await leave();
    await assign();
    assert.equal(await open(),'Director edit');
    await waitFor('[data-action="send"][aria-disabled="true"]');
    assert.match(await chrome.js(`return deep(document,'[data-field="kvell-text"]')[0].textContent`),/back to how it was/);
    await click('[data-action="use-kvell"]:enabled');
    await waitFor('[data-action="send"]:not([aria-disabled=true])');
    await leave();
    await click('[data-action="clear:42"]');
    assert.match(await open(),/Current plan: .*Acorns/);
    await click('[data-action="discard"]');
    await click('[data-action="discard-yes"]');
    assert.equal(await chrome.js(`return deep(document,'button[data-id^="cover-"]').length`),0);
}

async function verifySeasonalLeave(chrome, waitFor, url) {
    const click=async selector=>{
        await waitFor(selector);
        await chrome.js('deep(document,'+JSON.stringify(selector)+')[0].click()');
    };
    await chrome.send('Page.navigate',{url:url+'camp.html?leave'});
    await waitFor('#summer:not([hidden]) [data-overview]');
    await click('[data-screen="leave"]');
    // Exercise the shared save contract even when the sample has no reason choices.
    for(let attempt=0;attempt<2;attempt++){
        await waitFor('c-kvell-leave');
        await chrome.js(`
            const leave=deep(document,'c-kvell-leave')[0];
            const {id,date,teacherId}=leave.data.absences[0];
            const change={type:'saveRecord',kind:'absence',record:{id,date,teacherId,reason:'private fixture'}};
            leave.dispatchEvent(new CustomEvent('save',{detail:{change}}));
        `);
    }
    await click('button[data-id="request1"]');
    const field='c-kvell-date-field[data-field="endDate"]';
    for(const offset of [60,4]){
        await waitFor(field);
        await chrome.js(`
            const input=deep(document,'${field}')[0].shadowRoot.querySelector('input');
            const date=new Date();
            date.setDate(date.getDate()+(date.getDay()===6?2:1-date.getDay())+${offset});
            input.value=date.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
            for(const name of ['input','change'])input.dispatchEvent(new Event(name,{bubbles:true}));
        `);
        await click('[data-action="accept"]:enabled');
        assert.match(await chrome.js("return document.querySelector('#notice').textContent"),offset===60?/season/i:/accepted/i);
    }
    await click('.days .day-slot:nth-child(4) button');
    await click('[data-action="clear:3"]');
    await waitFor('[data-action="away:3"]');
    await click('.days .day-slot:nth-child(5) button');
    await waitFor('[data-action="clear:3"]');

    await click('[data-screen="setup"]');
    await click('[data-section="history"]');
    await waitFor('c-kvell-history');
    const entries=async key=>{
        await chrome.js(`
            const filter=deep(document,'c-kvell-history')[0].shadowRoot.querySelector('[data-history-area]');
            filter.value=${JSON.stringify(key)};
            if(!filter.value)throw new Error('Missing history area');
            filter.dispatchEvent(new Event('change'));
        `);
        return chrome.js(`return [...deep(document,'c-kvell-history')[0].shadowRoot.querySelectorAll('.kv-row-what')].map(row=>row.textContent)`);
    };
    const absences=await entries('Absences');
    assert(await chrome.js(`return !deep(document,'c-kvell-history')[0].shadowRoot.querySelector('h2,[data-nav],.kv-title-count')`));
    await click('[data-nav="previous"]');
    await waitFor('[data-nav="today"]');
    assert.equal(await chrome.js("return deep(document,'[data-history-area]')[0].value"),'Absences');
    await click('[data-nav="today"]');
    assert.deepEqual(await entries('Absences'),absences);
    assert.equal(absences.length,4);
    assert.match(absences[3],/Edited time off.*Drew Fox.*Tue/);
    assert(!absences.join(' ').includes('private fixture'));
    assert.match(absences[0],/Canceled time off.*Kai Bell.*Thu.*Maples/);
    assert.equal(absences.filter(row=>row.startsWith('Added time off')).length,2);
    assert.deepEqual(await entries('Schedules'),[]);
    const requests=await entries('Requests');
    assert(requests.every(row=>row.includes('Kai Bell')));
    assert.equal(requests.filter(row=>row.startsWith('Accepted request')).length,1);
    assert.match(requests.join(' '),/Accepted request.*Kai Bell.*Thu.*Fri/);
    assert(requests.some(row=>row.includes('Outside season')));
    assert(!requests.join(' ').includes('Please may'));
    // Advance an already open tab, leaving the original season and event dates intact.
    const expected=await chrome.js(`
        window.nativeClock=Date;
        const tuesday=new Date(), dow=(tuesday.getDay()+6)%7;
        tuesday.setDate(tuesday.getDate()+(dow<5?-dow:7-dow)+8);
        window.Date=class extends nativeClock {constructor(...args){super(...(args.length?args:[tuesday.getTime()]));}};
        return tuesday.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
    `);
    try {
        await click('[data-screen="day"]');
        await click('[data-nav="today"]');
        await click('[data-screen="tosend"]');
        await waitFor('[data-action="copy"]');
        assert(await chrome.js("return document.getElementById('content').innerText.includes("+JSON.stringify(expected)+")"),'Today must follow the new week and weekday');
        await click('[data-screen="setup"]');
        await click('[data-section="history"]');
        await waitFor('c-kvell-history');
        assert.deepEqual(await entries('Absences'),[],'Past events must stay on the day recorded');
    } finally {
        await chrome.js('window.Date=window.nativeClock;delete window.nativeClock;');
    }
}

// Use week two so Monday and Wednesday are both editable regardless of today's weekday.
async function verifySeries(chrome, waitFor) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    const setup = async () => {
        await click('[data-screen="setup"]');
        await waitFor('form[data-action="fitness"]');
        await chrome.js(`document.querySelector('form[data-action="fitness"]').closest('details').open=true`);
    };
    await click('[data-nav="next"]');
    await setup();
    assert(await chrome.js(`
        const form=()=>document.querySelector('form[data-action="fitness"]');
        for(const [i,label] of [[1,'Stretch'],[2,'Cycle']]){
            form().querySelector('[data-fitness="sessions"]:not([data-remove])').click();
            const f=form().elements;
            f['classLabel'+i].value=label;
            f['sessionStart'+i].value=(11+i)+':00';
            f['sessionEnd'+i].value=(12+i)+':00';
            f['sessionDay'+i][0].checked=true;
        }
        form().requestSubmit();
        return document.querySelector('#notice').textContent.includes('updated');
    `),'Save three recurring classes');
    await click('[data-screen="home"]');
    await setup();
    await click('[data-fitness="sessions"][data-remove="1"]');
    await chrome.js(`document.querySelector('form[data-action="fitness"]').requestSubmit()`);
    await click('[data-screen="leave"]');
    await click('.days .day-slot:nth-child(3) button');
    await click('[data-action="away:3"]');
    await waitFor('[data-action="clear:3"]');
    await setup();
    assert(await chrome.js(`
        const form=document.querySelector('form[data-action="fitness"]');
        const f=form.elements;
        if(f.classLabel.value!=='Strength class'||f.classLabel1.value!=='Cycle'||f.classLabel2||
            f.sessionStart1.value!=='13:00'||f.sessionEnd1.value!=='14:00'||!f.sessionDay1[0].checked)return false;
        f.sessionStart.value='09:30';
        form.requestSubmit();
        return document.querySelector('#notice').textContent.includes('Review the instructor');
    `),'Removing the middle class preserves its neighbors and a later absence blocks rescheduling');
    await click('[data-screen="leave"]');
    await click('.days .day-slot:nth-child(1) button');
    assert(await chrome.js(`return !document.querySelector('form[data-action^="shift:"]')`));
    await openShifts(chrome,3);
    assert.deepEqual(await chrome.js(`
        return [...document.querySelectorAll('form[data-action^="shift:3:3:5"]')]
            .map(({elements:f})=>[f.start.value,f.end.value]);
    `),[['10:00','11:00'],['13:00','14:00']],'Wednesday conflict leaves both Monday shifts intact');
    assert(await chrome.js(`
        const form=document.querySelector('form[data-action="shift:3:3:5"]');
        const fold=form.closest('details'),summary=fold.querySelector('summary');
        form.elements.start.value='10:15';
        summary.focus();
        for(const open of [false,true]){
            const changed=new Promise(resolve=>fold.addEventListener('toggle',resolve,{once:true}));
            summary.click();
            await changed;
            if(fold.open!==open)return false;
        }
        return document.activeElement===summary && form.isConnected && form.elements.start.value==='10:15'
            && fold.querySelectorAll('form').length===3 && document.querySelector('template[data-shift]')!==null;
    `),'Reopening keeps focus and unsaved times without mounting unrelated shifts');
}

async function openShifts(chrome,id) {
    const selector=JSON.stringify('template[data-shift^="'+id+':"]');
    await chrome.js(`
        for(const slot of document.querySelectorAll(${selector})){
            const fold=slot.parentElement;
            fold.parentElement.closest('details').open=true;
            fold.querySelector('summary').click();
        }
    `);
    for(let i=0;i<50;i++){
        if(await chrome.js(`return !document.querySelector(${selector})`))return;
        await sleep(20);
    }
    assert.fail('Shift controls did not open for '+id);
}

// D356: Staff and daily Coverage must open the same record surface as placement.
async function checkRecordCards(chrome, waitFor, route, width) {
    let queue, summary;
    const assignment = route !== 'index.html';
    const screens = [
        ['data-screen="leave"', 'c-kvell-leave'],
        ['data-screen="tosend"', 'c-kvell-to-send'],
        ['data-screen="calendar"', 'c-kvell-school-year'],
        ['data-tool="history"', 'c-kvell-history']
    ];
    for (const [control, host] of screens) {
        const label = route+' '+width+' '+host;
        await chrome.js(`deep(document,'[${control}]')[0].click()`);
        await waitFor(host);
        await chrome.js("await Promise.allSettled(deep(document,'.kv-enter').flatMap(el => el.getAnimations().map(a=>a.finished)))");
        const observed = await chrome.js(`
            const root = deep(document,'${host}')[0].shadowRoot;
            const visible = n => n && n.getClientRects().length;
            const metric = n => {
                const s=getComputedStyle(n);
                return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.padding,s.borderRadius,s.backgroundColor];
            };
            const tabs = root.querySelector('[data-queue="tabs"]');
            const row = deep(document,'.kv-staff-row').find(visible);
            const action = deep(document,'.kv-queue-actions').find(visible);
            const strip = deep(document,'.days').find(visible);
            const rect = n => n.getBoundingClientRect();
            const dates = deep(document,'.kv-frame-date').filter(visible);
            const filter = root.querySelector('[data-history-area]');
            const titleBar = deep(document,'.toolbar .title').find(visible);
            const date = dates[0]?.querySelector('.date-shown');
            const center = n=>rect(n).top + rect(n).height/2;
            const title = root.querySelector('.kv-list-head .kv-title');
            return {
                overflow:document.documentElement.scrollWidth>innerWidth,
                tabs:visible(tabs) ? metric(tabs) : null,
                row:row ? [metric(row),metric(row.children[0]),metric(row.children[1]),getComputedStyle(row).minHeight] : null,
                flatRecords:deep(document,'[data-surface="RecordList"]').filter(visible).every(el=>{
                    const css=getComputedStyle(el);
                    return css.backgroundColor==='rgba(0, 0, 0, 0)' && css.boxShadow==='none';
                }),
                listKinds:deep(document,'article.kv-panel-card').filter(visible)
                    .filter(el=>el.querySelector('#find-staff') || el.querySelector('h2')?.textContent.endsWith(' by day'))
                    .map(el=>el.dataset.surface),
                typedSummary:row?.closest('[data-surface="RecordList"]')!=null,
                inNav:Boolean(action?.closest('nav[data-surface="PageSurface"]')),
                spacing:action && strip ? Math.round(rect(strip).top-rect(action).bottom) : null,
                dates:dates.length,
                offset:titleBar && date ? Math.abs(center(titleBar)-center(date)) : null,
                forbidden:/\\bdut(?:y|ies)\\b/i.test(root.innerText || root.textContent),
                filter:Boolean(visible(filter) && !root.querySelector('.day-nav,.kv-title-count')),
                title:Boolean(visible(title)),
            };
        `);
        assert(!observed.overflow,label+' overflow');
        if(assignment && (host==='c-kvell-school-year'||host==='c-kvell-leave'))
            assert.deepEqual(observed.listKinds,['RecordList'],label+' staff list type');
        assert(observed.flatRecords,label+' raised record list');
        assert(!observed.forbidden,label+' assignment wording');
        if(assignment && width<=390)assert(observed.offset!==null && observed.offset<=2,label+' title and date center '+observed.offset);
        if (host==='c-kvell-leave'||host==='c-kvell-to-send') {
            assert(observed.tabs,label+' missing queue tabs');
            queue ??= observed.tabs;
            assert.deepEqual(observed.tabs,queue,label+' queue surface');
            if(assignment){assert(observed.inNav,label+' navigation actions');assert.equal(observed.spacing,12,label+' action spacing');}
        }
        if (host==='c-kvell-history') {
            if(assignment)assert(observed.filter && observed.dates===1,label+' expected one filter and date');
            else assert(observed.title,label+' missing history date');
        }
        if (host==='c-kvell-school-year')assert(observed.title,label+' missing season');
        if(assignment && (host==='c-kvell-school-year'||host==='c-kvell-to-send')){
            assert(observed.row && observed.typedSummary,label+' missing typed staff summary');
            summary ??= observed.row;
            assert.deepEqual(observed.row,summary,label+' summary styles');
            assert.equal(observed.row[3],'44px',label+' row target');
        }
    }
}

async function checkPeople(chrome, waitFor, route, width) {
    for (const [screen, selector] of [['teachers', 'button.teacher[data-id]'], ['day', 'button.person[data-id]']]) {
        await chrome.js(`deep(document,'[data-screen="${screen}"]')[0].click()`);
        await waitFor(selector);
        const result = await chrome.js(`
            if ('${screen}' === 'day') {
                const people = deep(document, '.kv-coverage-roster .person');
                if (!people.length || people.some(person => {
                    const label = person.querySelector('span');
                    return !label || !label.textContent.trim() || person.parentElement.textContent.trim() !== label.textContent.trim() ||
                        /[0-9]{1,2}:[0-9]{2}/.test(label.textContent);
                })) return 'Coverage person cards must contain only the name';
            }
            const names = deep(document, '${selector}');
            const row = names[0];
            row.scrollIntoView({block:'center', behavior:'instant'});
            row.click();
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
            const box = deep(document, 'c-kvell-person-popup').map(p=>p.shadowRoot.querySelector('[role=dialog]')).find(Boolean);
            if (!box) return 'no popup';
            const r = box.getBoundingClientRect();
            if (r.left<0 || r.right>innerWidth || r.top<0 || r.bottom>innerHeight) return 'clipped popup';
            if (!row.textContent.includes(box.getAttribute('aria-label'))) return 'wrong person';
            const field = box.querySelector('[data-fact="Role"]');
            field.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true, composed:true}));
            await new Promise(done=>requestAnimationFrame(done));
            return row.getRootNode().activeElement === row && !box.isConnected ? 'ok' : 'lost focus ' + [row.isConnected, box.isConnected, row.getRootNode().activeElement?.className];
        `);
        assert.equal(result, 'ok', route + ' ' + screen + ' at ' + width + ': ' + result);
    }
}

// A DOM click reaches a counselor even when the sticky Not placed tray covers the card.
async function checkCampPhoneMove(chrome, waitFor, url) {
    await chrome.send('Emulation.setDeviceMetricsOverride', {width:390, height:850, deviceScaleFactor:1, mobile:false});
    await chrome.send('Emulation.setTouchEmulationEnabled', {enabled:true});
    try {
        await chrome.send('Page.navigate', {url:url + 'camp.html'});
        await waitFor('#summer:not([hidden]) c-kvell-home');
        const click = async selector => {
            await waitFor(selector);
            await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
        };
        await click('[data-screen="day"]');
        await click('[data-action="layout:0"]');
        await waitFor('[data-column="14"]');
        const point = await chrome.js(`
            const robin=deep(document,'[data-column="1"] .card-name').find(el=>el.textContent.trim()==='Robin West');
            await document.fonts.ready;
            robin.scrollIntoView({block:'center', behavior:'instant'});
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
            const r=robin.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
            return {x,y,reachable:robin.contains(robin.getRootNode().elementFromPoint(x,y))};
        `);
        assert(point.reachable, 'Robin West must be reachable without collapsing a tray on Camp Coverage at 390px');
        await chrome.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:point.x, y:point.y}]});
        await chrome.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
        await waitFor('[role="dialog"][aria-label="Robin West"]');
        await click('[data-action="move-to"]');
        await waitFor('select[data-field="to"]');
        await chrome.js(`
            const field=deep(document,'select[data-field="to"]')[0];
            field.value=[...field.options].find(o=>o.textContent.includes('Maples')).value;
            field.dispatchEvent(new Event('change'));
        `);
        await click('[data-action="confirm-move"]:enabled');
        const moved = '[data-column="2"] .card-name[aria-label*="Robin West"]';
        await waitFor('[data-action^="proceed:"], ' + moved);
        await chrome.js(`deep(document,'[data-action^="proceed:"]')[0]?.click()`);
        await waitFor(moved);
        assert.deepEqual(await chrome.js(`
            return deep(document,'.card-name').filter(el=>el.textContent.trim()==='Robin West')
                .map(el=>el.closest('[data-column]').dataset.column);
        `), ['2'], 'Robin West should appear once, in Maples');
        console.log('Camp Coverage phone tap and move to Maples passed at 390px');
    } finally {
        await chrome.send('Emulation.setTouchEmulationEnabled', {enabled:false});
    }
}

// Compare rendered boards, including the independent post hosts, against the same school surface.
async function checkPlacementBoards(chrome, waitFor, url, width) {
    let reference;
    let cardHeight;
    const routes = ['index.html', ...Array.from(editions.keys(), id =>
        id === 'camp' || id === 'front-desk' ? id + '.html' : id + '/')];
    for (const route of routes) {
        await chrome.send('Page.navigate', { url: url + route });
        for (let n = 0; n < 80; n++) {
            if (await chrome.js('return location.pathname === ' + JSON.stringify('/' + route) + ' && document.readyState === "complete"')) break;
            await sleep(80);
        }
        assert.equal(await chrome.js('return location.pathname'), '/' + route);
        // The school mounts a hidden home before the assignment host has finished booting.
        // Wait for the requested workspace and its directory, even when the other home rendered first.
        const activeRoot = route === 'index.html' ? '#school' : '#summer';
        await waitFor(activeRoot + ':not([hidden]) c-kvell-app');
        assert(await chrome.js(`return !document.querySelector('${activeRoot} > .bar') &&
            !!document.querySelector('${activeRoot} > footer:last-child')`), 'Preview controls outside the workspace: ' + route);
        await waitFor('[data-department][aria-expanded="true"]');
        await waitFor('.day-slot button');
        assert.deepEqual(await chrome.js(`
            const menu = deep(document.querySelector('${activeRoot}'),'c-kvell-nav')[0].shadowRoot;
            const departments = [...menu.querySelectorAll('[data-department]')];
            const closed = departments.filter(el => el.getAttribute('aria-expanded') === 'false');
            for (const el of closed) el.click();
            await Promise.resolve();
            const buttons = [...menu.querySelectorAll('button')];
            const counts = {
                departments: departments.length,
                expanded: menu.querySelectorAll('[data-department][aria-expanded="true"]').length,
                weeks: buttons.filter(b => b.textContent.trim() === 'This week').length,
                nestedDaily: menu.querySelectorAll('[data-page="home"],[data-destination][data-page="day"]').length,
                destinations: menu.querySelectorAll('[data-destination]').length
            };
            for (const el of closed) el.click();
            return counts;
        `), {departments:routes.length, expanded:routes.length, weeks:1, nestedDaily:0, destinations:2*editions.size}, 'One shared week across all expanded departments: ' + route + ' at ' + width);
        if (width === 320 || width === 375 || width === 1280) {
            await checkRecordCards(chrome, waitFor, route, width);
            await checkPeople(chrome, waitFor, route, width);
        }
        await chrome.js(`deep(document,'[data-screen="rooms"]')[0].click()`);
        await waitFor('.kv-placement .card-name');
        const label = route + ' at ' + width;
        if (width === 1280) {
            await chrome.send('Emulation.setEmulatedMedia', {media:'print'});
            try {
                // Media changes can remount the host while fonts settle on Linux.
                await chrome.js('await document.fonts.ready;');
                await waitFor('.kv-placement .card-name');
                const paper = await chrome.js(`
                    const root=deep(document,'c-kvell-usual-rooms')[0].shadowRoot;
                    const cards=[...root.querySelectorAll('.group .card')];
                    const title=root.querySelector('.group .kv-unit-title');
                    return getComputedStyle(title).display==='flex' && !title.querySelector('.kv-icon').offsetWidth &&
                        title.querySelector('.lane-head').getBoundingClientRect().right<title.querySelector('.kv-small-muted').getBoundingClientRect().left &&
                        cards.length>1 && root.querySelector('.group .card + .card')!==null &&
                        cards.every(c=>c.querySelector('.card-line').offsetHeight>0 && c.scrollHeight<=c.clientHeight+1) &&
                        [...root.querySelectorAll('.kv-placement-space')].every(s=>!s.offsetHeight);
                `);
                assert(paper,'PRINT-4 Printed staff details clipped: '+label);
            } finally {
                await chrome.send('Emulation.setEmulatedMedia', {media:'screen'});
                await waitFor('.kv-placement .card-name');
            }
        }
        if (width === 1280) {
            const revealed = await chrome.js(`
                const board=deep(document,'c-kvell-usual-rooms')[0].shadowRoot;
                const group=board.querySelector('details.group');
                const input=deep(document,'input.search-box').find(e=>e.offsetWidth);
                group.open=false;
                input.value=group.querySelector('.card-name').textContent.trim();
                input.dispatchEvent(new Event('input'));
                await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
                const visible=group.open && Boolean(group.querySelector('.card_found'));
                input.value='';
                input.dispatchEvent(new Event('input'));
                input.blur();
                return visible;
            `);
            assert(revealed,'Search reveals folded staff: '+label);
        }
        const layout = await chrome.js(`
            const board = deep(document,'c-kvell-usual-rooms')[0].shadowRoot;
            const get = selector => board.querySelector(selector);
            const surface = get('.board');
            const last = [...board.querySelectorAll('.column')].at(-1).getBoundingClientRect();
            const name = get('.card-name');
            name.scrollIntoView({ block:'center',behavior:'instant' });
            await document.fonts.ready;
            for(let root=board;root;root=root.host?.getRootNode()){
                await Promise.all(root.getAnimations().filter(a=>a.effect?.getComputedTiming().endTime<Infinity).map(a=>a.finished.catch(()=>{})));
            }
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
            const shape = el => {
                const s = getComputedStyle(el);
                return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.padding,s.borderWidth,s.borderRadius,s.gap,s.backgroundColor];
            };
            const cards=[...board.querySelectorAll('.group .column')];
            const equal=dimension=>Math.max(...cards.map(c=>c[dimension]))-Math.min(...cards.map(c=>c[dimension]))<=1;
            const slots=cards.map(c=>c.querySelectorAll('.cards > li').length);
            const result = {
                height: cards[0].offsetHeight,
                namesOnly: ![...board.querySelectorAll('.short-line,.print-count,.card-line,.card-days')].some(el=>el.getClientRects().length),
                aligned: equal('offsetWidth') && equal('offsetHeight') && slots.every(n=>n===slots[0] && n>=4),
                fits: surface.scrollWidth <= surface.clientWidth && last.left >= 0 && last.right <= innerWidth,
                noDots: !board.querySelector('.kv-dot,.kv-dots'),
                geometry: [...board.querySelectorAll('.column,.card')].map(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}),
                compact: ['.card-line','.card-days'].every(s=>getComputedStyle(get(s)).display==='none'),
                appearance: ['.column','.card','.card-name','.cards'].map(s=>shape(get('.group '+s)))
            };
            name.click();
            return result;
        `);
        cardHeight ??= layout.height;
        assert.equal(layout.height,cardHeight,'Shared placement height across departments: ' + label);
        assert(layout.namesOnly,'Room and staff names only: ' + label);
        assert(layout.aligned, 'Unequal room cards or missing slots: ' + label);
        assert(layout.fits && layout.compact && layout.noDots, 'Placement board overflow or expanded card face: ' + label);
        await waitFor('[data-fact]');
        const details = await chrome.js(`
            const root=deep(document,'c-kvell-usual-rooms')[0].shadowRoot;
            const rows=deep(root,'[data-fact]');
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
            const popup=rows[0].closest('.kv-placement-details');
            const r=popup.getBoundingClientRect();
            const geometry=[...root.querySelectorAll('.column,.card')].map(el=>{const b=el.getBoundingClientRect();return [b.x,b.y,b.width,b.height]});
            const visible=getComputedStyle(popup).position==='fixed' && r.width>0 && r.height>0 &&
                r.left>=0 && r.top>=0 && r.bottom<=innerHeight && r.right<=innerWidth &&
                popup.contains(popup.getRootNode().elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            const style=getComputedStyle(rows[0]);
            return { visible,geometry,labels:rows.map(row=>row.textContent), appearance:[style.fontSize,style.padding,style.borderTopWidth] };
        `);
        assert(details.visible, 'Staff popup must be on screen and unobstructed: ' + label);
        assert.deepEqual(details.geometry, layout.geometry, 'Opening staff details moved the board: ' + label);
        assert(details.labels.length >= 2, 'Missing placement details: ' + label);
        if (route !== 'index.html') assert(details.labels.some(text=>text.trim().includes('12345678')), label);
        const actual = [layout.appearance, details.appearance];
        if (reference) assert.deepEqual(actual, reference, 'Placement style drift: ' + label);
        else reference = actual;
        await chrome.js("deep(document,'[data-fact]')[0].click()");
        await waitFor(route === 'index.html' ? '[data-editor-title]' : 'form[data-action^="staff:"]');
        console.log('Placement board passed', label);
    }
}

// Keep independently opened rows in place, including a scrolled rail on a short screen.
async function checkDepartmentSwitch(chrome, waitFor, width) {
    await chrome.send('Emulation.setDeviceMetricsOverride', {width,height:480,deviceScaleFactor:1,mobile:false});
    async function openDrawer() {
        if (width !== 390) return;
        await waitFor("[data-action=menu]");
        await chrome.js("deep(document, '[data-action=menu]')[0].click()");
        await waitFor('.side_open');
        await chrome.js("await Promise.all(deep(document,'.side_open')[0].getAnimations().map(a => a.finished))");
    }
    await openDrawer();
    const geometry = `
        const nav = deep(document, 'nav[data-directory]')[0];
        const container = deep(document,'.side_open')[0] ?? nav;
        const rows = () => ({
            scroll:container.scrollTop,
            positions:[...nav.querySelectorAll('[data-department]')].map(row =>
                [row.dataset.department, row.ariaExpanded, row.getBoundingClientRect().top])
        });
    `;
    for (const [destination, page] of [['eclc','rooms'], ['front-desk','teachers']]) {
        const before = await chrome.js(geometry + `
            nav.querySelector('[data-department="${destination}"][aria-expanded="false"]')?.click();
            await Promise.resolve();
            const target = nav.querySelector('[data-destination="${destination}"][data-page="${page}"]');
            target.scrollIntoView({block:'center'});
            const positions = rows();
            target.click();
            return positions;
        `);
        await waitFor('[data-screen="' + page + '"][aria-current="page"]');
        await openDrawer();
        if (width === 390) assert(await chrome.js(geometry + `
            const selected = nav.querySelector('[aria-current="page"]');
            const r = selected.getBoundingClientRect();
            return nav.getRootNode().activeElement === selected && r.top >= 0 && r.bottom <= innerHeight;
        `), 'Keyboard focus must stay on the visible current page after reopening the drawer');
        assert(before.scroll > 0, 'Exercise the scrolled menu at ' + width);
        assert.deepEqual(await chrome.js(geometry + 'return rows();'), before, 'Department menu jumped entering ' + destination + ' at ' + width);
    }
    await chrome.send('Emulation.clearDeviceMetricsOverride');
}

// The restricted post must offer a cleared replacement for the exact gap.
// Check through the ordinary coverage form, including a fresh read after Undo.
async function verifyFacilities(chrome,waitFor) {
    const click = async selector => {
        await waitFor(selector);
        await chrome.js('deep(document,' + JSON.stringify(selector) + ')[0].click()');
    };
    await waitFor('#invite-4');
    await waitFor('.day-slot button');
    await click('[data-screen="day"]');
    await click('[data-action="layout:0"]');
    await click('[data-action="day:0"]');
    await click('[data-action="layout:1"]');
    const gap = '[data-gap][data-room-id="2"][data-start="16:00"][data-end="16:30"]';
    await click(gap);
    await waitFor('dialog[open] select[name="person"]');
    assert.deepEqual(await chrome.js(`
        const form=document.querySelector('dialog[open] form');
        return [form.elements.start.value,form.elements.end.value,
            ...[...form.elements.person.options].slice(1).map(o=>[o.textContent,o.disabled])];
    `),['16:00','16:30',['Sam Reed',true],['Lee Brook',false]]);
    await chrome.js(`
        const form=document.querySelector('dialog[open] form');
        form.elements.person.selectedIndex=2;
        form.elements.person.dispatchEvent(new Event('change',{bubbles:true}));
        form.requestSubmit();
    `);
    await waitFor('[data-revert]');
    assert.equal(await chrome.js('return deep(document,'+JSON.stringify(gap)+').length'),0);
    await click('[data-revert]');
    await waitFor(gap);
    console.log('Facilities clearance, exact Plant room gap, assignment and Undo passed');
    await click('[data-screen="setup"]');
    for(const [field,value] of [['openTime','10:00 PM'],['closeTime','6:00 AM']]){
        const selector='c-kvell-time-field[data-field="'+field+'"]';
        await waitFor(selector);
        await chrome.js(`
            const input=deep(document,'${selector}')[0].shadowRoot.querySelector('input');
            input.focus();
            input.value='${value}';
            for(const type of ['input','change'])input.dispatchEvent(new Event(type,{bubbles:true}));
            input.blur();
        `);
        await sleep(450);
    }
    await click('[data-screen="leave"]');
    await click('[data-action="away:1"]');
    await click('[data-screen="day"]');
    const evening='[data-gap][data-room-id="2"][data-start="22:00"][data-end="24:00"]';
    const morning='[data-gap][data-room-id="2"][data-start="00:00"][data-end="06:00"]';
    for(const selector of [evening,morning]){
        await waitFor(selector);
        await chrome.send('Page.bringToFront');
        assert.deepEqual(await chrome.js(`
            const gap=deep(document,'${selector}')[0];
            gap.focus();
            return [document.hasFocus(),gap.getClientRects().length>0,gap.getRootNode().activeElement===gap];
        `),[true,true,true],'Cannot focus '+selector);
        for(const [key,code] of [['Enter',13],['Escape',27]]){
            for(const type of ['keyDown','keyUp']){
                const text=type==='keyDown' && key==='Enter'?'\r':'';
                await chrome.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,text});
            }
            if(key==='Enter')await waitFor('dialog[open]');
        }
        assert(await chrome.js(`
            for(let i=0;i<50;i++){
                if(!document.querySelector('#content dialog') && deep(document,'${selector}:focus').length===1)return true;
                await new Promise(resolve=>setTimeout(resolve,20));
            }
            return false;
        `),'Closed dialog must restore the exact gap '+selector);
    }
    await click(morning);
    await chrome.js(`
        const form=document.querySelector('dialog[open] form');
        const option=[...form.elements.person.options].find(o=>o.textContent==='Lee Brook' && !o.disabled);
        form.elements.person.value=option.value;
        form.requestSubmit();
    `);
    await waitFor('[data-revert]');
    await click(evening);
    await click('dialog[open] [data-edit-shift]');
    const shift='details[open] > form[data-action^="shift:"]';
    await waitFor(shift);
    assert.deepEqual(await chrome.js(`
        const form=document.querySelector('${shift}');
        return [form.closest('details').querySelector('summary').innerText.includes('Lee Brook'),
            form.elements.start.value,form.elements.end.value,deep(document,'[data-gap]').length];
    `),[true,'00:00','06:00',1]);
    await chrome.js(`
        const form=document.querySelector('${shift}');
        form.elements.start.value='22:00';
        form.requestSubmit();
    `);
    await click('[data-screen="home"]');
    await click('[data-screen="day"]');
    await waitFor('c-kvell-daily-view');
    assert.equal(await chrome.js("return deep(document,'[data-gap]').length"),0);
    console.log('Facilities midnight focus and confirmed adjacent shift extension passed');
}
