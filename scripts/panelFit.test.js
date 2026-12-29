/**
 * U1: the side panel holds what is in it (TEACH-4). jsdom has no layout, so the teacher editor is rendered
 * here (its real markup, the teacher's card (TEACH-662) laid flat inside Teachers' panel), then laid out with the real styles in a throwaway headless Chrome at 1440px (the
 * panel beside the list) and 1024px (the drawer). It fails when anything is wider than the 380px panel: a
 * cut-off Close or Remove, half a Role box, a card's missing right border.
 *
 * On GitHub this runs in the screen check's job (ci.yml), on its pinned machine with the pinned Chrome for
 * Testing (KVELL_CHROME), as the pictures do, never a Chrome that changes under it; the Jest job, which has
 * neither, leaves this file to it (jest.config.js). On a builder's computer it uses its Chrome.
 */
/* global document */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { createElement } = require('lwc');
const KvellTeachers = require('c/kvellTeachers').default;
const { smallCenter, MONDAY } = require('../core/preview/testCenters');

const lwc = path.join(__dirname, '..', 'core/screens/lwc');
const SHARED = path.join(lwc, 'kvellStyles', 'kvellStyles.css');

describe('the side panel holds its content (U1)', () => {
    const CHROMES = [process.env.KVELL_CHROME, process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
    const chrome = CHROMES.find((p) => p && fs.existsSync(p));
    const LONG_NAME = 'Alexandria Montgomery-Fitzgeraldine Okoro'; // 40 characters and more
    const LONG_ROOM = 'Sunflower Butterfly Garden Toddler Room 2';

    /** The teacher editor's markup, a 40-character name chosen, with a long room, a break and planning time. */
    async function editorMarkup() {
        const data = smallCenter();
        data.rooms = [...data.rooms, { id: 'r-long', name: LONG_ROOM, displayOrder: 3, active: true, childCount: 8, ageGroupIds: ['tod'] }];
        data.teachers = [...data.teachers, { id: 't-long', name: LONG_NAME, role: 'assistant', active: true, email: 'alexandria.montgomery@example.invalid' }];
        data.usualBlocks = [...data.usualBlocks,
            { id: 'l1', teacherId: 't-long', kind: 'room', roomId: 'r-long', weekday: 1, start: '07:30', end: '17:30' },
            { id: 'l2', teacherId: 't-long', kind: 'break', weekday: 1, start: '10:15', end: '10:45' },
            { id: 'l3', teacherId: 't-long', kind: 'planning', weekday: 1, start: '12:00', end: '13:00', note: 'Planning with the lead teacher of the room' }];
        const el = createElement('c-kvell-teachers', { is: KvellTeachers });
        el.data = data;
        el.today = MONDAY;
        document.body.appendChild(el);
        el.shadowRoot.querySelector('.kv-row[data-id="t-long"]').click();
        await Promise.resolve();
        el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
        await Promise.resolve();
        // The card is its own piece with its own shadow: lay its markup flat where it sits, so one style sheet reaches both.
        const card = el.shadowRoot.querySelector('c-kvell-teacher-card');
        const html = el.shadowRoot.innerHTML.replace(/(<c-kvell-teacher-card[^>]*>)(<\/c-kvell-teacher-card>)/, (all, open, close) => open + card.shadowRoot.innerHTML + close);
        document.body.removeChild(el);
        return html;
    }

    /** Lay the markup out in Chrome at one width; what overflows the panel, by tag, class and text. */
    function overflowAt(markup, width, height) {
        // The card's :host (display: contents) becomes its tag here, as the card is laid flat.
        const css = [SHARED, path.join(lwc, 'kvellTeachers', 'kvellTeachers.css'), path.join(lwc, 'kvellTeacherCard', 'kvellTeacherCard.css')]
            .map((f) => {
                const css = fs.readFileSync(f, 'utf8').replace("@import 'c/kvellStyles';", '');
                return f.includes('kvellTeacherCard') ? css.replace(/:host\b/g, 'c-kvell-teacher-card') : css;
            }).join('\n');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-panel-'));
        const page = path.join(dir, 'panel.html');
        fs.writeFileSync(page, `<!doctype html><html><head><meta charset="utf-8"><title>-</title></head><body style="margin:0"><div id="host"></div><script>
            const root = document.getElementById('host').attachShadow({ mode: 'open' });
            // A scrollbar that takes room, as on Windows (where centers run Kvell) and Linux, and a wide font
            // (Verdana where it exists) standing in for whatever font a center's computers use; a Mac hides both.
            // scrollbar-width: auto lets the 15px scrollbar through where Kvell asks for a thin one (Chrome ignores
            // ::-webkit-scrollbar beside scrollbar-width), so a Mac lays it out as Windows does.
            root.innerHTML = '<style>::-webkit-scrollbar { width: 15px; height: 15px; } :host, * { font-family: Verdana !important; scrollbar-width: auto !important; } ' + ${JSON.stringify(css)} + '</style>' + ${JSON.stringify(markup)};
            const panel = root.querySelector('.kv-panel');
            const edge = panel.getBoundingClientRect().right + 0.5;
            const out = [...panel.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().width && e.getBoundingClientRect().right > edge)
                .map((e) => e.tagName.toLowerCase() + '.' + e.className + ' "' + e.textContent.trim().slice(0, 30) + '"');
            if (panel.scrollWidth > panel.clientWidth) {
                out.unshift('panel scrolls sideways: ' + panel.scrollWidth + ' > ' + panel.clientWidth);
                // Name the widest things inside, so the cause shows in the failure.
                const inner = panel.getBoundingClientRect().left + panel.clientWidth + 0.5;
                for (const e of panel.querySelectorAll('*')) if (e.getBoundingClientRect().right > inner) out.push('wider: ' + e.tagName.toLowerCase() + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().width));
            }
            // The room the right column keeps for its own scrollbar (SHOW-167), beside the panel: none in the drawer.
            const side = panel.closest('.kv-side');
            const gutter = getComputedStyle(panel).position === 'fixed' ? 0 : side.offsetWidth - side.clientWidth;
            document.title = JSON.stringify({ width: Math.round(panel.getBoundingClientRect().width), gutter, out });
        </script></body></html>`);
        const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--user-data-dir=${path.join(dir, 'profile')}`,
            `--window-size=${width},${height}`, '--virtual-time-budget=2000', '--dump-dom', `file://${page}`];
        const run = spawnSync(chrome, args, { encoding: 'utf8', timeout: 30000 });
        fs.rmSync(dir, { recursive: true, force: true });
        const title = /<title>([^<]*)<\/title>/.exec(run.stdout ?? '');
        if (!title || title[1] === '-') throw new Error(`Chrome gave no answer: ${run.error?.message ?? run.stderr}`);
        return JSON.parse(title[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
    }

    test('TEACH-4 at 1440px and in the 1024px drawer, nothing in the teacher panel is wider than its 380px (at 1440, less the column\'s scrollbar)', async () => {
        // Missing evidence is never a pass: with no Chrome to lay it out, this fails and says so.
        expect([chrome ? 'Chrome found' : 'No Chrome: set CHROME_PATH to a Chrome or Chromium']).toEqual(['Chrome found']);
        const markup = await editorMarkup();
        expect(markup).toContain(LONG_NAME);
        expect(markup).toContain('Planning time');
        // At 1440 the panel is in the right column, which keeps its 15px scrollbar's room (SHOW-167): the panel is
        // the column's 380px less that, and the heading card above keeps its 380.
        expect(overflowAt(markup, 1440, 900)).toEqual({ width: 365, gutter: 15, out: [] });
        expect(overflowAt(markup, 1024, 768)).toEqual({ width: 380, gutter: 0, out: [] });
    }, 90000);
});
