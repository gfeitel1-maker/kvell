// What both passes over the preview share: the screen check's pictures (check.mjs) and its reading of a made-up
// department's words (words.mjs). The preview served from a folder, the helpers a screen's steps use, and the fixed day.
/* global URL */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ics': 'text/calendar', '.csv': 'text/csv', '.wasm': 'application/wasm' };

/** The preview, served from its folder; `built` serves /dist/ from another folder instead (another build of it). */
export const previewServer = (preview, built = null) => createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const other = built && /^[/\\]dist[/\\]/.test(path);
    const from = other ? built : preview;
    const file = join(from, other ? path.slice(6) : path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(from) || !existsSync(file)) {
        res.writeHead(404);
        res.end();
        return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
});

// Helpers every screen's steps can use. settle() waits for the page to stop changing.
export const PRELUDE = `const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = () => wait(500);
function sr(tag) { const e = deep(document, tag)[0]; if (!e) throw new Error('no ' + tag); return e.shadowRoot; }
// A screen by its key, not its name, which a department's sheet may say otherwise.
const KEYS = { 'This week': 'home', Coverage: 'day', Calendar: 'calendar', 'Time off': 'leave', 'To send': 'tosend', Rooms: 'rooms', Teachers: 'teachers', Setup: 'setup', 'People and access': 'people' };
function nav(name) { const b = sr('c-kvell-nav').querySelector('button[data-screen=' + KEYS[name] + ']'); if (!b) throw new Error('no ' + name + ' in the screens list'); b.click(); }
// What the page shows for a word of the sheet's (its own where the sheet has none), and for a made-up name of the example centers'.
function sheetSaid(key, own) { const w = deep(document, 'c-kvell-app')[0]?.data?.words ?? {}; return w[key] ?? (key.endsWith('s') && w[key.slice(0, -1)] ? w[key.slice(0, -1)] + 's' : own); }
function named(name) { return window.kvellNamed ? window.kvellNamed(name) : name; }
function view(key) { sr('c-kvell-app').querySelector('[data-view=' + key + ']').click(); }
async function openStaffRecord(person) {
    const directory = sr('c-kvell-teachers');
    const row = person instanceof RegExp ? [...directory.querySelectorAll('button.teacher')].find(b => person.test(b.textContent.trim())) : person;
    row.scrollIntoView({ block: 'center' });
    row.click();
    await settle();
    directory.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
    await settle();
}
function clickText(host, re) { const b = [...sr(host).querySelectorAll('button,[role=button],a')].find((x) => re.test(x.textContent.trim()) || re.test(x.getAttribute('aria-label') || '')); if (!b) throw new Error('no ' + re + ' in ' + host); b.click(); }
function blurAll() { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; if (e && e.blur) e.blur(); }`;

export const DAY = '2026-12-07';
// The same moment on every run: the preview's own day (Monday 7 December 2026) at 8:00 AM in New York,
// the clock running on from there as the page does.
export const FIXED_CLOCK = `(() => { const base = Date.UTC(2026, 11, 7, 13, 0, 0); const start = performance.now(); const Real = Date;
  class Fixed extends Real { constructor(...a) { if (a.length) super(...a); else super(base + (performance.now() - start)); } static now() { return base + (performance.now() - start); } }
  globalThis.Date = Fixed; })();`;

// Console errors known to be harmless: the preview's LWC engine is older than the compiler's, which LWC
// reports on every page (the screens work the same).
export const HARMLESS = [/LWC WARNING: current engine is v[\d.]+, but template was compiled with v[\d.]+/];
