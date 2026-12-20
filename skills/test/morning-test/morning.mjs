// The real-morning test (D94): a timed, counted walkthrough of a sick call at 6:40 AM, in the preview.
/* global process, Buffer, console, performance */
// Usage: node skills/test/morning-test/morning.mjs <outDir> [width] [height]
//   PORT=5310        where the preview is served (python3 -m http.server 5310 --directory core/preview)
//   DEBUG_PORT=9335  Chrome's remote-debugging port (pick a free one when other agents shoot too)
//   CENTERS=demo,small,split,large,messy   which example centers to run (default: all five)
//   AX=1             also write what a screen reader is told and anything cut off, per step
//
// For each center it opens the preview fresh, picks the teacher who calls in sick (scenario setup,
// not counted: the one whose absence leaves the most rooms short), then plays the admin with real
// mouse clicks and key presses: record the absence on Time off, open Today, assign covers until no
// room is short (choosing only by the facts the room's pop-up shows, never a Kvell suggestion: Kvell
// makes none, D23), review and send every drafted message in To send, and print the daily plan.
// It counts clicks, keystrokes, screens and seconds, writes down every moment the admin needed
// something the screen didn't say, saves a screenshot per step, and checks the end state against
// the coverage rules themselves. Nothing is saved anywhere: the preview forgets on reload.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { startChrome, sleep } from '../../tools/browser.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startEngine } from '../../../core/screens/lwc/kvellEngine/kvellEngine.js';
import { exampleCenter } from '../../../core/preview/centers/index.js';
import { LOCATIONS_KEY, exampleLocations } from '../../../core/preview/centers/locations.js';

const here = dirname(fileURLToPath(import.meta.url));
// The coverage rules themselves: the build every part ships (core/screens/staticresources/kvellRules.resource).
const rules = await startEngine(readFileSync(join(here, '..', '..', '..', 'core', 'screens', 'staticresources', 'kvellRules.resource')));
const planDay = (data, date) => rules.ask('planDay', data, date);
const out = process.argv[2] || join(here, '..', '..', '..', '.shots', 'morning');
const W = Number(process.argv[3] || 1440), H = Number(process.argv[4] || 900);
const PORT = process.env.PORT || '5310';
const DEBUG = process.env.DEBUG_PORT || '9335';
const CENTERS = (process.env.CENTERS || 'demo,small,split,large,messy').split(',');
const DAY = '2026-12-07'; // the preview's demo Monday
// Estimated human time (keystroke-level model, Card, Moran and Newell): point and click 1.3 s, a key
// 0.28 s, 1.35 s to think before each new screen or choice, 0.5 s to read each cover option passed.
const KLM = { click: 1.3, key: 0.28, think: 1.35, readOption: 0.5 };

mkdirSync(out, { recursive: true });

// ---------- the browser ----------
const profile = join(out, `.chrome-profile-${W}`);
let send, js, browser;
const PRELUDE = `const sr = (host) => deep(document, host)[0]?.shadowRoot;
const say = (e) => (e?.innerText || e?.textContent || '').replace(/\\s+/g, ' ').trim();
function navButton(name) { return [...sr('c-kvell-nav').querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(name)); }`;

// ---------- one run's counters ----------
let run;
function newRun(center) {
    return { center, route: process.env.ROUTE === 'today' ? 'today' : 'link', clicks: 0, keys: 0, thinks: 0, optionsRead: 0, screens: [], steps: [], gaps: [], phases: {}, waitedMs: 0, shot: 0, notes: [] };
}
async function settle(ms = 350) { run.waitedMs += ms; await sleep(ms); }
// The screen's title: in the title row below 900px, else in the top bar (SHOW-740) or Today's heading card (SHOW-630).
async function screen() { return js(`const row = say(sr('c-kvell-app')?.querySelector('h1.title')); return row || say(deep(document, '[data-heading-title]').find((h) => h.getClientRects().length));`); }
async function noteScreen() {
    const s = await screen();
    if (run.screens.at(-1) !== s) { run.screens.push(s); run.thinks++; }
    return s;
}
/** A real click: the element (found by `finder`, JS returning an element) is scrolled into view and pressed with the mouse. */
async function click(what, finder) {
    // What is really under the mouse there, through every shadow root: a person can't press a button that something covers.
    // Scrolled only when it is out of sight, as a person would, and measured after the scroll has finished.
    const box = await js(`const e = (()=>{ ${finder} })(); if (!e) return null; let r = e.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) { e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); await new Promise((ok) => setTimeout(ok, 250)); r = e.getBoundingClientRect(); } const x = r.left + r.width / 2, y = r.top + r.height / 2;
        let hit = document.elementFromPoint(x, y); while (hit && hit.shadowRoot) { const inner = hit.shadowRoot.elementFromPoint(x, y); if (!inner || inner === hit) break; hit = inner; }
        const mine = hit && (hit === e || e.contains(hit) || e.shadowRoot?.contains(hit));
        return { x, y, w: r.width, covered: mine ? '' : (hit ? hit.tagName.toLowerCase() + '.' + [...hit.classList].join('.') + ' ' + say(hit).slice(0, 40) : 'nothing') };`);
    if (!box) throw new Error(`could not find ${what}`);
    if (!box.w) throw new Error(`${what} is on the page but not visible`);
    if (box.covered) { const err = new Error(`${what} is covered by ${box.covered}`); err.covered = true; throw err; }
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
    run.clicks++;
    run.steps.push(`click: ${what}`);
    await settle();
    await noteScreen();
}
/** Typed one key at a time, as a person types. */
async function type(text) {
    for (const ch of text) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
        run.keys++;
        await sleep(30);
    }
    run.steps.push(`type: "${text}"`);
    await settle(250);
}
function gap(where, text) { run.gaps.push({ screen: where, text }); }
async function shot(name) {
    const t0 = performance.now();
    await capture(name);
    run.waitedMs += performance.now() - t0; // screenshots are the test's time, not the app's
}
async function capture(name) {
    run.shot++;
    const file = `${String(run.shot).padStart(2, '0')}-${name}`;
    await sleep(300);
    const { cssContentSize } = await send('Page.getLayoutMetrics');
    const h = Math.min(Math.ceil(cssContentSize.height), 4000);
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    const was = await js(`const y = scrollY; window.scrollTo(0, 0); return y;`); // the whole page from its top
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, run.center, `${file}.png`), Buffer.from(data, 'base64'));
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await js(`window.scrollTo(0, ${was})`);
    await sleep(500); // the grid measures itself again after the window size changes back
    if (process.env.AX) await ax(file);
}
// What a screen reader is told, and anything cut off (a box narrower than its content), as shoot.mjs does.
// Boxes hidden on purpose until focused (clip-path: inset(50%), like the grid's keyboard-only skip button) are left out.
async function ax(file) {
    const { nodes } = await send('Accessibility.getFullAXTree');
    const lines = nodes.filter((n) => !n.ignored && n.role && !['generic', 'none', 'StaticText', 'InlineTextBox', 'LineBreak'].includes(n.role.value))
        .map((n) => `${n.role.value}: ${(n.name?.value || '').replace(/\s+/g, ' ').slice(0, 140)}`);
    const cut = await js(`const out=[]; for (const e of deep(document,'*')) { const cs=getComputedStyle(e); if (!['hidden','clip','auto'].includes(cs.overflowX) || e.clientWidth===0 || e.classList.contains('sr') || cs.clipPath.startsWith('inset(50%') || e.closest('.kv-grid, .scroller, .kv-tabs, table')) continue; if (e.scrollWidth > e.clientWidth + 1) out.push((e.tagName.toLowerCase()+'.'+[...e.classList].join('.')+' "'+say(e).slice(0,50)+'" by '+(e.scrollWidth-e.clientWidth)+'px')); } return out.slice(0,30);`);
    if (cut.length) console.log(`CUT OFF on ${run.center}/${file}: ${cut.join('; ')}`);
    writeFileSync(join(out, run.center, `${file}.ax.txt`), `# Screen reader view\n${lines.join('\n')}\n\n# Cut off\n${cut.length ? cut.join('\n') : 'none'}\n`);
}
async function phase(name, body) {
    const t0 = performance.now(), c0 = run.clicks, k0 = run.keys, w0 = run.waitedMs, s0 = run.screens.length;
    await body();
    run.phases[name] = { seconds: +((performance.now() - t0) / 1000).toFixed(1), appSeconds: Math.max(0, +((performance.now() - t0 - (run.waitedMs - w0)) / 1000).toFixed(1)), clicks: run.clicks - c0, keys: run.keys - k0, newScreens: run.screens.length - s0 };
}

// ---------- the scenario ----------
/** Rooms with a stretch under on the day, by name, worked out by the coverage rules themselves. */
function roomsUnder(data) {
    const plan = planDay(data, DAY);
    return plan.rooms.filter((r) => r.under.length).map((r) => data.rooms.find((x) => x.id === r.roomId)?.name || r.roomId);
}
/** Scenario setup, not counted: the teacher working today whose whole-day absence leaves the most rooms short. */
function sickTeacher(data) {
    const plan = planDay(data, DAY);
    const before = new Set(roomsUnder(data));
    const absent = new Set(data.absences.filter((a) => a.date === DAY).map((a) => a.teacherId));
    let best = null;
    for (const t of plan.teachers) {
        const teacher = data.teachers.find((x) => x.id === t.teacherId);
        if (!teacher || absent.has(t.teacherId) || !t.segments.some((s) => s.place === 'room')) continue;
        const after = roomsUnder({ ...data, absences: [...data.absences, { id: 'scenario', teacherId: t.teacherId, date: DAY, start: null, end: null, reason: 'Sick' }] });
        const added = after.filter((r) => !before.has(r)).length;
        if (!best || added > best.added || (added === best.added && teacher.name < best.name)) best = { id: teacher.id, name: teacher.name, added };
    }
    return best;
}
/** The records the preview opens on: for the three locations, the first location's, as core/preview/app.js does. */
function openingData(center) {
    return center === LOCATIONS_KEY ? exampleLocations(DAY)[0].data : exampleCenter(center);
}
async function appData() { return JSON.parse(await js(`return JSON.stringify(deep(document,'c-kvell-app')[0].data)`)); }

/** Record the absence as the admin would after the call: Time off, Absences, Record absence. */
async function recordAbsence(teacher) {
    await click('Time off in the screens list', `return navButton('Time off')`);
    await shot('time-off');
    await click('the Absences tab', `return sr('c-kvell-leave').querySelector('[data-section=absences]')`);
    // Record absence is in the top bar (D218, SHOW-742).
    await click('Record absence', `return sr('c-kvell-app').querySelector('[data-bar=record]')`);
    // The teacher is chosen in the shared teacher picker (its own part of the page).
    await click('the Teacher field', `return sr('c-kvell-leave').querySelector('c-kvell-teacher-picker[data-combo=record]').shadowRoot.querySelector('input')`);
    // Type the name until the teacher is among a handful of matches, then choose them.
    let typed = '';
    for (const ch of teacher.name) {
        await type(ch); typed += ch;
        const n = await js(`return [...sr('c-kvell-leave').querySelector('c-kvell-teacher-picker[data-combo=record]').shadowRoot.querySelectorAll('[role=option]')].filter(o=>!o.closest('[hidden]')).length`);
        if (n <= 5 && typed.length >= 3) break;
    }
    await shot('teacher-typed');
    await click(`${teacher.name} in the list`, `return [...sr('c-kvell-leave').querySelector('c-kvell-teacher-picker[data-combo=record]').shadowRoot.querySelectorAll('[role=option]')].find(o=>o.textContent.trim()===${JSON.stringify(teacher.name)})`);
    const form = await js(`const l=sr('c-kvell-leave'); return { date: l.querySelector('c-kvell-date-field[data-field=date]')?.value, whole: l.querySelector('input[data-field=wholeDay]')?.checked, reasons: [...l.querySelectorAll('select[data-field=reason] option')].map(o=>o.textContent.trim()) }`);
    if (form.date !== DAY) gap('Time off', `The date was not today (${form.date}); the admin had to set it.`);
    if (!form.whole) gap('Time off', 'Whole day was not ticked by default.');
    // A native list: opening it is one click and choosing Sick another.
    const sick = form.reasons.find((r) => /sick|ill/i.test(r));
    if (sick) {
        await click('the Reason list', `return sr('c-kvell-leave').querySelector('select[data-field=reason]')`);
        // (No Escape to close the list: Escape closes the whole Record absence panel.)
        await js(`const s=sr('c-kvell-leave').querySelector('select[data-field=reason]'); s.value=[...s.options].find(o=>o.textContent.trim()===${JSON.stringify(sick)}).value; s.dispatchEvent(new Event('change',{bubbles:true}));`);
        run.clicks++; run.steps.push(`choose: ${sick}`);
    } else gap('Time off', `No reason fits a sick call; the center's reasons are: ${form.reasons.join(', ')}.`);
    await shot('absence-filled');
    await click('Save', `return sr('c-kvell-leave').querySelector('[data-action=save-absence]')`);
    await shot('absence-saved');
    const errors = await js(`return [...sr('c-kvell-leave').querySelectorAll('.kv-error')].map(say).filter(Boolean)`);
    if (errors.length) throw new Error(`absence not saved: ${errors.join('; ')}`);
    const saved = await js(`const l=sr('c-kvell-leave'); const way=[...l.querySelectorAll('button')].find(b=>/^Open .* (grid|Coverage)/i.test(say(b))); return { note: say(way?.parentElement), way: say(way) }`);
    run.notes.push(`After Save the screen said: "${saved.note}"`);
    if (!/under|short/i.test(saved.note)) gap('Time off', `After Save the screen says only "${saved.note.replace(saved.way, '').trim()}": not whether any room is now short, or which.`);
    if (/grid/i.test(saved.way)) gap('Time off', `The way on is labelled "${saved.way}", but the screen is called Coverage now (D89); "grid" appears nowhere in the screens list.`);
    return saved.way;
}

async function coverRooms(way) {
    // ROUTE=today goes by This week's rooms short; otherwise the admin follows the way on that Time off offered.
    if (!way || process.env.ROUTE === 'today') return coverFromToday();
    const wayOn = `return [...sr('c-kvell-leave').querySelectorAll('button')].find(b=>say(b)===${JSON.stringify(way)})`;
    try {
        await click(way, wayOn);
    } catch (e) {
        if (!e.covered) throw e;
        gap('Time off', `"${way}" is hidden under the Record absence panel, which stays open (empty) after Save at this width; the admin closes the panel first.`);
        await click('Close (the Record absence panel)', `return sr('c-kvell-leave').querySelector('[data-panel=record] [data-action=close-panel]')`);
        await click(way, wayOn);
    }
    await shot('coverage-after-absence');
    const seen = await js(`const vw=innerWidth; const all=deep(document,'button.seg[data-assign="true"]'); const segs=all.filter(b=>{const r=b.getBoundingClientRect(); return r.width>0 && r.left>=0 && r.right<=vw;}); return { visible: segs.length, all: all.length, below: segs.length ? segs[0].getBoundingClientRect().top > innerHeight : null }`);
    run.notes.push(`Coverage opened with ${seen.visible} of ${seen.all} short stretches in view.`);
    if (!seen.visible) {
        gap('Coverage', `No short stretch is in view when Coverage opens (${seen.all} are off to the side); a mouse user sees no "go to the rooms short" (that button shows only to the keyboard), so the admin goes back to Today.`);
        return coverFromToday();
    }
    if (seen.below) gap('Coverage', 'The first short stretch in view is below the fold; the admin scrolls down to find it.');
    // Partly under the board's sticky heads, the admin scrolls it into the middle first, as a person would.
    await click('the first short stretch in view', `const vw=innerWidth; const s=deep(document,'button.seg[data-assign="true"]').find(b=>{const r=b.getBoundingClientRect(); return r.width>0 && r.left>=0 && r.right<=vw;}); s?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); return s;`);
    return coverLoop();
}

async function coverFromToday() {
    await click('This week in the screens list', `return navButton('This week')`);
    await shot('today-after-absence');
    // This week lists the rooms short by name (SHOW-631, D236); choosing one opens its pop-up over This week (SHOW-70),
    // which closes after one cover.
    const listed = await js(`return [...sr('c-kvell-home').querySelectorAll('button.room.kv-mark-under')].map((b) => b.getAttribute('aria-label'))`);
    run.notes.push(`This week showed ${listed.length} room(s) short after the absence.`);
    if (!listed.length) return;
    await click('the first room short on This week', `return sr('c-kvell-home').querySelector('button.room.kv-mark-under')`);
    return coverLoop();
}

/** Search emptied, as a person does: Backspace once for each letter in it. */
async function clearSearch() {
    const typed = await js(`return sr('c-kvell-room-popup')?.querySelector('input.search')?.value.length ?? 0`);
    for (let i = 0; i < typed; i++) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        run.keys++;
    }
    if (typed) await settle(200);
}

/** The cards Search shows for what is typed: who, and the one fact said for the gap (D187). */
async function cards() {
    return js(`return [...sr('c-kvell-room-popup').querySelectorAll('button.card')].map(b=>({ id: b.dataset.teacherId, name: say(b.querySelector('.card-name')), facts: [...b.querySelectorAll('.card-fact')].map(say) }))`);
}

async function coverLoop() {
    for (let n = 0; n < 25 && run.covers.length < 25; n++) {
        const head = await js(`const p=sr('c-kvell-room-popup'); if(!p) return null; return say(p.querySelector('.popup-title'))+' · '+say(p.querySelector('.popup-sub'))`);
        if (!head) { gap('Coverage', "The room's pop-up did not open."); break; }
        if (n === 0 || n === 2) await shot(`room-popup-${n + 1}`);
        // Search shows nobody until something is typed (D187): with no name in mind, the admin types a
        // vowel at a time to see who there is (focus is in Search as the pop-up opens).
        const rows = [];
        for (const letter of 'aeiouy') {
            await clearSearch();
            await type(letter);
            for (const row of await cards()) if (!rows.some((r) => r.id === row.id)) rows.push(row);
        }
        rows.sort((a, b) => a.name.localeCompare(b.name));
        if (n === 0) gap('Coverage', `${head}: Search shows nobody until a name is typed, so with nobody in mind the admin types letter after letter to see who could go in.`);
        const pick = choose(rows);
        if (!pick) { gap('Coverage', `${head}: nobody found can go in without another problem.`); break; }
        run.optionsRead += pick.index + 1; run.thinks++;
        if (pick.why) gap('Coverage', `${head}: ${pick.why}`);
        if (pick.note) run.notes.push(`${head}: ${pick.note}`);
        // What the pop-up said before this cover, so its answer is told from an earlier one. Over This week the
        // pop-up closes on placing, and This week's saved line under the top bar says it (SHOW-70, D236).
        const popupLine = () => js(`const p=sr('c-kvell-room-popup'); return p ? say(p.querySelector('.preview-idle')) : say(sr('c-kvell-app').querySelector('[data-note=cover]'))`);
        const lineBefore = await popupLine();
        await clearSearch();
        await type(pick.row.name);
        await click(`${pick.row.name}'s card`, `return sr('c-kvell-room-popup').querySelector('button.card[data-teacher-id=${JSON.stringify(pick.row.id)}]')`);
        // What placing does, said before it is done (SHOW-208): its first line is the cover itself.
        const effects = (await js(`return [...sr('c-kvell-room-popup').querySelectorAll('.preview-line')].map(say)`)).slice(1);
        run.covers.push({ stretch: head, teacher: pick.row.name, facts: pick.row.facts.join('; '), effects: effects.join('; '), optionsShown: rows.length, position: pick.index + 1 });
        const gapsBefore = await js(`return [...(sr('c-kvell-room-popup')?.querySelectorAll('button.gap') ?? [])].map(g=>g.title).join(';')`);
        await click('the gap chosen', `return sr('c-kvell-room-popup').querySelector('button.gap[aria-pressed="true"]')`);
        // Someone whose break or planning time falls in the times they would cover is asked about first
        // (ACT-83): the admin skips it for the day, and the question is noted.
        const asked = await js(`return say(sr('c-kvell-room-popup')?.querySelector('[data-skip-ask] .preview-line')) || null`);
        if (asked) {
            run.thinks++;
            run.covers.at(-1).asked = asked;
            run.notes.push(`${head}: placing ${pick.row.name} asked "${asked}"; the admin chose Skip it.`);
            await click('Skip it', `return sr('c-kvell-room-popup').querySelector('[data-skip-ask] [data-action=skip-yes]')`);
        }
        // Only the pop-up, still open (on This week, its saved line once it closes), says what was saved: one sentence per piece of the gap the teacher
        // takes (D200: the grid and the frame's saved line don't say it). Waited for, as each save is
        // answered; the other two lines are only clues for the failure below.
        const pieces = Math.max(1, (/ · (.*)$/.exec(pick.row.facts[0] ?? '')?.[1].match(/\d{1,2}:\d{2} [AP]M to \d{1,2}:\d{2} [AP]M/g) ?? []).length);
        const covering = `${pick.row.name} is now covering`;
        const answered = (line) => line !== lineBefore && (line.split(covering).length - 1 >= pieces || /wasn't saved/.test(line));
        let line = '';
        for (let w = 0; w < 20 && !answered((line = await popupLine())); w++) await settle(100);
        const said = [line, await js(`return [say(sr('c-kvell-app').querySelector('[data-note=frame]')), say(sr('c-kvell-app').querySelector('.day-status'))].join(' | ')`)].join(' | ');
        run.covers.at(-1).said = said;
        // A click that saved nothing (or not all of it) is the test's fault until shown otherwise: stop
        // rather than count it as the app's.
        if (!answered(line) || /wasn't saved/.test(line)) throw new Error(`Placing ${pick.row.name} saved ${line.includes(covering) ? 'only in part' : 'nothing'} (${said})`);
        if (n === 0) await shot('after-first-cover');
        // The pop-up stays open and moves on to the room's next short time (D191): while the room has one,
        // the admin goes on here; once it has none, Close, back to the board and its way on.
        // The save's reload redraws the room's gaps (their times, and how many rows: a gap two short loses
        // one): wait for it, so no one is put on a gap already covered. Its names change on placing alone.
        for (let w = 0; w < 30 && (await js(`return [...(sr('c-kvell-room-popup')?.querySelectorAll('button.gap') ?? [])].map(g=>g.title).join(';')`)) === gapsBefore; w++) await settle(100);
        const more = await js(`const p=sr('c-kvell-room-popup'); return !!p && !!p.querySelector('button.gap')`);
        if (more) continue;
        // Over This week the pop-up closed on placing: the admin chooses the next room short there, if any.
        if (await js(`return !sr('c-kvell-room-popup') && !!sr('c-kvell-home')`)) {
            const nextRoom = `return sr('c-kvell-home').querySelector('button.room.kv-mark-under')`;
            if (!(await js(`return !!(${nextRoom.replace('return ', '')})`))) break;
            await click('the next room short on This week', nextRoom);
            continue;
        }
        if (await js(`return !!sr('c-kvell-room-popup')`)) await click('Close (the room is covered)', `return sr('c-kvell-room-popup').querySelector('[data-action=close]')`);
        const next = await js(`return !!sr('c-kvell-app').querySelector('[data-action=next-under]')`);
        if (!next) {
            const left = roomsUnder(await appData());
            if (left.length && run.covers.length < 25) {
                gap('Coverage', `After covering ${head.split(' · ')[0]}, the screen offers no way to the next short room, though ${left.length} still are (${left.join(', ')}); the admin goes back to Today.`);
                return coverFromToday();
            }
            break;
        }
        await click('Next room under', `return sr('c-kvell-app').querySelector('[data-action=next-under]')`);
    }
}
/**
 * The admin's choice, from the one fact each card says (R41): not absent, not already here, not
 * double-booked. Among those: someone free for the whole gap, then someone from a room with one to
 * spare, then someone free or spare for part of it, then someone not scheduled (who has to be phoned
 * and asked), then someone whose break or planning time it would take. Otherwise the one whose move leaves the fewest
 * short. Ties keep the cards' own (A to Z) order.
 */
function choose(found) {
    const usable = found.map((row, index) => ({ row, index })).filter(({ row }) => !row.facts.some((f) => /^Absent|^Already in|^Double-booked/.test(f)));
    const fact = ({ row }) => row.facts[0] ?? '';
    const part = (f) => f.includes(' · ');
    const whole = usable.find((o) => fact(o) === 'Free');
    if (whole) return whole;
    const spare = usable.find((o) => /^In /.test(fact(o)) && !part(fact(o)));
    if (spare) return spare;
    const partly = usable.find((o) => /^(Free|In )/.test(fact(o)) && part(fact(o)));
    if (partly) return { ...partly, why: `chose ${partly.row.name} (${fact(partly)}), who can give only part of the gap; the rest stays short.` };
    const called = usable.find((o) => /^Not scheduled|^Available/.test(fact(o)));
    if (called) return { ...called, why: `the only people free are not scheduled; chose ${called.row.name} (${fact(called)}), who has to be phoned and asked.` };
    // "On a break then", or "On <the center's word for planning> then" when it is planning time.
    const onBreak = usable.find((o) => /^On .+ then\b/.test(fact(o)));
    if (onBreak) return { ...onBreak, note: `chose ${onBreak.row.name} (${fact(onBreak)}), which takes that time from them.` };
    const harm = (o) => Number(/would be (\d+) short/.exec(fact(o))?.[1] ?? (/only lead/.test(fact(o)) ? 1 : 99));
    const least = [...usable].sort((a, b) => harm(a) - harm(b) || a.index - b.index)[0];
    return least ? { ...least, why: `everyone's move leaves another room short; chose ${least.row.name} (${fact(least)}).` } : null;
}

/** To send: open each draft, read it, send it (or copy it and mark it sent when it can't be emailed). */
async function sendMessages() {
    await click('To send in the screens list', `return navButton('To send')`);
    await shot('to-send');
    for (let n = 0; n < 40; n++) {
        const row = await js(`const r=sr('c-kvell-to-send'); const b=r.querySelector('[data-list=drafts] button.kv-row'); return b ? say(b) : null`);
        if (!row) break;
        await click(`the draft "${row.slice(0, 50)}"`, `return sr('c-kvell-to-send').querySelector('[data-list=drafts] button.kv-row')`);
        run.thinks++;
        if (n === 0) await shot('draft-open');
        const can = await js(`const r=sr('c-kvell-to-send'); const s=r.querySelector('[data-action=send]'); return { send: !!s && !s.disabled, copy: !!r.querySelector('[data-action=copy]'), problem: say(r.querySelector('[data-note=problem]')), hint: say(r.querySelector('#channel-hint')), title: say(r.querySelector('[data-panel-title]')) }`);
        const since = await js(`return !!sr('c-kvell-to-send').querySelector('[data-action=use-kvell]')`);
        if (since) {
            // The day changed after someone edited this text: the admin compares and picks one.
            run.thinks++;
            await click("Use Kvell's text", `return sr('c-kvell-to-send').querySelector('[data-action=use-kvell]')`);
        }
        if (can.send) {
            await click('Send', `return sr('c-kvell-to-send').querySelector('[data-action=send]')`);
        } else if (can.copy) {
            gap('To send', `${can.title}: can't be sent from Kvell (${can.problem || can.hint || 'no email channel'}); the admin copies the text and sends it another way, then marks it sent.`);
            await click('Copy the text', `return sr('c-kvell-to-send').querySelector('[data-action=copy]')`);
            await click('Mark as sent', `return sr('c-kvell-to-send').querySelector('[data-action=mark-sent]')`);
        } else {
            gap('To send', `${can.title}: Send is not available (${can.problem || can.hint}).`);
            await click("Don't send", `return sr('c-kvell-to-send').querySelector('[data-action=discard]')`);
            await click("Don't send it", `return sr('c-kvell-to-send').querySelector('[data-action=discard-yes]')`);
        }
        run.messages++;
        await settle(300);
    }
    await shot('to-send-done');
}

async function printPlan() {
    await js(`window.print = () => { window.kvellPrinted = (window.kvellPrinted || 0) + 1; }`);
    await click('This week in the screens list', `return navButton('This week')`);
    await click('Print the daily plan', `return sr('c-kvell-home').querySelector('[data-action=print]')`);
    await settle(800);
    run.printed = await js(`return window.kvellPrinted || 0`);
    await send('Emulation.setEmulatedMedia', { media: 'print' });
    await shot('print-plan');
    // What would come out of the printer, on Letter paper: saved as a PDF, its pages counted.
    const t0 = performance.now();
    const { data } = await send('Page.printToPDF', { paperWidth: 8.5, paperHeight: 11, printBackground: false });
    const pdf = Buffer.from(data, 'base64');
    writeFileSync(join(out, run.center, 'daily-plan.pdf'), pdf);
    run.printPages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    run.waitedMs += performance.now() - t0;
    await send('Emulation.setEmulatedMedia', { media: '' });
}

async function morning(center) {
    run = newRun(center); run.covers = []; run.messages = 0;
    mkdirSync(join(out, center), { recursive: true });
    const start = openingData(center);
    run.shortBefore = roomsUnder(start);
    run.sick = sickTeacher(start);
    if (!run.sick) { run.error = 'no teacher works in a room today'; return run; }
    await send('Page.navigate', { url: `http://localhost:${PORT}/?center=${center}&today=${DAY}` });
    await sleep(2500);
    await noteScreen();
    run.loadMs = await js(`return window.kvellPreviewLoadMs ?? null`);
    await shot('today-at-640');
    const t0 = performance.now();
    try {
        let way;
        await phase('record absence', async () => { way = await recordAbsence(run.sick); });
        run.shortAfterAbsence = roomsUnder(await appData());
        await phase('cover rooms', () => coverRooms(way));
        run.shortAfterCovers = roomsUnder(await appData());
        await phase('send messages', sendMessages);
        await phase('print plan', printPlan);
    } catch (e) {
        run.error = e.message; console.log('FAILED', center, e.message);
        await shot('failed').catch(() => {});
    }
    run.seconds = +((performance.now() - t0) / 1000).toFixed(1);
    run.appSeconds = Math.max(0, +((performance.now() - t0 - run.waitedMs) / 1000).toFixed(1));
    run.estimatedHumanSeconds = Math.round(run.clicks * KLM.click + run.keys * KLM.key + run.thinks * KLM.think + run.optionsRead * KLM.readOption);
    const end = await appData().catch(() => null);
    run.done = Boolean(end) && roomsUnder(end).length === 0 && !run.error;
    return run;
}

try {
    browser = await startChrome({ width: W, height: H, port: DEBUG, profile, prelude: PRELUDE });
    ({ send, js } = browser);
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    const results = [];
    for (const center of CENTERS) {
        const r = await morning(center);
        results.push(r);
        console.log(`\n== ${center}: ${r.done ? 'every room covered' : 'NOT FINISHED'}${r.error ? ` (${r.error})` : ''}`);
        console.log(`   sick: ${r.sick?.name}; short before the call: ${r.shortBefore.length}; after the absence: ${r.shortAfterAbsence?.length ?? '?'}; after covers: ${r.shortAfterCovers?.length ?? '?'}`);
        console.log(`   clicks ${r.clicks}, keys ${r.keys}, screens ${new Set(r.screens).size} (${r.screens.join(' > ')}), covers ${r.covers.length}, messages ${r.messages}, printed ${r.printed ?? 0} (${r.printPages ?? "?"} pages)`);
        console.log(`   seconds ${r.seconds} (the app's own share ${r.appSeconds}; opening took ${r.loadMs} ms), estimated for a person ${r.estimatedHumanSeconds}`);
        for (const [name, p] of Object.entries(r.phases)) console.log(`   - ${name}: ${p.clicks} clicks, ${p.keys} keys, ${p.seconds}s (app ${p.appSeconds}s)`);
        for (const c of r.covers) console.log(`   cover: ${c.stretch} <- ${c.teacher} [${c.facts}]${c.effects ? ` effects: ${c.effects}` : ''} (option ${c.position} of ${c.optionsShown})`);
        for (const g of r.gaps) console.log(`   GAP on ${g.screen}: ${g.text}`);
        for (const n of r.notes) console.log(`   note: ${n}`);
    }
    writeFileSync(join(out, `results-${process.env.ROUTE === 'today' ? 'today' : 'link'}-${W}.json`), JSON.stringify(results, null, 1));
} finally {
    await browser?.close();
}
