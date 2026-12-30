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

function frameControls(markup) {
    assert.equal((markup.match(/aria-label=\{barDates.group\}/g) ?? []).length, 2, 'One period group per breakpoint');
    for (const group of markup.matchAll(/<span class="([^"]+)" role="group" aria-label=\{barDates.group\}>/g))
        assert.equal(group[1], 'date-nav kv-frame-date', 'Use the shared period control');
    assert.doesNotMatch(markup, /menu-caption|data-week=|data-nav="(?:next|previous)"[^>]*style=/);
    assert.match(markup, /queue-week=\{department.queueWeek\}/);
    assert.match(markup, /class="kv-actions bar-actions kv-queue-actions"/);
}
function staffSurface(source) {
    assert.doesNotMatch(source, /class=["'][^"']*kv-staff-(row|label|value|summary)\b/, 'Use staffSummary for staffing rows');
}
function screenWords(source) {
    assert.doesNotMatch(source, /\b(?:Review duties|Duty coverage|Check duty coverage|duties to review)\b/i, 'Use concrete assignment language');
}
const frameMarkup = read('core/screens/lwc/kvellApp/kvellApp.html');
frameControls(frameMarkup);
assert.throws(()=>frameControls(frameMarkup.replace('kv-frame-date','local-date')));
assert.throws(()=>frameControls(frameMarkup+frameMarkup));
for (const file of readdirSync(root).filter(f=>f.endsWith('.ts'))) {
    const source=read(root+file);
    if(file!=='staffSummary.ts')staffSurface(source);
    screenWords(source);
}
assert.throws(()=>staffSurface('<div class="kv-staff-row">'));
assert.throws(()=>screenWords('Review duties'));
for (const name of ['kvellHome','kvellLeave','kvellToSend','kvellHistory','kvellSchoolYear']) {
    const path='core/screens/lwc/'+name+'/'+name;
    for (const ext of ['.ts','.html']) screenWords(read(path+ext));
}

const surfaceKinds = [...read('core/types/surfaces.d.ts').matchAll(/'([A-Za-z]+)'/g)].map(match=>match[1]);
assert.deepEqual(surfaceKinds,['PageSurface','RecordList','ObjectCard','OverlaySurface']);
function checkSurfaces(markup, file) {
    for (const [,attrs] of markup.matchAll(/<[a-z][\w-]*\s+([^>]+)>/g)) {
        const classes = attrs.match(/(?:^|\s)class\s*=\s*["']([^"']+)["']/)?.[1].split(/\s+/) ?? [];
        const surface = attrs.match(/(?:^|\s)data-surface\s*=\s*["']([^"']+)["']/)?.[1];
        if (classes.includes('kv-daily-block') || classes.includes('year')) assert.equal(surface,'ObjectCard',file);
        if (!classes.includes('kv-card') && !surface) continue;
        assert(surfaceKinds.includes(surface),file+' requires a shared surface');
        if (classes.includes('kv-dialog')) assert.equal(surface,'OverlaySurface',file);
        if (classes.some(name=>['list','kv-records','views-card','week'].includes(name))) assert.equal(surface,'RecordList',file);
        assert.doesNotMatch(attrs,/\bstyle\s*=/,file);
    }
}
const inventory = {};
const surfaceRoot='core/screens/lwc/';
for(const name of readdirSync(surfaceRoot)){
    const file=surfaceRoot+name+'/'+name+'.html';
    if(!readdirSync(surfaceRoot+name).includes(name+'.html')) continue;
    const template=read(file);
    checkSurfaces(template,file);
    const kinds=[...template.matchAll(/data-surface\s*=\s*["']([^"']+)["']/g)].map(m=>m[1]);
    if(kinds.length)inventory[name]=kinds;
    const controller=surfaceRoot+name+'/'+name+'.ts';
    if(readdirSync(surfaceRoot+name).includes(name+'.ts')){
        const dynamic=read(controller).split('\n').filter(line=>/\bkv-card\b/.test(line)).length;
        if(dynamic)inventory[name+'Dynamic']=dynamic;
    }
}
assert.match(frameMarkup,/<nav [^>]*data-surface="PageSurface"[^>]*>\s*<c-kvell-board-tools[^>]*kv-queue-actions[^>]*>[\s\S]*?<\/nav>\s*<div lwc:if=\{slottedPage\} class="page">\s*<template lwc:if=\{department.queueWeek\}>\s*<c-kvell-home queue-week/);
for(const invalid of ['',' data-surface="LocalCard"',' data-surface="ObjectCard"',' data-surface="RecordList" style="background:white"'])
    assert.throws(()=>checkSurfaces('<section class="kv-card list"'+invalid+'>','probe'));
assert.deepEqual(inventory,JSON.parse(read('scripts/look/surfaces.json')),'Surface changes require design review');
assert.match(read(root+'staffing.ts'),/data-surface="\$\{surface\}"/);
function checkStaffLists(source) {
    assert.match(source,/data-surface="RecordList">'\+expand\('Full-day time off'/);
    for(const title of ["cap(campWords.teachers)+' by day'", "'Staffing'", "'Who is where this week'", "'Coverage · '+labelDay(d)", "'Shared shifts by time'"])
        assert(source.includes('records('+title+','),'Use RecordList for '+title);
}
const staffingSource=read(root+'staffing.ts');
checkStaffLists(staffingSource);
assert.throws(()=>checkStaffLists(staffingSource.replace("records('Staffing'","card('Staffing'")));
assert.throws(()=>checkSurfaces("<section class='kv-card list'>",'quote probe'));
assert.match(read(surfaceRoot+'kvellStyles/kvellStyles.css'),/:where\(\.kv-card\[data-surface="ObjectCard"\]\)\s*\{\s*box-shadow: var\(--kv-shadow-lift\)/);

function checkPageTitles(markup) {
    for (const tag of ['header', 'c-kvell-heading']) {
        const bar=markup.split('<'+tag+' ')[1]?.split('>')[0];
        assert(bar?.includes('data-title={titleKind}'), tag+' must use the shared title type');
    }
}
checkPageTitles(frameMarkup);
assert.throws(()=>checkPageTitles(frameMarkup.replace('data-title={titleKind}', 'data-title="daily"')));
assert.throws(()=>checkSurfaces('<div class="kv-daily-block" data-surface="RecordList">','daily block'));
