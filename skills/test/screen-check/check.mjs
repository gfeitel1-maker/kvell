// The screen check (D164): takes a picture of each main screen of the preview (screens.mjs), at a computer's
// width and a phone's, and compares each with the approved one in approved/. Any that differ are listed, with
// a picture of the difference, and the check fails, so a person looks before the change merges.
//
//   node skills/test/screen-check/check.mjs            take and compare (mac-checks runs this)
//   node skills/test/screen-check/check.mjs --accept   take them and make them the approved pictures
//   ... --only today,rooms                              only the screens whose names start so
//
// Needs the preview built (npm run preview:build) and Google Chrome. One Chrome, one picture at a time.
/* global process, console, Buffer, URL */
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { startChrome, sleep } from '../../tools/browser.mjs';
import { SCREENS, SIZES } from './screens.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const preview = join(root, 'core', 'preview');
const approvedDir = join(here, 'approved');
const outDir = join(root, '.screen-check');
// A picture counts as changed when more than this many pixels differ by more than pixelmatch's
// colour threshold: small enough to catch a word or a 1px shift along an edge, large enough to let
// one anti-aliased pixel through.
const MAX_PIXELS = 20;
const COLOUR = 0.1;

const args = process.argv.slice(2);
const accept = args.includes('--accept');
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 ? args[onlyAt + 1].split(',') : null;

if (!existsSync(join(preview, 'dist', 'app.js'))) {
    console.log('The preview is not built: run npm run preview:build first.');
    process.exit(1);
}

// The preview, served from this folder on a free port.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ics': 'text/calendar', '.csv': 'text/csv' };
const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join(preview, path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(preview) || !existsSync(file)) {
        res.writeHead(404);
        res.end();
        return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
});
const freePort = () => new Promise((resolve) => {
    const s = netServer().listen(0, '127.0.0.1', () => {
        const { port } = s.address();
        s.close(() => resolve(port));
    });
});

// Helpers every screen's steps can use. settle() waits for the page to stop changing.
const PRELUDE = `const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = () => wait(500);
function sr(tag) { const e = deep(document, tag)[0]; if (!e) throw new Error('no ' + tag); return e.shadowRoot; }
function nav(name) { const b = [...sr('c-kvell-nav').querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(name)); if (!b) throw new Error('no ' + name + ' in the screens list'); b.click(); }
function view(key) { sr('c-kvell-app').querySelector('[data-view=' + key + ']').click(); }
function clickText(host, re) { const b = [...sr(host).querySelectorAll('button,[role=button],a')].find((x) => re.test(x.textContent.trim()) || re.test(x.getAttribute('aria-label') || '')); if (!b) throw new Error('no ' + re + ' in ' + host); b.click(); }
function blurAll() { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; if (e && e.blur) e.blur(); }`;

// The same moment on every run: the preview's own day (Monday 7 December 2026) at 8:00 AM in New York,
// the clock running on from there as the page does.
const FIXED_CLOCK = `(() => { const base = Date.UTC(2026, 11, 7, 13, 0, 0); const start = performance.now(); const Real = Date;
  class Fixed extends Real { constructor(...a) { if (a.length) super(...a); else super(base + (performance.now() - start)); } static now() { return base + (performance.now() - start); } }
  globalThis.Date = Fixed; })();`;

const started = Date.now();
const taken = [];
const changed = [];
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const profile = join(tmpdir(), `kvell-screen-check-${process.pid}`);
const browser = await startChrome({ width: 1440, height: 900, port: await freePort(), profile, prelude: PRELUDE,
    args: ['--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text'] });
const { send, js } = browser;
rmSync(join(outDir, 'current'), { recursive: true, force: true });
rmSync(join(outDir, 'diff'), { recursive: true, force: true });
mkdirSync(join(outDir, 'current'), { recursive: true });
mkdirSync(join(outDir, 'diff'), { recursive: true });
mkdirSync(approvedDir, { recursive: true });

/** A picture of the window, taken again until two in a row are the same (nothing still moving). */
async function still() {
    let last = null;
    for (let i = 0; i < 8; i++) {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        if (data === last) return Buffer.from(data, 'base64');
        last = data;
        await sleep(250);
    }
    throw new Error('the page never stopped changing');
}

function compare(name, png) {
    const file = join(approvedDir, `${name}.png`);
    if (!existsSync(file)) return 'new: no approved picture yet';
    const a = PNG.sync.read(readFileSync(file));
    const b = PNG.sync.read(png);
    if (a.width !== b.width || a.height !== b.height) return `a different size (${a.width}x${a.height} approved, ${b.width}x${b.height} now)`;
    const diff = new PNG({ width: a.width, height: a.height });
    const n = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: COLOUR });
    if (n <= MAX_PIXELS) return null;
    writeFileSync(join(outDir, 'diff', `${name}.png`), PNG.sync.write(diff));
    return `${n} pixels differ`;
}

let failed = null;
try {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: FIXED_CLOCK });
    await send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
    await send('Emulation.setLocaleOverride', { locale: 'en-US' });
    await send('Emulation.setEmulatedMedia', { media: 'screen', features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const size of SIZES) {
        await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.phone });
        await send('Emulation.setTouchEmulationEnabled', { enabled: size.phone });
        for (const screen of SCREENS.filter((s) => !only || only.some((o) => s.name.startsWith(o)))) {
            const steps = size.phone && screen.phone !== undefined ? screen.phone : screen.wide;
            await send('Page.navigate', { url: `${base}${screen.center ? `?center=${screen.center}` : ''}` });
            await js(`for (let i = 0; i < 100 && !deep(document, 'c-kvell-nav').length; i++) await wait(100); await wait(800);`);
            try {
                await js(steps);
            } catch (e) {
                throw new Error(`${size.key} ${screen.name}: ${e.message}`, { cause: e });
            }
            // What scrolls: a panel open over the page that scrolls by itself, or else the page.
            await js(`blurAll(); window.scrollTo(0, 0); await wait(300);
                const panel = deep(document, '.kv-panel-open').find((p) => p.scrollHeight > p.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(p).overflowY));
                window.__scroller = panel ? (y) => { panel.scrollTop = y; } : (y) => window.scrollTo(0, y);
                window.__room = panel ? panel.scrollHeight - panel.clientHeight : document.documentElement.scrollHeight - innerHeight;`);
            const room = await js(`return window.__room;`);
            // Short: the top only. Long: its top and bottom; very long: its middle too.
            const at = [['top', 0]];
            if (room > size.height * 1.5) at.push(['middle', Math.round(room / 2)]);
            if (room > size.height * 0.25) at.push(['bottom', room]);
            for (const [where, y] of at) {
                const name = `${size.key}-${screen.name}${at.length > 1 ? `-${where}` : ''}`;
                await js(`window.__scroller(${y}); await wait(300);`);
                const png = await still();
                writeFileSync(join(outDir, 'current', `${name}.png`), png);
                taken.push(name);
                const why = compare(name, png);
                if (why) changed.push(`${name}: ${why}`);
            }
        }
    }
} catch (e) {
    failed = e;
} finally {
    await browser.close();
    server.close();
}
const seconds = Math.round((Date.now() - started) / 1000);
if (failed) {
    console.log(`Screen check could not finish: ${failed.message}`);
    process.exit(1);
}
// An approved picture nobody takes any more is a change too (a screen or a scroll position went away).
const gone = only ? [] : readdirSync(approvedDir).filter((f) => f.endsWith('.png') && !taken.includes(f.slice(0, -4))).map((f) => f.slice(0, -4));
gone.forEach((g) => changed.push(`${g}: no longer taken`));

if (accept) {
    for (const name of taken) copyFileSync(join(outDir, 'current', `${name}.png`), join(approvedDir, `${name}.png`));
    for (const g of gone) rmSync(join(approvedDir, `${g}.png`));
    console.log(`Screen check: ${taken.length} pictures approved (${changed.length} of them new or changed), in ${seconds}s.`);
    console.log('Look at each changed one in skills/test/screen-check/approved/ before committing them.');
    process.exit(0);
}
const report = changed.length
    ? `Screen check: ${changed.length} of ${taken.length} pictures changed (${seconds}s).\n${changed.map((c) => `- ${c}`).join('\n')}\n\n` +
      'Now: .screen-check/current/ (the pictures from this run), .screen-check/diff/ (the differences, marked).\n' +
      'If every change is meant, run npm run screens:accept and commit the new pictures; otherwise fix the screen.\n'
    : `Screen check: all ${taken.length} pictures match the approved ones (${seconds}s).\n`;
writeFileSync(join(outDir, 'report.txt'), report);
console.log(report.trimEnd());
process.exit(changed.length ? 1 : 0);
