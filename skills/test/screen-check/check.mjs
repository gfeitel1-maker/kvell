// The screen check (D164): takes a picture of each main screen of the preview (screens.mjs) at each size,
// and compares each with the approved one in approved/. Any that differ are listed, with a picture of the
// difference, and the check fails, so a person looks before the change merges.
//
//   node skills/test/screen-check/check.mjs            take and compare (GitHub's CI runs this)
//   node skills/test/screen-check/check.mjs --accept   take them and make them the approved pictures
//   ... --only today,rooms                              only the screens whose names start so
//   ... --part 1/2                                    the first of two halves (GitHub runs both side by side)
//   ... --against <folder>                             compare with (or, with --accept, take into) that
//                                                      folder instead of approved/: a before-and-after on
//                                                      one computer (the skill, section 1)
//
// Needs the preview built (npm run preview:build) and Google Chrome (or KVELL_CHROME). One Chrome, one picture at a time.
/* global process, console, Buffer, URL, setTimeout */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname, extname, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { startChrome, sleep, removeProfile } from '../../tools/browser.mjs';
import { SCREENS, SIZES, LINE_UP, PRINTS, PAPER, PRINT_CLEAN } from './screens.mjs';
import { looksAfter, readPart, takes } from './parts.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const preview = join(root, 'core', 'preview');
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
const partAt = args.indexOf('--part');
const share = partAt >= 0 ? readPart(args[partAt + 1]) : { part: 1, of: 1 };
if (!share) {
    console.log('--part needs which part of how many: --part 1/2.');
    process.exit(1);
}
// The run gives up after this long, whatever is waiting: a half took about six minutes on GitHub, a whole run would take about eleven.
const DEADLINE_MS = (share.of > 1 ? 10 : 20) * 60 * 1000;
const againstAt = args.indexOf('--against');
const againstValue = againstAt >= 0 ? args[againstAt + 1] : null;
if (againstAt >= 0 && (!againstValue || againstValue.startsWith('--'))) {
    console.log('--against needs a folder: --against <a new, empty folder outside the repository>.');
    process.exit(1);
}
const approvedDir = againstAt >= 0 ? resolve(againstValue) : join(here, 'approved');
// A folder of its own holds the Chrome version it took its pictures with; any other folder with pictures
// in it is someone's, and the check never writes over or removes them.
if (againstAt >= 0 && existsSync(approvedDir) && !existsSync(join(approvedDir, 'chrome-version.txt')) &&
    readdirSync(approvedDir).some((f) => f.toLowerCase().endsWith('.png'))) {
    console.log(`${approvedDir} holds pictures the screen check didn't take, so it is left as it is. Use a new, empty folder.`);
    process.exit(1);
}

if (!existsSync(join(preview, 'dist', 'app.js'))) {
    console.log('The preview is not built: run npm run preview:build first.');
    process.exit(1);
}

// The preview, served from this folder on a free port.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ics': 'text/calendar', '.csv': 'text/csv', '.wasm': 'application/wasm' };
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

// Helpers every screen's steps can use. settle() waits for the page to stop changing.
const PRELUDE = `const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = () => wait(500);
function sr(tag) { const e = deep(document, tag)[0]; if (!e) throw new Error('no ' + tag); return e.shadowRoot; }
function nav(name) { const b = [...sr('c-kvell-nav').querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(name)); if (!b) throw new Error('no ' + name + ' in the screens list'); b.click(); }
function view(key) { sr('c-kvell-app').querySelector('[data-view=' + key + ']').click(); }
function clickText(host, re) { const b = [...sr(host).querySelectorAll('button,[role=button],a')].find((x) => re.test(x.textContent.trim()) || re.test(x.getAttribute('aria-label') || '')); if (!b) throw new Error('no ' + re + ' in ' + host); b.click(); }
function blurAll() { let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; if (e && e.blur) e.blur(); }`;

const DAY = '2026-12-07';
// The same moment on every run: the preview's own day (Monday 7 December 2026) at 8:00 AM in New York,
// the clock running on from there as the page does.
const FIXED_CLOCK = `(() => { const base = Date.UTC(2026, 11, 7, 13, 0, 0); const start = performance.now(); const Real = Date;
  class Fixed extends Real { constructor(...a) { if (a.length) super(...a); else super(base + (performance.now() - start)); } static now() { return base + (performance.now() - start); } }
  globalThis.Date = Fixed; })();`;

// Console errors known to be harmless: the preview's LWC engine is older than the compiler's, which LWC
// reports on every page (the screens work the same).
const HARMLESS = [/LWC WARNING: current engine is v[\d.]+, but template was compiled with v[\d.]+/];

// A header fixed over the top of the page, as Salesforce's is, with Kvell told how tall it is.
const hostHeader = (px) => `const bar = document.createElement('div');
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:${px}px;background:#dcd9d2;z-index:1000';
    document.body.prepend(bar); document.body.style.paddingTop = '${px}px';
    deep(document, 'c-kvell-app')[0].style.setProperty('--kv-host-top', '${px}px'); await wait(300);`;

const started = Date.now();
const taken = [];
const changed = [];
const pageErrors = [];
let browser = null;
const profile = join(tmpdir(), `kvell-screen-check-${process.pid}`);

/**
 * Stops Chrome and the server and removes Chrome's profile; safe to call twice. A cleanup that fails
 * never fails the check or hides its result: a profile left behind is only said.
 */
let stopped = false;
let interrupted = false;
async function stop() {
    if (stopped) return;
    stopped = true;
    server.close();
    let left = '';
    try {
        if (browser) left = await browser.close();
    } catch (e) {
        left = `Chrome didn't close cleanly (${e.message}).`;
    }
    left ||= removeProfile(profile);
    if (left) console.error(left);
}
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
        interrupted = true;
        console.log(`Screen check stopped (${signal}).`);
        await stop();
        process.exit(1);
    });
}
const deadline = setTimeout(async () => {
    console.log(`Screen check could not finish: it took longer than ${DEADLINE_MS / 60000} minutes.`);
    await stop();
    process.exit(1);
}, DEADLINE_MS);
deadline.unref();

/** A picture of the window, taken again until two in a row are the same (nothing still moving). */
async function still(send) {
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
let chromeVersion = '';
try {
    rmSync(join(outDir, 'current'), { recursive: true, force: true });
    rmSync(join(outDir, 'diff'), { recursive: true, force: true });
    mkdirSync(join(outDir, 'current'), { recursive: true });
    mkdirSync(join(outDir, 'diff'), { recursive: true });
    mkdirSync(approvedDir, { recursive: true });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}/`;
    browser = await startChrome({ width: 1440, height: 900, port: 0, profile, prelude: PRELUDE,
        args: ['--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text'] });
    const { send, js, on } = browser;
    chromeVersion = (await send('Browser.getVersion')).product;
    // An error in the page fails the check: a picture of a broken page is no picture of the screen.
    on('Runtime.exceptionThrown', (p) => pageErrors.push(p.exceptionDetails?.exception?.description?.split('\n')[0] ?? p.exceptionDetails?.text));
    on('Runtime.consoleAPICalled', (p) => {
        const text = p.args.map((a) => a.value ?? a.description ?? '').join(' ').split('\n')[0];
        if (p.type === 'error' && !HARMLESS.some((h) => h.test(text))) pageErrors.push(text);
    });
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: FIXED_CLOCK });
    await send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
    await send('Emulation.setLocaleOverride', { locale: 'en-US' });
    await send('Emulation.setEmulatedMedia', { media: 'screen', features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const size of SIZES) {
        await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: Boolean(size.phone) });
        await send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(size.phone) });
        const screens = SCREENS.filter((s) => (!size.only || size.only.includes(s.name)) && (!s.sizes || s.sizes.includes(size.key)) && takes(share, `${size.key}-${s.name}`) && (!only || only.some((o) => s.name.startsWith(o))));
        for (const screen of screens) {
            const where = `${size.key} ${screen.name}`;
            const steps = size.phone && screen.phone !== undefined ? screen.phone : screen.wide;
            const errorsBefore = pageErrors.length;
            // The preview's own day, fixed (D255): it would otherwise take the computer's date (the clock above is fixed too).
            await send('Page.navigate', { url: `${base}?today=${DAY}${screen.center ? `&center=${screen.center}` : ''}` });
            // Kvell's frame, or the first setup in its place (SETUP-180).
            const loaded = await js(`const up = () => deep(document, 'c-kvell-nav').length + deep(document, 'c-kvell-first-setup').length > 0;
                for (let i = 0; i < 100 && !up(); i++) await wait(100); return up();`);
            if (!loaded) throw new Error(`${where}: the preview didn't load`);
            await sleep(800);
            try {
                if (size.host) await js(hostHeader(size.host));
                await js(steps);
                await js(LINE_UP);
            } catch (e) {
                throw new Error(`${where}: ${e.message}`, { cause: e });
            }
            // What scrolls: a panel open over the page that scrolls by itself; else an open window (a pop-up over the
            // page) whose content doesn't fit in its own frame, which scrolls inside itself, so its own end is
            // pictured, not the page behind it; else the page.
            await js(`blurAll(); window.scrollTo(0, 0); await wait(300);
                const scrolls = (e) => e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY);
                const roomOf = (e) => e.scrollHeight - e.clientHeight;
                const panel = deep(document, '.kv-panel-open').find(scrolls);
                const inWindow = panel ? null : deep(document, '[aria-modal=true]').flatMap((d) => [d, ...deep(d, '*')]).filter(scrolls).sort((a, b) => roomOf(b) - roomOf(a))[0];
                const box = panel ?? inWindow;
                window.__scroller = box ? (y) => { box.scrollTop = y; } : (y) => window.scrollTo(0, y);
                window.__reached = box ? () => box.scrollTop : () => window.scrollY;
                window.__room = box ? roomOf(box) : document.documentElement.scrollHeight - innerHeight;`);
            const room = await js(`return window.__room;`);
            const top = size.phone && screen.phoneTop ? Math.min(room, await js(screen.phoneTop)) : 0;
            // Short: the top only. Longer than the window by any of it (past a few pixels of rounding): its top and
            // bottom, so nothing at a page's end goes unpictured; very long: its middle too. Each is taken where the
            // scroll actually reached; one that reached where another already did, or that shows exactly what
            // another shows (a page whose content stays put while it scrolls), is not taken twice.
            const wanted = [['top', top]];
            if (room - top > size.height * 1.5) wanted.push(['middle', Math.round((top + room) / 2)]);
            if (room - top > 4) wanted.push(['bottom', room]);
            const shots = [];
            for (const [place, y] of wanted) {
                const reached = await js(`window.__scroller(${y}); await wait(300); return Math.round(window.__reached());`);
                if (shots.some((s) => Math.abs(s.reached - reached) <= 1)) continue;
                const png = await still(send);
                const pixels = PNG.sync.read(png).data;
                if (shots.some((s) => s.pixels.equals(pixels))) continue;
                shots.push({ place, reached, png, pixels });
            }
            for (const { place, png } of shots) {
                const name = `${size.key}-${screen.name}${shots.length > 1 ? `-${place}` : ''}`;
                writeFileSync(join(outDir, 'current', `${name}.png`), png);
                taken.push(name);
                const why = compare(name, png);
                if (why) changed.push(`${name}: ${why}`);
            }
            if (pageErrors.length > errorsBefore) throw new Error(`${where}: the page reported an error: ${pageErrors.slice(errorsBefore).join('; ')}`);
        }
    }
    // D248: the key screens and both plans on paper (screens.mjs, PRINTS): opened at a computer's size, then laid out in
    // print media at a Letter page's size inside its margins; the picture is the first page.
    const motion = [{ name: 'prefers-reduced-motion', value: 'reduce' }];
    for (const print of PRINTS.filter((p) => takes(share, `${PAPER.key}-${p.name}`) && (!only || only.some((o) => `print-${p.name}`.startsWith(o))))) {
        const where = `${PAPER.key} ${print.name}`;
        const errorsBefore = pageErrors.length;
        await send('Emulation.setEmulatedMedia', { media: 'screen', features: motion });
        await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setTouchEmulationEnabled', { enabled: false });
        await send('Page.navigate', { url: `${base}?today=${DAY}${print.center ? `&center=${print.center}` : ''}` });
        const loaded = await js(`for (let i = 0; i < 100 && !deep(document, 'c-kvell-nav').length; i++) await wait(100); return deep(document, 'c-kvell-nav').length > 0;`);
        if (!loaded) throw new Error(`${where}: the preview didn't load`);
        await sleep(800);
        try {
            await js(print.steps);
            await send('Emulation.setEmulatedMedia', { media: 'print', features: motion });
            await send('Emulation.setDeviceMetricsOverride', { width: PAPER.width, height: PAPER.height, deviceScaleFactor: 1, mobile: false });
            await js(`blurAll(); window.scrollTo(0, 0); await settle(); ${PRINT_CLEAN}`);
            // PRINT-1: what must be on paper is there, in words that show (never a list printed empty).
            if (print.text) await js(`const missing = ${JSON.stringify(print.text)}.filter((t) => !deep(document, '*').some((e) => !e.children.length && e.textContent.includes(t) && e.getBoundingClientRect().height > 0));
                if (missing.length) throw new Error('PRINT-1: not on paper: ' + missing.join(', '));`);
            // PRINT-6: a one-page summary ends with room to spare on the page, for a fuller day than this one.
            if (print.spare) await js(`const end = Math.max(0, ...deep(document, '.sheet').map((e) => e.getBoundingClientRect().bottom + scrollY));
                if (${PAPER.height} - end < ${print.spare}) throw new Error('PRINT-6: the summary ends ' + Math.round(${PAPER.height} - end) + 'px from the page\\'s foot, not ${print.spare}px or more');`);
        } catch (e) {
            throw new Error(`${where}: ${e.message}`, { cause: e });
        }
        const name = `${PAPER.key}-${print.name}`;
        const png = await still(send);
        writeFileSync(join(outDir, 'current', `${name}.png`), png);
        taken.push(name);
        const why = compare(name, png);
        if (why) changed.push(`${name}: ${why}`);
        // A real print, on Letter paper, for the pages it runs to (it ends the print, so it comes after the picture).
        if (print.pages) {
            const { data } = await send('Page.printToPDF', { paperWidth: 8.5, paperHeight: 11, printBackground: false, preferCSSPageSize: false });
            const pages = (Buffer.from(data, 'base64').toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
            if (pages !== print.pages) throw new Error(`${where}: printed on ${pages} Letter pages, not ${print.pages} (PRINT-6)`);
        }
        if (pageErrors.length > errorsBefore) throw new Error(`${where}: the page reported an error: ${pageErrors.slice(errorsBefore).join('; ')}`);
    }
} catch (e) {
    failed = e;
} finally {
    await stop();
}
// Stopped by a signal: its handler reports and exits; nothing more to say here.
if (interrupted) await new Promise(() => {});
const seconds = Math.round((Date.now() - started) / 1000);
// The Chrome the approved pictures were taken with, kept beside them: a new Chrome can draw a pixel differently.
const versionFile = join(approvedDir, 'chrome-version.txt');
const approvedWith = existsSync(versionFile) ? readFileSync(versionFile, 'utf8').trim() : '';
const browserLine = `Chrome: ${chromeVersion || 'not started'}.` +
    (chromeVersion && approvedWith && approvedWith !== chromeVersion ? ` The approved pictures were taken with ${approvedWith}: see "Moving to a newer Chrome" in the skill.` : '');
if (failed) {
    const report = `Screen check could not finish: ${failed.message}\n${browserLine}\n`;
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'report.txt'), report);
    console.log(report.trimEnd());
    process.exit(1);
}
// An approved picture nobody takes any more is a change too (a screen or a scroll position went away).
const gone = only ? [] : readdirSync(approvedDir).filter((f) => f.endsWith('.png') && !taken.includes(f.slice(0, -4))).map((f) => f.slice(0, -4)).filter((name) => looksAfter(share, name));
gone.forEach((g) => changed.push(`${g}: no longer taken`));

if (accept) {
    for (const name of taken) copyFileSync(join(outDir, 'current', `${name}.png`), join(approvedDir, `${name}.png`));
    for (const g of gone) rmSync(join(approvedDir, `${g}.png`));
    if (!only) writeFileSync(versionFile, `${chromeVersion}\n`);
    console.log(`Screen check: ${taken.length} pictures approved (${changed.length} of them new, changed or removed), in ${seconds}s.\n${browserLine}`);
    console.log(againstAt >= 0 ? `Taken into ${approvedDir}: compare with them using --against ${approvedDir}.` : 'Look at each changed one in skills/test/screen-check/approved/ before committing them.');
    process.exit(0);
}
const report = changed.length
    ? `Screen check: ${changed.length} of ${taken.length} pictures changed (${seconds}s).\n${changed.map((c) => `- ${c}`).join('\n')}\n\n` +
      'Now: .screen-check/current/ (the pictures from this run), .screen-check/diff/ (the differences, marked).\n' +
      'If every change is meant, accept them from GitHub\'s run (skills/test/screen-check, section 3); otherwise fix the screen.\n' +
      `${browserLine}\n`
    : `Screen check: all ${taken.length} pictures match the approved ones (${seconds}s).\n${browserLine}\n`;
writeFileSync(join(outDir, 'report.txt'), report);
console.log(report.trimEnd());
process.exit(changed.length ? 1 : 0);
