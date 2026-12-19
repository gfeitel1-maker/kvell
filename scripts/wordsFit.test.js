/**
 * Words fit in any font (SHOW-174, SHOW-175). A center's computers draw Kvell in their own fonts, some
 * wider than a Mac's, so these are laid out in Chrome with a wide one (Verdana where it exists) standing
 * in for them: a name never breaks inside a word, and the search box shows its words whole.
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

    test('SHOW-174 on a phone the tag goes under a long name rather than squeeze it, and no word breaks', async () => {
        needChrome();
        const markup = await toSendMarkup();
        expect(markup).toContain(LONG_NAME);
        expect(markup).toContain('Changed since');
        expect(layOut({ markup, component: 'kvellToSend', width: 375, box: 359, probe: PROBE })).toEqual([
            { id: 'm-bo', split: [], place: 'under', rule: true, inRow: true },
            { id: 'm-long', split: [], place: 'under', rule: true, inRow: true },
            { id: 'm-noa', split: [], place: 'no tag', rule: true, inRow: true }
        ]);
    }, 60000);

    // At 1024px, To send's list the width of the middle (D218: nothing in the side panel until a message is
    // chosen): the long name and email need the room in any ordinary font, so its tag goes under; a short one keeps its tag beside it.
    test('SHOW-174 at a middle width the tag goes under whenever the words need the room, and stays beside short ones', async () => {
        needChrome();
        const markup = await toSendMarkup();
        expect(layOut({ markup, component: 'kvellToSend', width: 1024, box: 760, probe: PROBE })).toEqual([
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

    const TITLES = ['Today', 'Coverage', 'Calendar', 'Rooms', 'Teachers', 'Time off', 'To send', 'Setup'];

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

    // The boxes Kvell has (the search box's own width): Coverage's bar, 280px at any width (222px, D193);
    // the other heading cards, Today's 260px and the rest 280px below 1180px (202px, 222px), then
    // their usual 380px (322px); and the title row between 601 and 900px, which has room and keeps full size.
    test.each([
        [1440, 222, 'Coverage\'s bar', { card: true }, '16px'],
        [1024, 222, 'Coverage\'s bar', { card: true }, '13.6px'],
        [1024, 202, 'a heading card', { card: true }, '13.6px'],
        [1024, 222, 'a heading card', { card: true }, '13.6px'],
        [1440, 322, 'a heading card', { card: true }, '16px'],
        [800, 360, 'the title row', {}, '16px']
    ])('SHOW-175 at %ipx, in a box %ipx wide (%s), "Find teachers and rooms" fits whole', async (width, box, where, props, size) => {
        needChrome();
        const markup = await markupOf('c-kvell-search', KvellSearch, { teachers: [], rooms: [], ...props });
        // Arial, a common font wider than a Mac's, fits whole; Verdana, about the widest there is, may need
        // the last resort in the narrowest boxes: its words end in "…", never cut through a letter.
        expect(layOut({ markup, component: 'kvellSearch', width, box, probe: PROBE, font: 'Arial' })).toEqual({ placeholder: 'Find teachers and rooms', fits: true, size, ending: 'ellipsis' });
        expect(layOut({ markup, component: 'kvellSearch', width, box, probe: PROBE }).ending).toBe('ellipsis');
    }, 60000);

    test('SHOW-175 Coverage\'s bar gives its search a heading card\'s box (D193), and every heading card says it is one', () => {
        const app = fs.readFileSync(path.join(lwc, 'kvellApp', 'kvellApp.html'), 'utf8');
        const head = app.slice(app.indexOf('class="screen-head"'));
        expect(head.slice(0, head.indexOf('>', head.indexOf('<c-kvell-heading')))).toMatch(/<c-kvell-heading bar (?![^>]*\bnarrow\b)/);
        expect(fs.readFileSync(path.join(lwc, 'kvellHeading', 'kvellHeading.html'), 'utf8')).toMatch(/<c-kvell-search [^>]*\bcard\b[^>]*narrow=\{narrow\}/);
    });
});
