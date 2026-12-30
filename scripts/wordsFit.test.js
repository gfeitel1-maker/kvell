/**
 * Words fit in any font (SHOW-174, SHOW-175). A center's computers draw Kvell in their own fonts, some
 * wider than a Mac's, so these are laid out in Chrome with a wide one (Verdana where it exists) standing
 * in for them: a name never breaks inside a word, and the search box shows its words whole. The top bar's
 * actions and search hold still, laid out the same way (SHOW-740).
 *
 * On GitHub these run in the screen check's job (ci.yml), on its pinned machine with the pinned Chrome for
 * Testing (KVELL_CHROME), as the pictures do, never a Chrome that changes under them; the Jest job, which
 * has neither, leaves this file to it (jest.config.js). On a builder's computer they use its Chrome.
 */
/* global document, window */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { createElement } = require('lwc');
const KvellToSend = require('c/kvellToSend').default;
const KvellSearch = require('c/kvellSearch').default;
const KvellApp = require('c/kvellApp').default;
const KvellHeading = require('c/kvellHeading').default;
const { smallCenter, MONDAY } = require('../core/preview/testCenters');

const lwc = path.join(__dirname, '..', 'core/screens/lwc');
const CHROMES = [process.env.KVELL_CHROME, process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
const chrome = CHROMES.find((p) => p && fs.existsSync(p));
const LONG_NAME = 'Alexandria Montgomery-Fitzgeraldine Okoro'; // invented, 40 characters and more

const flush = () => new Promise((r) => setTimeout(r, 0));

/** A component's markup, made with these properties, after `act` (a click) has run. */
async function markupOf(tag, is, props, act = () => {}) {
    const el = createElement(tag, { is });
    Object.assign(el, props);
    document.body.appendChild(el);
    await flush();
    act(el);
    await flush();
    const html = el.shadowRoot.innerHTML;
    document.body.removeChild(el);
    return html;
}

/**
 * Lays the markup out in Chrome, window `width` wide, inside a box `box` px wide (the whole window when
 * none), with the shared styles and the component's own, in `font`; `probe` is a function's text run
 * on the shadow root, whose answer comes back. Chrome won't make its window narrower than 500px, so a
 * narrower phone is `frame`: the page drawn in a frame that wide, whose own width the styles' widths see.
 */
function layOut({ markup, component, width, box, probe, font = 'Verdana', frame }) {
    const css = [path.join(lwc, 'kvellStyles', 'kvellStyles.css'), path.join(lwc, component, `${component}.css`)]
        .map((f) => fs.readFileSync(f, 'utf8').replace("@import 'c/kvellStyles';", '')).join('\n');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-fit-'));
    const page = path.join(dir, 'fit.html');
    const drawn = `<!doctype html><html><head><meta charset="utf-8"><title>-</title></head><body style="margin:0"><div id="host" style="${box ? `width:${box}px` : ''}"></div><script>
        const root = document.getElementById('host').attachShadow({ mode: 'open' });
        root.innerHTML = '<style>:host, * { font-family: ${font} !important; } ' + ${JSON.stringify(css)} + '</style>' + ${JSON.stringify(markup)};
        parent.document.title = JSON.stringify((${probe})(root));
    </script></body></html>`;
    fs.writeFileSync(page, frame
        ? `<!doctype html><html><head><meta charset="utf-8"><title>-</title></head><body style="margin:0"><iframe style="width:${frame}px;height:900px;border:0" srcdoc="${drawn.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe></body></html>`
        : drawn);
    const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--user-data-dir=${path.join(dir, 'profile')}`,
        `--window-size=${width},900`, '--virtual-time-budget=2000', '--dump-dom', `file://${page}`];
    const run = spawnSync(chrome, args, { encoding: 'utf8', timeout: 30000 });
    fs.rmSync(dir, { recursive: true, force: true });
    const title = /<title>([^<]*)<\/title>/.exec(run.stdout ?? '');
    if (!title || title[1] === '-') throw new Error(`Chrome gave no answer: ${run.error?.message ?? run.stderr}`);
    return JSON.parse(title[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
}

// Missing evidence is never a pass: with no Chrome to lay it out, each test fails and says so.
const needChrome = () => expect([chrome ? 'Chrome found' : 'No Chrome: set CHROME_PATH to a Chrome or Chromium']).toEqual(['Chrome found']);

describe('SHOW-174 a name in To send never breaks inside a word', () => {
    async function toSendMarkup() {
        const data = smallCenter();
        const teacher = { id: 't-long', name: LONG_NAME, role: 'assistant', active: true, email: 'alexandria.montgomery-fitzgeraldine.okoro@example.invalid' };
        const message = {
            id: 'm-long', teacherId: 't-long', date: MONDAY, status: 'draft', kind: 'new', channel: 'email', subject: 'A change', body: 'Hi',
            kvellText: 'Hi', before: '[]', edited: true, changedSinceEdit: true, sentAt: null, sentBy: null, result: ''
        };
        const plain = { ...message, id: 'm-noa', teacherId: 't-noa', edited: false, changedSinceEdit: false };
        const short = { ...message, id: 'm-bo', teacherId: 't-bo' };
        return markupOf('c-kvell-to-send', KvellToSend, {
            data: {
                ...data,
                center: { ...data.center, channels: ['email', 'copy'], defaultChannel: 'email', timeZone: 'America/New_York' },
                teachers: [...data.teachers, teacher, { id: 't-noa', name: 'Noa Elmstead', role: 'lead', active: true, email: 'noa.elmstead@example.invalid' },
                    { id: 't-bo', name: 'Bo Ash', role: 'lead', active: true, email: 'bo@example.invalid' }],
                messages: [message, plain, short]
            },
            today: MONDAY
        });
    }

    // For each row: its words that were split over two lines, and whether its tag sits under its words or beside them.
    const PROBE = `(root) => root.querySelectorAll('.kv-row[data-id]').length ? [...root.querySelectorAll('.kv-row[data-id]')].map((row) => {
        const what = row.querySelector('.kv-row-what');
        const split = [];
        for (const el of what.querySelectorAll('b, span')) {
            const node = el.firstChild;
            if (!node || node.nodeType !== 3) continue;
            // A word, or the part of one up to a hyphen (a line may break after it, as it does in print).
            for (const m of node.data.matchAll(/[^\\s-]+-?/g)) {
                const r = document.createRange();
                r.setStart(node, m.index);
                r.setEnd(node, m.index + m[0].length);
                if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) split.push(m[0]);
            }
        }
        const tag = row.querySelector('.kv-tag');
        const place = !tag ? 'no tag' : tag.getBoundingClientRect().top >= what.getBoundingClientRect().bottom - 1 ? 'under' : 'beside';
        // The rule itself, in whatever font drew it: the tag is under exactly when the words' own width
        // (their longest line, unwrapped), the gap and the tag don't fit in the row.
        let rule = true;
        if (tag) {
            const free = what.cloneNode(true);
            free.style.cssText = 'position:absolute;visibility:hidden;width:max-content;flex:none';
            row.append(free);
            const style = getComputedStyle(row);
            const room = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const needs = free.getBoundingClientRect().width + parseFloat(style.columnGap) + tag.getBoundingClientRect().width;
            free.remove();
            rule = place === (needs > room + 0.5 ? 'under' : 'beside');
        }
        return { id: row.dataset.id, split, place, rule, inRow: row.scrollWidth <= row.clientWidth };
    }).sort((a, b) => a.id.localeCompare(b.id)) : 'no rows'`;

    test.each([320, 375])('SHOW-174 at %ipx tags follow measured space without breaking words', async (width) => {
        needChrome();
        const markup = await toSendMarkup();
        expect(markup).toContain(LONG_NAME);
        expect(markup).toContain('Changed since');
        const rows = layOut({ markup, component: 'kvellToSend', width, box: width - 16, probe: PROBE });
        if (width === 320) {
            const long = rows.find(row => row.id === 'm-long');
            expect(long.split.every(word => word.endsWith('@example.invalid'))).toBe(true);
        }
        expect(rows).toEqual([
            { id: 'm-bo', split: [], place: width === 320 ? 'under' : expect.stringMatching(/^(under|beside)$/), rule: true, inRow: true },
            { id: 'm-long', split: width === 320 ? expect.any(Array) : [], place: 'under', rule: true, inRow: true },
            { id: 'm-noa', split: [], place: 'no tag', rule: true, inRow: true }
        ]);
    }, 60000);

    // At 1440px with a message open, To send's list beside its side panel, rows about 500px wide: the long name
    // and email need the room in any ordinary font, so its tag goes under; a short one keeps its tag beside it.
    test('SHOW-174 at a middle width the tag goes under whenever the words need the room, and stays beside short ones', async () => {
        needChrome();
        const markup = await toSendMarkup();
        expect(layOut({ markup, component: 'kvellToSend', width: 1440, box: 560, probe: PROBE })).toEqual([
            { id: 'm-bo', split: [], place: 'beside', rule: true, inRow: true },
            { id: 'm-long', split: [], place: 'under', rule: true, inRow: true },
            { id: 'm-noa', split: [], place: 'no tag', rule: true, inRow: true }
        ]);
    }, 60000);

    test('SHOW-174 with room, the tag stays beside the name', async () => {
        needChrome();
        const markup = await toSendMarkup();
        expect(layOut({ markup, component: 'kvellToSend', width: 1900, box: 1900, probe: PROBE })).toEqual([
            { id: 'm-bo', split: [], place: 'beside', rule: true, inRow: true },
            { id: 'm-long', split: [], place: 'beside', rule: true, inRow: true },
            { id: 'm-noa', split: [], place: 'no tag', rule: true, inRow: true }
        ]);
    }, 60000);
});

// D173: on a phone Kvell's logo heads the menu, never the top bar, which keeps its room for the title.
describe("SHOW-68 a phone's top bar keeps each screen's title whole", () => {
    /** The phone's top bar on each screen, as kvellApp draws it below 600px. */
    async function topBars() {
        window.matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} });
        const el = createElement('c-kvell-app', { is: KvellApp });
        Object.assign(el, { data: smallCenter(), today: MONDAY });
        document.body.appendChild(el);
        await flush();
        const bars = [];
        for (const screen of ['home', 'day', 'calendar', 'rooms', 'teachers', 'leave', 'tosend', 'setup']) {
            el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));
            await flush();
            bars.push(el.shadowRoot.querySelector('header.toolbar').outerHTML);
        }
        document.body.removeChild(el);
        delete window.matchMedia;
        return bars.join('');
    }

    // For each bar: its title, the parts of words split over two lines, whether Menu and the title share
    // one line (Undo is in the saved line under the bar, D194), and whether the bar holds everything without spilling.
    const PROBE = `(root) => [...root.querySelectorAll('header.toolbar')].map((bar) => {
        const title = bar.querySelector('.title');
        const node = title.firstChild;
        const split = [];
        for (const m of node.data.matchAll(/\\S+/g)) {
            const r = document.createRange();
            r.setStart(node, m.index);
            r.setEnd(node, m.index + m[0].length);
            if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) split.push(m[0]);
        }
        // Menu and the title on one line, as SHOW-68 lays them out: their middles level.
        const middle = (e) => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2); };
        const oneLine = new Set([bar.querySelector('.menu-button'), title].map(middle)).size === 1
            && title.getClientRects().length === 1 && Math.round(title.getBoundingClientRect().height) <= Math.ceil(parseFloat(getComputedStyle(title).lineHeight) || 30);
        return { title: node.data, split, oneLine, inBar: bar.scrollWidth <= bar.clientWidth };
    })`;

    const TITLES = ['This week', 'Coverage', 'Calendar', 'Rooms', 'Teachers', 'Time off', 'To send', 'Setup'];

    test.each([320, 375])('SHOW-68 at %ipx each title stays whole, on one line with Menu', async (width) => {
        needChrome();
        const markup = await topBars();
        expect(markup).not.toContain('c-kvell-logo');
        expect(layOut({ markup, component: 'kvellApp', width: 500, frame: width, probe: PROBE }))
            .toEqual(TITLES.map((title) => ({ title, split: [], oneLine: true, inBar: true })));
    }, 60000);
});

describe('SHOW-175 the search box shows its words whole', () => {
    // Whether the box's words overflow it, drawn as the box draws them: the placeholder's own size, in the
    // room the box really gives its text (a search box keeps some for its clear button). Its words are put
    // in as typed text at that size, and the box's text must not need more room than it shows.
    const PROBE = `(root) => {
        const input = root.querySelector('input');
        const hint = getComputedStyle(input, '::placeholder');
        const size = hint.fontSize;
        const ending = getComputedStyle(input).textOverflow;
        const placeholder = input.placeholder;
        input.style.fontSize = size;
        input.value = placeholder;
        return { placeholder, fits: input.scrollWidth <= input.clientWidth, size, ending };
    }`;

    // Boxes of 200px and more (the search box's own width), as the top bar's search (`card`, SHOW-740) and
    // the title row between 601 and 900px, which has room and keeps full size. These prove only those widths:
    // the bar's search can be narrower (it starts at 144px, kvellHeading.css), where the words end in "…".
    test.each([
        [1440, 222, 'drawn as the top bar\'s', { card: true }, '16px'],
        [1024, 222, 'drawn as the top bar\'s', { card: true }, '13.6px'],
        [1024, 202, 'drawn as the top bar\'s', { card: true }, '13.6px'],
        [1440, 322, 'drawn as the top bar\'s', { card: true }, '16px'],
        [800, 360, 'the title row', {}, '16px']
    ])('SHOW-175 at %ipx, in a box %ipx wide (%s), "Find teachers and rooms" fits whole', async (width, box, where, props, size) => {
        needChrome();
        const markup = await markupOf('c-kvell-search', KvellSearch, { teachers: [], rooms: [], ...props });
        // Arial, a common font wider than a Mac's, fits whole; Verdana, about the widest there is, may need
        // the last resort in the narrowest boxes: its words end in "…", never cut through a letter.
        expect(layOut({ markup, component: 'kvellSearch', width, box, probe: PROBE, font: 'Arial' })).toEqual({ placeholder: 'Find teachers and rooms', fits: true, size, ending: 'ellipsis' });
        expect(layOut({ markup, component: 'kvellSearch', width, box, probe: PROBE }).ending).toBe('ellipsis');
    }, 60000);

    test('SHOW-175 every screen\'s top bar draws its search as the bar\'s (card), so its words go a step smaller below 1180px', () => {
        const app = fs.readFileSync(path.join(lwc, 'kvellApp', 'kvellApp.html'), 'utf8');
        const head = app.slice(app.indexOf('class="screen-head"'));
        expect(head.slice(0, head.indexOf('>', head.indexOf('<c-kvell-heading')))).toMatch(/<c-kvell-heading bar (?![^>]*\bnarrow\b)/);
        expect(fs.readFileSync(path.join(lwc, 'kvellHeading', 'kvellHeading.html'), 'utf8')).toMatch(/<c-kvell-search [^>]*\bcard\b[^>]*narrow=\{narrow\}/);
    });
});

describe('SHOW-740 the top bar keeps one row when everything fits on one, and never runs past its edge', () => {
    const LONG = LONG_NAME;
    // What the frame puts in the bar, as each screen fills it: the way back, what the teacher is, the dates between their
    // arrows (Time off's on Absences only, D275), the main actions. The frame's own styles for them (kvellApp.css) are
    // drawn inline, as they measure.
    const SCREENS = {
        'Time off, Absences': { title: 'Time off', dates: 'Dec 1 to Jan 20', actions: ['Add request', 'Record absence'] },
        'Time off, New': { title: 'Time off', actions: ['Add request', 'Record absence'] },
        'To send': { title: 'To send', actions: ['Email messages', 'Write a message'] },
        'a teacher\'s week': { back: 'Teachers', title: 'Avery Brookfield', kind: 'Lead', dates: 'Dec 7 to 11, 2026', actions: ['Record absence', 'Assign cover'] },
        'a teacher\'s week, a 40-character name': { back: 'Teachers', title: LONG, kind: 'Lead', dates: 'Dec 7 to 11, 2026', actions: ['Record absence', 'Assign cover'] }
    };
    const LOCATIONS = { locations: [{ id: 'a', name: 'Riverside Early Learning Center' }, { id: 'b', name: 'Hillcrest' }], location: 'a' };
    const { fitBar } = require('c/kvellBar');

    const probe = (screen) => `(root) => {
        const S = ${JSON.stringify(screen)};
        const el = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
        const back = root.querySelector('slot[name=back]');
        if (S.back) back.replaceWith(el('<button class="kv-link kv-link_back">' + S.back + '</button>')); else back.remove();
        root.querySelector('slot[name=start]').remove();
        const middle = root.querySelector('.middle slot');
        if (S.dates) middle.replaceWith(el('<span style="display:inline-flex;align-items:center;gap:var(--kv-space-3)"><button class="kv-button kv-button_secondary" style="width:var(--kv-target-touch);height:var(--kv-target-touch);padding:0">&lt;</button>'
            + '<span style="padding:var(--kv-space-1) var(--kv-space-2);font-size:var(--kv-text-lg);font-weight:600;white-space:nowrap">' + S.dates + '</span>'
            + '<button class="kv-button kv-button_secondary" style="width:var(--kv-target-touch);height:var(--kv-target-touch);padding:0">&gt;</button></span>'));
        else middle.remove();
        root.querySelector('slot[name=actions]').replaceWith(el('<span class="kv-actions" style="flex-wrap:nowrap;white-space:nowrap">'
            + S.actions.map((a, i) => '<button class="kv-button' + (i ? ' kv-button_secondary' : '') + '">' + a + '</button>').join('') + '</span>'));
        root.querySelector('.search').style.height = '36px';
        const section = root.querySelector('section');
        const fit = (${fitBar.toString()})(section);
        const box = section.getBoundingClientRect();
        const style = getComputedStyle(section);
        const inner = [box.left + parseFloat(style.paddingLeft), box.right - parseFloat(style.paddingRight)];
        let past = 0;
        let who = '';
        for (const e of section.querySelectorAll('*')) {
            const r = e.getBoundingClientRect();
            const by = Math.max(r.right - inner[1], inner[0] - r.left);
            if (r.width && by > past) [past, who] = [by, e.tagName.toLowerCase() + '.' + e.className];
        }
        const actions = root.querySelector('.kv-actions').getBoundingClientRect();
        const search = root.querySelector('.search').getBoundingClientRect();
        const left = [...root.querySelector('.head-row').children].map((c) => c.getBoundingClientRect()).filter((r) => r.width);
        const h1 = root.querySelector('h1');
        return { who, fit, past: Math.round(past), height: Math.round(box.height), oneRow: Math.abs((actions.top + actions.bottom) - (search.top + search.bottom)) < 4,
            actionsTop: Math.round(actions.top), search: Math.round(search.width),
            nameOneLine: h1.getBoundingClientRect().height < 1.5 * parseFloat(getComputedStyle(h1).lineHeight),
            titleOneLine: left.every((r) => r.top < left[0].bottom - 2) && h1.getBoundingClientRect().height < 1.5 * parseFloat(getComputedStyle(h1).lineHeight) };
    }`;

    // The bar's width at each window: the window less the list of screens (220px) and the frame's margins (16px each side).
    const bar = async (width, screen, font, more = {}) => {
        const s = SCREENS[screen];
        const markup = await markupOf('c-kvell-heading', KvellHeading, { bar: true, heading: s.title, kind: s.kind ?? '', teachers: [], rooms: [], ...more });
        return layOut({ markup, component: 'kvellHeading', width, box: width - 252, probe: probe(s), font });
    };
    const WIDTHS = [1024, 1180, 1240, 1280, 1440];
    const CASES = WIDTHS.flatMap((w) => Object.keys(SCREENS).flatMap((s) => ['Arial', 'Verdana'].flatMap((f) => [[w, s, f, false], [w, s, f, true]])));

    test.each(CASES)('at %ipx, %s in %s (several locations: %s), nothing runs past the bar\'s edge', async (width, screen, font, several) => {
        needChrome();
        const r = await bar(width, screen, font, several ? LOCATIONS : {});
        // What runs past it, by how many pixels, if anything does.
        expect(r.past > 0 ? `${r.who} by ${r.past}px` : 'nothing').toBe('nothing');
        // One row whenever it chose one; the search never below its readable width on it.
        if (r.fit) expect([r.oneRow, r.titleOneLine, r.search >= 224]).toEqual([true, true, true]);
        // Narrower than 1180px the bar is as it was: nothing measured.
        if (width < 1180) expect(r.fit).toBe('');
    }, 60000);

    test.each([1240, 1280, 1440])('at %ipx Time off keeps its one row as Absences\' dates come: the actions and the search stay where they were', async (width) => {
        needChrome();
        const [before, after] = [await bar(width, 'Time off, New', 'Arial'), await bar(width, 'Time off, Absences', 'Arial')];
        expect([before.fit, after.fit, before.oneRow, after.oneRow]).toEqual(['line', 'line', true, true]);
        expect(after.actionsTop - before.actionsTop).toBeLessThanOrEqual(4); // the arrows stand a little taller than the buttons
        expect(after.height - before.height).toBeLessThanOrEqual(8);
    }, 60000);

    test.each([[1280, ''], [1440, 'line']])('at %ipx a teacher\'s week is no worse than before: one row only where it fits (%s), the name on one line, the search readable', async (width, fit) => {
        needChrome();
        const r = await bar(width, 'a teacher\'s week', 'Arial');
        expect([r.fit, r.titleOneLine, r.search >= 224]).toEqual([fit, true, true]);
    }, 60000);

    test.each(WIDTHS)('at %ipx a teacher\'s name that leaves the rest room keeps its one line; only a 40-character one may take two', async (width) => {
        needChrome();
        expect((await bar(width, 'a teacher\'s week', 'Arial')).nameOneLine).toBe(true);
        expect((await bar(width, 'a teacher\'s week', 'Verdana', LOCATIONS)).nameOneLine).toBe(true);
    }, 60000);

    test.each([1240, 1280, 1440])('at %ipx To send keeps one row with the search\'s words whole', async (width) => {
        needChrome();
        const r = await bar(width, 'To send', 'Arial');
        expect([r.fit, r.oneRow, r.search >= 224]).toEqual(['line', true, true]);
    }, 60000);
});

/**
 * One size, from one token (SHOW-764): a row of day marks laid out in Chrome in the fonts Kvell meets (Arial and
 * system-ui for the Mac's and Windows' own, Tahoma and Verdana for the wide ones, as on GitHub's Linux machine), on a
 * computer and in a phone's 375px. Every mark is the token's width, each day's name whole inside it, the gaps the
 * house's smallest. A board card's small marks share the card's width instead (kvellUsualRooms).
 */
describe('SHOW-764 every day mark is one size, from one token, whatever its day\'s name', () => {
    const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const markup = `<div class="day-marks">${DAYS.map((d, i) => `<button type="button" class="day-mark" aria-pressed="${i < 5}">${d}</button>`).join('')}</div>`
        + `<div class="card-days" style="width:180px">${['M', 'T', 'W', 'T', 'F'].map((d, i) => `<span class="day-mark day-mark_small${i % 2 ? '' : ' day-mark_filled'}">${d}</span>`).join('')}</div>`;
    const probe = `(root) => {
        const token = document.createElement('div');
        token.style.width = 'var(--kv-day-mark)';
        root.appendChild(token);
        const marks = [...root.querySelectorAll('.day-marks > .day-mark')];
        const rects = marks.map((m) => m.getBoundingClientRect());
        const small = [...root.querySelectorAll('.card-days > .day-mark')].map((m) => m.getBoundingClientRect().width);
        return {
            token: token.getBoundingClientRect().width,
            widths: rects.map((r) => Math.round(r.width * 100) / 100),
            whole: marks.filter((m) => m.scrollWidth > m.clientWidth).map((m) => m.textContent),
            gaps: rects.slice(1).map((r, i) => Math.round((r.left - rects[i].right) * 100) / 100),
            oneRow: rects.every((r) => Math.abs(r.top - rects[0].top) < 1),
            right: Math.round(rects[rects.length - 1].right),
            height: Math.round(rects[0].height),
            small: small.map((w) => Math.round(w * 100) / 100),
            cardWidth: Math.round(root.querySelector('.card-days').scrollWidth)
        };
    }`;
    const FONTS = ['Arial', 'system-ui', 'Tahoma', 'Verdana'];

    test.each(FONTS)('SHOW-764 on a computer in %s, every mark is the token\'s width with its name whole, the gaps 4px', (font) => {
        needChrome();
        const r = layOut({ markup, component: 'kvellUsualRooms', width: 1024, probe, font });
        expect(r.token).toBeGreaterThan(0);
        expect(r.widths).toEqual(DAYS.map(() => r.token));
        expect(r.whole).toEqual([]);
        expect(r.gaps).toEqual(DAYS.slice(1).map(() => 4));
        expect(r.oneRow).toBe(true);
        // A board card's small marks share its width equally and never widen it.
        expect(Math.max(...r.small) - Math.min(...r.small)).toBeLessThan(0.5);
        expect(r.cardWidth).toBe(180);
    }, 60000);

    test.each(FONTS)('SHOW-764 SHOW-71 on a 375px phone in %s, the same width, a thumb\'s height, and a week on one row', (font) => {
        needChrome();
        // The frame's margins (16px each side) and a card's padding (16px each side) leave 311px for the row.
        const r = layOut({ markup: `<div style="padding:32px">${markup}</div>`, component: 'kvellUsualRooms', width: 600, frame: 375, probe, font });
        expect(r.widths).toEqual(DAYS.map(() => r.token));
        expect(r.whole).toEqual([]);
        expect([r.oneRow, r.height >= 44, r.right <= 375 - 32]).toEqual([true, true, true]);
    }, 60000);
});

/**
 * One gap between fields side by side (SHOW-765): the house pair laid out in Chrome with the time and date fields' own
 * styles. Every pair's two columns are one width (--kv-pair-col), the token's gap apart, so the second field of every
 * pair in a form starts at the same place, never half the form across, and an error under the first never moves it;
 * a date with its year shows whole; in a narrow panel the two share the room. A teacher's block's Start and End
 * follow the block form's own columns instead (subgrid), End under What.
 */
describe('SHOW-765 two fields side by side are one gap apart, every pair alike, from one token', () => {
    const own = (c) => fs.readFileSync(path.join(lwc, c, `${c}.css`), 'utf8').replace("@import 'c/kvellStyles';", '').replace(/:host \{[^}]*\}/, '');
    const fieldCss = `<style>${own('kvellTimeField')}${own('kvellDateField')}</style>`;
    const time = (label, { value = '7:30 AM', error = '' } = {}) => `<div class="kv-field"><label>${label}</label><input class="kv-input time" value="${value}">${error ? `<span class="kv-error">${error}</span>` : ''}</div>`;
    const date = (label, value) => `<div class="kv-field date"><label>${label}</label><div class="field-box"><input class="kv-input" value="${value}"><button class="open"><span class="icon"></span></button></div></div>`;
    const number = (label) => `<div class="kv-field"><label>${label}</label><input class="kv-input" type="number" value="12"></div>`;
    const select = (label, option) => `<div class="kv-field"><label>${label}</label><select class="kv-select"><option>${option}</option></select></div>`;
    const form = (...pairs) => `${fieldCss}<div class="kv-form">${pairs.map((p) => `<div class="kv-pair">${p.join('')}</div>`).join('')}</div>`;
    const probe = `(root) => {
        const px = (v) => { const t = document.createElement('div'); t.style.width = v; root.appendChild(t); const w = t.getBoundingClientRect().width; t.remove(); return w; };
        const round = (n) => Math.round(n * 100) / 100;
        return { col: px('var(--kv-pair-col)'), gapToken: px('var(--kv-gap-fields)'), pairs: [...root.querySelectorAll('.kv-pair')].map((p) => {
            const [a, b] = [...p.children].map((c) => c.getBoundingClientRect());
            const boxes = [...p.querySelectorAll('input, select')];
            return { gap: round(b.left - a.right), second: round(b.left), widths: [round(a.width), round(b.width)],
                boxes: boxes.map((x) => round(x.getBoundingClientRect().width)), whole: boxes.every((x) => x.scrollWidth <= x.clientWidth),
                inside: Math.round(b.right) <= Math.round(p.getBoundingClientRect().right) };
        }) };
    }`;
    const FONTS = ['Arial', 'Verdana'];

    test.each(FONTS)('SHOW-765 in %s, a form of different pairs (times, a date with its year, numbers, a list): one column width, the gap, every second field at one place', (font) => {
        needChrome();
        const markup = form([time('Opens at (required)'), time('Closes at (required)', { value: '5:30 PM' })],
            [date('First day (required)', 'Wed, Sep 30, 2027'), date('Last day', 'Thu, Dec 30, 2027')],
            [number('Children (required)'), number('Display order')],
            [select('Age group (required)', 'Choose an age group'), time('Starts at (required)')]);
        const r = layOut({ markup, component: 'kvellTimeField', width: 1440, box: 1100, probe, font });
        expect([r.col, r.gapToken]).toEqual([192, 12]);
        for (const p of r.pairs) {
            expect([p.gap, p.widths, p.whole]).toEqual([12, [192, 192], true]);
            expect(p.second).toBe(r.pairs[0].second);
        }
        // Each box fills its column, a time's too, so the boxes sit the gap apart.
        expect(r.pairs.filter((p) => p.boxes.length === 2).map((p) => p.boxes)).toEqual(r.pairs.map(() => [192, 192]));
    }, 60000);

    test.each(FONTS)('SHOW-765 in %s, an error under the first field never moves the second', (font) => {
        needChrome();
        const without = layOut({ markup: form([time('Opens at (required)'), time('Closes at (required)')]), component: 'kvellTimeField', width: 1440, box: 1100, probe, font });
        const withError = layOut({ markup: form([time('Opens at (required)', { value: '25:99', error: 'Enter a time, like 7:30 AM. Opening must be before closing.' }), time('Closes at (required)')]),
            component: 'kvellTimeField', width: 1440, box: 1100, probe, font });
        expect(withError.pairs[0].second).toBe(without.pairs[0].second);
        expect(withError.pairs[0].widths).toEqual(without.pairs[0].widths);
    }, 60000);

    test.each(FONTS)('SHOW-765 in a 240px panel in %s, the two share the room, the gap kept, nothing past its edge', (font) => {
        needChrome();
        const r = layOut({ markup: form([time('Opens at (required)'), time('Closes at (required)')]), component: 'kvellTimeField', width: 1024, box: 240, probe, font });
        const [p] = r.pairs;
        expect([p.gap, p.inside, p.widths[0] === p.widths[1], p.widths[0] < r.col]).toEqual([12, true, true, true]);
    }, 60000);

    test('SHOW-765 a teacher\'s block\'s Start and End follow the block form\'s columns: End under What', () => {
        needChrome();
        const markup = `${fieldCss}<div class="kv-box" style="width:340px"><div class="form-fields">${select('Day', 'Monday')}${select('What', 'Room')}`
            + `<div class="kv-pair block-times">${time('Start', { value: '2:30 PM' })}${time('End', { value: '5:30 PM' })}</div></div></div>`;
        const r = layOut({ markup, component: 'kvellTeacherCard', width: 1440, probe: `(root) => {
            const left = (sel) => Math.round([...root.querySelectorAll(sel)].map((e) => e.getBoundingClientRect().left)[1]);
            return { what: left('.form-fields > .kv-field'), end: left('.block-times > .kv-field') };
        }` });
        expect(r.end).toBe(r.what);
    }, 60000);
});

// SHOW-71 / SHOW-644: the touch target is the whole control, including padding
// and borders. Native buttons and links have different default box sizing.
test.each([320, 375, 430, 599, 600])('plan actions align within each row at %ipx', async (frame) => {
    needChrome();
    const Home = require('c/kvellHome').default;
    const markup = await markupOf('c-kvell-home', Home, { data: smallCenter(), today: MONDAY }, el => {
        el.shadowRoot.querySelector('[data-panel="plan"] [aria-expanded]').click();
    });
    const probe = (root) => [...root.querySelectorAll('[data-panel="plan"] button, [data-panel="plan"] a')].map((el) => {
        const { height, top } = el.getBoundingClientRect();
        return { label: el.textContent.trim(), tag: el.localName, height, top };
    });
    const controls = layOut({ markup, component: 'kvellHome', width: frame, frame, probe });
    expect(controls.map(({ label, tag }) => [label, tag])).toEqual([['Share plan', 'button'], ['Print plan', 'button'], ['Email', 'a'], ['Text', 'a']]);
    const [share, print, email, text] = controls;
    expect(share.height).toBe(44);
    expect([print.top, print.height]).toEqual([share.top, share.height]);
    expect([email.top, email.height]).toEqual([text.top, text.height]);
    expect(email.top).toBeGreaterThanOrEqual(print.top + print.height);
    expect(email.height).toBeGreaterThanOrEqual(frame < 600 ? 44 : 24);
}, 60000);
