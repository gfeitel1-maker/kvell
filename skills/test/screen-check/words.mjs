// The words check (step 4.6): the preview over a made-up department whose every word is nonsense (strange.mjs),
// opened screen by screen with the screen check's own steps, and everything each shows or has read out looked through
// for an early childhood word. It fails on any that words-left.json doesn't list, on a screen that didn't open, and
// on a listed word no longer found.
//
//   node skills/test/screen-check/words.mjs                    all of it (GitHub's CI runs this)
//   ... --only rooms,teachers                                   only the openings whose names start so
//   ... --all                                                   go on past an opening that fails, and list them
//
// Needs Google Chrome (or KVELL_CHROME); builds its own copy of the preview, under .screen-check/.
/* global process, console, setTimeout */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { startChrome, sleep, removeProfile } from '../../tools/browser.mjs';
import { SCREENS, PRINTS, PAPER } from './screens.mjs';
import { MORE, SHOWS, ALREADY_THERE, OPENED, NOT_OFFERED, NOT_OPENED } from './words-screens.mjs';
import { previewServer, PRELUDE, DAY, FIXED_CLOCK, HARMLESS } from './page.mjs';
import { buildStrange } from './strange.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
process.chdir(root);
const { EARLY } = createRequire(import.meta.url)('../../../scripts/lib/strangeSheet.js');
const outDir = join(root, '.screen-check', 'strange');
const args = process.argv.slice(2);
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 ? args[onlyAt + 1].split(',') : null;
const goOn = args.includes('--all');
const LEFT = JSON.parse(readFileSync(join(here, 'words-left.json'), 'utf8'));
const DEADLINE_MS = 12 * 60 * 1000; // within the GitHub job's 15, after its setup
// Screens a phone lays out its own way, so read there too.
const PHONE = ['today', 'coverage-day', 'teachers-person', 'teacher-week', 'rooms', 'time-off', 'to-send', 'setup', 'calendar'];

// Everything the page shows or has read out, through every shadow root: text, what stands in for it, what is typed
// into a field, what a phone's stylesheet writes, and what a mail link would write. With each, the component it is in.
const READ = `const out = new Map(); const components = new Set();
    const said = (text, where) => { const t = String(text ?? '').replace(/\\s+/g, ' ').trim(); if (t) out.set(where + '\\u0000' + t, [where, t]); };
    // Whether it, or a component within it, has something to show: words, or a name read out.
    const says = (e) => e.textContent.trim() || [e, ...deep(e.shadowRoot ?? e, '*')].some((x) => x.shadowRoot?.textContent.trim() || x.getAttribute('aria-label'));
    const walk = (node, where) => {
        if (node.nodeType === 3) return said(node.textContent, where);
        if (node.nodeType !== 1 || /^(STYLE|SCRIPT)$/.test(node.nodeName)) return;
        const tag = node.localName;
        if (tag.startsWith('c-kvell-')) { where = tag; if (node.shadowRoot && says(node)) components.add(tag); }
        for (const a of ['aria-label', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'placeholder', 'title', 'alt', 'data-label', 'label']) said(node.getAttribute(a), where);
        if ((tag === 'input' && !['checkbox', 'radio', 'hidden', 'file'].includes(node.type)) || tag === 'textarea') said(node.value, where);
        if (tag === 'a' && /^(mailto|sms):/.test(node.getAttribute('href') ?? '')) said(decodeURIComponent(node.getAttribute('href')), where);
        for (const pseudo of ['::before', '::after']) { const c = getComputedStyle(node, pseudo).content; if (/^".*[A-Za-z].*"$/.test(c)) said(c.slice(1, -1), where); }
        if (node.shadowRoot) for (const child of node.shadowRoot.childNodes) walk(child, where);
        for (const child of node.childNodes) walk(child, where);
    };
    walk(document.body, 'page'); said(document.title, 'page');
    return { texts: [...out.values()], components: [...components],
        popups: deep(document, '[aria-modal=true], dialog[open], [role=dialog]').filter((e) => e.getBoundingClientRect().height > 0).length };`;

// Every closed section opened, so what it holds is read too.
const UNFOLD = `for (let i = 0; i < 3; i++) { const shut = deep(document, '[data-fold][aria-expanded=false], [data-action=toggle-group][aria-expanded=false]'); if (!shut.length) break; for (const b of shut) b.click(); await settle(); }`;

const server = previewServer(join(root, 'core', 'preview'), outDir);
const found = new Map(); // "where\u0000text" -> the openings it was found in
const components = new Set();
const problems = [];
const pageErrors = [];
const counts = { screens: 0, popups: 0, prints: 0 };
const used = new Set();
let browser = null;
const profile = join(tmpdir(), `kvell-words-check-${process.pid}`);
const started = Date.now();
async function stop() {
    server.close();
    const left = browser ? await browser.close().catch((e) => e.message) : '';
    browser = null;
    removeProfile(profile);
    if (left) console.error(left);
}
const deadline = setTimeout(async () => {
    console.log(`Words check could not finish: it took longer than ${DEADLINE_MS / 60000} minutes.`);
    await stop();
    process.exit(1);
}, DEADLINE_MS);
deadline.unref();

// Whether an opening's selector (words-screens.mjs, SHOWS) is on the screen, to be seen and with something in it.
const SHOWING = `window.__drawn = (e) => e.getClientRects().length > 0 || [...(e.shadowRoot ?? e).children].some(window.__drawn);
    window.__showing = (sel) => { const at = sel.indexOf(' >> '); const found = at < 0 ? deep(document, sel)
        : deep(document, sel.slice(0, at)).flatMap((host) => deep(host.shadowRoot ?? host, sel.slice(at + 4)));
    return found.some((e) => window.__drawn(e) && (/^(INPUT|SELECT|TEXTAREA)$/.test(e.nodeName)
        || [e, ...deep(e.shadowRoot ?? e, '*')].some((x) => (x.shadowRoot ?? x).textContent.trim() || x.getAttribute('aria-label')))); };`;

/** Each early childhood word in a text, those words-left.json lets stand there taken out first. */
function leftIn(opening, where, text) {
    let rest = text;
    for (const [i, { says, in: places, openings }] of LEFT.entries()) {
        if (!places.includes(where) || (openings && !openings.includes(opening))) continue;
        // A listed word ends where it ends: "Former teacher" lets no "Former teachers" stand.
        const at = new RegExp(`(?<![A-Za-z])(?:${says})(?![A-Za-z])`, 'g');
        if (at.test(rest)) {
            used.add(`${i} ${where}`);
            used.add(`${i} @${opening}`);
            rest = rest.replace(at, ' ');
        }
    }
    return rest.match(new RegExp(EARLY.source, 'gi'));
}

function keep(name, read) {
    for (const c of read.components) components.add(c);
    for (const [where, text] of read.texts) {
        const words = leftIn(name.slice(name.indexOf(' ') + 1), where, text);
        if (!words) continue;
        const key = `${where}\u0000${text}`;
        if (!found.has(key)) found.set(key, { where, text, words, openings: new Set() });
        found.get(key).openings.add(name);
    }
}

try {
    mkdirSync(outDir, { recursive: true });
    await buildStrange(outDir);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}/`;
    browser = await startChrome({ width: 1440, height: 900, port: 0, profile, prelude: PRELUDE, args: ['--hide-scrollbars'] });
    const { send, js, on } = browser;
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

    // Every screen at a computer's size, those a phone lays out otherwise at a phone's too, then every printed page.
    const openings = [];
    for (const s of [...SCREENS, ...MORE]) {
        if (NOT_OFFERED[s.name]) continue;
        const computer = !s.sizes || s.sizes.includes('1440');
        if (computer) openings.push({ ...s, size: '1440', steps: s.wide });
        if (!computer || (s.phone !== undefined && s.phone !== s.wide) || PHONE.includes(s.name) || MORE.includes(s)) openings.push({ ...s, size: '375', steps: s.phone ?? s.wide });
    }
    for (const p of PRINTS) openings.push({ ...p, size: PAPER.key, print: true });
    for (const o of openings.filter((x) => !only || only.some((n) => x.name.startsWith(n)))) {
        const name = `${o.size} ${o.name}`;
        const phone = o.size === '375';
        const errorsBefore = pageErrors.length;
        try {
            await send('Emulation.setEmulatedMedia', { media: 'screen', features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
            await send('Emulation.setDeviceMetricsOverride', { width: phone ? 375 : 1440, height: phone ? 812 : 900, deviceScaleFactor: 1, mobile: phone });
            await send('Emulation.setTouchEmulationEnabled', { enabled: phone });
            await send('Page.navigate', { url: `${base}?today=${DAY}${o.center ? `&center=${o.center}` : ''}${o.query ?? ''}` });
            const loaded = await js(`const up = () => deep(document, 'c-kvell-nav').length + deep(document, 'c-kvell-first-setup').length + deep(document, 'c-kvell-time-off-form').length + deep(document, 'c-kvell-school-year').length + deep(document, 'c-kvell-people').length > 0;
                for (let i = 0; i < 100 && !up(); i++) await wait(100); return up();`);
            if (!loaded) throw new Error("the preview didn't load");
            await sleep(100);
            const shows = [(o.print && SHOWS[`print ${o.name}`]) || SHOWS[o.name] || []].flat();
            if (!shows.length) throw new Error('words-screens.mjs, SHOWS, says nothing of what this opens');
            const missing = `${JSON.stringify(shows)}.filter((sel) => !window.__showing(sel))`;
            // What was missing as each click was made, the last kept.
            await js(`${SHOWING} window.__absent = null; const click = HTMLElement.prototype.click;
                HTMLElement.prototype.click = function () { if (this.dataset.action !== 'toggle-group') window.__absent = ${missing}; return click.call(this); };`);
            await js(o.steps);
            if (o.print) {
                await send('Emulation.setEmulatedMedia', { media: 'print' });
                await js('await settle();');
            }
            const first = await js(`blurAll(); ${READ}`);
            keep(name, first);
            const gone = await js(`return ${missing};`);
            if (gone.length) throw new Error(`it didn't open: no ${gone.join(', ')}`);
            const before = await js('return window.__absent;');
            if (before && !before.length && !ALREADY_THERE.includes(o.name)) throw new Error(`SHOWS names nothing the last click brings: ${shows.join(', ')} showed before it`);
            if (first.popups) counts.popups++;
            if (!o.print) {
                await js(UNFOLD);
                keep(name, await js(READ));
            }
            if (pageErrors.length > errorsBefore) throw new Error(`the page reported an error: ${pageErrors.slice(errorsBefore).join('; ')}`);
            counts[o.print ? 'prints' : 'screens']++;
        } catch (e) {
            const why = `${name}: ${e.message.split('\n')[0]}`;
            if (!goOn) throw new Error(why, { cause: e });
            problems.push(why);
        }
    }
} catch (e) {
    problems.push(`could not finish: ${e.message}`);
} finally {
    await stop();
}

// Every component that shows something was opened somewhere, or is listed with why not.
const templates = readdirSync(join(root, 'core/screens/lwc')).filter((n) => existsSync(join(root, 'core/screens/lwc', n, `${n}.html`)))
    .map((n) => `c-${n.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`)}`);
if (!only) {
    for (const tag of templates.filter((t) => !components.has(t) && !NOT_OPENED[t])) problems.push(`${tag} was never opened: open it in words-screens.mjs, or list it in NOT_OPENED with why`);
    for (const tag of Object.keys(NOT_OPENED).filter((t) => components.has(t))) problems.push(`${tag} is opened now: take it off NOT_OPENED`);
    for (const [i, { says, in: places }] of LEFT.entries()) for (const where of places) if (!used.has(`${i} ${where}`)) problems.push(`words-left.json: "${says}" is found no more in ${where}: take that off`);
    for (const [i, { says, openings = [] }] of LEFT.entries()) for (const o of openings) if (!used.has(`${i} @${o}`)) problems.push(`words-left.json: "${says}" is found no more in the opening ${o}: take that off`);
    for (const [kind, n] of Object.entries(OPENED)) if (counts[kind] !== n) problems.push(`${counts[kind]} ${kind} were opened, not the ${n} of words-screens.mjs, OPENED`);
}

const lines = [...found.values()].map((f) => `- ${f.where} [${f.words.join(', ')}] ${JSON.stringify(f.text)} (${[...f.openings].slice(0, 3).join('; ')}${f.openings.size > 3 ? `; and ${f.openings.size - 3} more` : ''})`).sort();
const summary = `Opened ${counts.screens} screens (${counts.popups} with a pop-up) and ${counts.prints} printed pages; ${templates.filter((t) => components.has(t)).length} of ${templates.length} components with something to show, ${Object.keys(NOT_OPENED).length} listed as not opened. ${Math.round((Date.now() - started) / 1000)}s.`;
const report = [
    lines.length || problems.length ? `Words check: ${lines.length} texts hold an early childhood word, ${problems.length} problems.` : 'Words check: no early childhood word but those words-left.json lists.',
    ...lines, ...problems.map((p) => `! ${p}`), summary
].join('\n');
writeFileSync(join(outDir, 'report.txt'), `${report}\n`);
console.log(report);
process.exitCode = lines.length || problems.length ? 1 : 0;
