// Check the source used by the combined host, including dynamically generated controls.
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const read = path => readFileSync(path, 'utf8');
const root = 'cloudflare/combined/';
function controls(source) {
    assert.doesNotMatch(source, /\bstyle\s*=|\.style\s*(?:\.|\[)|\.cssText\s*=/i, 'Use shared classes');
    for (const [,tag,attrs] of source.matchAll(/<(button|input|select|textarea|h[23])\b([^>]*)>/gi)) {
        const token = tag.startsWith('h') ? 'title' : tag;
        const cls = attrs.match(/\bclass="([^"]+)"/)?.[1];
        assert(cls?.split(/\s+/).includes('kv-'+token) || (tag==='button' && cls==='${cls}' && source.includes("cls = 'kv-button kv-button_secondary'")),
            'Missing shared '+token+' class in '+attrs);
    }
    for (const [,css] of source.matchAll(/<style>([\s\S]*?)<\/style>/gi))
        assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\d+(?:px|rem|em)\b|(?:rgb|hsl)a?\(|font-family\s*:\s*(?!var)/i);
}
const host=read('core/preview/placement.js');
controls(host);
for(const file of readdirSync(root).filter(f=>/\.(?:html|ts)$/.test(f)))controls(read(root+file));
const registry=read('core/screens/lwc/kvellApp/screens.ts');
const routes=Array.from(registry.matchAll(/\{ key: '([a-z]+)', label:[^\n]*?group: [12]/g),m=>m[1]);
assert(routes.length>=8);
assert(host.includes('SCREENS.filter(route => route.group)') && host.includes('labelOf(route, campWords)'),
    'Build navigation from the shared screen registry');
function stableRoutes(source) {
    assert.doesNotMatch(source, /Object\.keys\(pages\)\.find|(?:screen|page|key)\s*[!=]+\s*['"][A-Z]|go:[A-Z]|onNavigate\(pages\[/,
        'Route by screen ID, never by translated text');
}
stableRoutes(host);
stableRoutes(read(root+'staffing.ts'));
for (const mutation of ["page === 'Groups'", "onNavigate(pages[key])", "Object.keys(pages).find(k => pages[k] === screen)"])
    assert.throws(() => stableRoutes(mutation));
function dataOnly(source) {
    assert.doesNotMatch(source, /createElement|document\.|<\/?(?:c-|div|button|style|span)|--kv-|\.css\b|className\s*=/i,
        'Department profiles contain data only');
}
dataOnly(read(root+'department.ts'));
for (const sample of ["import './desk.css'", "'--kv-space-2'", "'<c-local>'", "element.className = 'local'"])
    assert.throws(() => dataOnly(sample));
assert.doesNotMatch(host,/const pages = \{|\?\? 'setup'/,'No duplicate department menu or silent fallback');
assert(host.includes("createElement('c-kvell-daily-view'") && host.includes("createElement('c-kvell-usual-rooms'"),
    'Use the shared Coverage grid and placement board');
for(const sample of ['<button>Save</button>', '<input class="custom">','<h2>Heading</h2>',
    '<style>.box{padding:13px}</style>', 'button.style.width="100%"'])assert.throws(()=>controls(sample));

// An assignment adapter supplies policy and records to the installed screen components.
const screens = ['home','daily-view','day-line','calendar','school-year','rooms','usual-rooms',
    'teachers','leave','shift-switch','to-send','setup'];
function checkScreens(source) {
    for (const name of screens) {
        const tag = 'c-kvell-' + name;
        const parent = name==='usual-rooms' ? 'kvellRooms' : 'kvellApp';
        assert(read('core/screens/lwc/'+parent+'/'+parent+'.html').replace(/\s+/g,' ').includes('<'+tag+' '), tag);
        assert(source.includes("createElement('" + tag + "'"), 'Missing shared screen ' + tag);
    }
    assert.doesNotMatch(source, /createElement\('c-kvell-(?:history|month-days)'/, 'Open History through Setup and Calendar through the year screen');
}
checkScreens(host);
for(const name of screens)
    assert.throws(()=>checkScreens(host.replace("createElement('c-kvell-"+name+"'", "createElement('c-local'")));

// The WASM slots are mapped in calendar.ts. Another date conversion can drift on Saturdays.
function calendarSlots(source) {
    assert.doesNotMatch(source,/\b(?:week|day|index|d|i|w)\s*[*%/]\s*5\b/, 'Use the department calendar for season slots');
}
for (const file of ['staffing.ts','shared.ts','futureWork.ts','seasonalLeave.ts']) calendarSlots(read(root+file));
for (const sample of ['week * 5 + day', 'i%5', 'Math.floor(day / 5)']) assert.throws(()=>calendarSlots(sample));
