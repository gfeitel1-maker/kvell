/**
 * D248: Kvell on paper (docs/protocol/print.md). The print rules every screen takes, read from the style files;
 * the screen check (skills/test/screen-check) prints the key screens in a real browser and stops if anything that
 * only works on a screen shows, which a test in Jest's page can't lay out.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const lwc = (name) => read(`core/screens/lwc/${name}/${name}.css`);

/** The text of every `@media print { ... }` block in a style file, joined. */
function printRules(css) {
    const out = [];
    for (let at = css.indexOf('@media print'); at >= 0; at = css.indexOf('@media print', at + 1)) {
        let depth = 0;
        let i = css.indexOf('{', at);
        const start = i;
        for (; i < css.length; i++) {
            if (css[i] === '{') depth++;
            else if (css[i] === '}' && --depth === 0) break;
        }
        out.push(css.slice(start + 1, i));
    }
    return out.join('\n');
}

/** The declarations of the rule whose selector list holds `selector`, in a block of rules. */
function ruleFor(rules, selector) {
    for (const m of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').map((s) => s.trim());
        if (selectors.includes(selector)) return m[2];
    }
    return null;
}

const shared = printRules(lwc('kvellStyles'));
const frame = printRules(lwc('kvellApp'));

describe('PRINT-1 nothing that only works on a screen prints', () => {
    test('PRINT-1 every screen leaves off its buttons, tabs, filtering choices, links that only go on or back, side panel tools and pop-ups', () => {
        for (const selector of ['.kv-button', '.kv-tabs', '.kv-popover', '.kv-screen-only', '.kv-link_back', '.kv-panel-close', '.kv-side-actions', '.kv-card:has(> .kv-tabs:only-child)', "[role='radiogroup']", "[role='dialog'][aria-modal='true']"]) {
            expect([selector, ruleFor(shared, selector)]).toEqual([selector, expect.stringMatching(/display: none !important;/)]);
        }
        // A link is never hidden for being a link: one whose words are content prints.
        expect(ruleFor(shared, '.kv-link_forward')).toBeNull();
    });

    test('PRINT-1 a link whose words are content prints as plain words, in ink, with no arrow', () => {
        expect(ruleFor(shared, '.kv-link')).toMatch(/color: var\(--kv-ink\);[\s\S]*text-decoration: none;/);
        expect(ruleFor(shared, '.kv-link_forward::after')).toMatch(/content: none;/);
        expect(ruleFor(shared, '.kv-fold-head::after')).toMatch(/content: none;/);
        // Needs you's names (Teachers), Setup needs' rooms (Rooms) and the day's rooms (Coverage) are content, never kv-screen-only.
        const content = { kvellTeachers: 'data-id={n.id} onclick={choose}', kvellRooms: 'onclick={chooseRoom}', kvellDailyView: 'class="room-name kv-link' };
        for (const [name, marker] of Object.entries(content)) {
            const html = read(`core/screens/lwc/${name}/${name}.html`);
            const line = html.split('\n').find((l) => l.includes(marker));
            expect([name, Boolean(line), line?.includes('kv-screen-only')]).toEqual([name, true, false]);
        }
    });

    test('PRINT-1 the usual rooms\' bar of choices and History\'s chips are left off, what they chose printed as one line', () => {
        const board = printRules(lwc('kvellUsualRooms'));
        expect([ruleFor(board, '.board-filters'), ruleFor(board, '.print-filters')]).toEqual([expect.stringMatching(/display: none;/), expect.stringMatching(/display: block;/)]);
        const history = printRules(lwc('kvellHistory'));
        expect([ruleFor(history, '.filter-row'), ruleFor(history, '.print-filter')]).toEqual([expect.stringMatching(/display: none;/), expect.stringMatching(/display: block;/)]);
    });

    test('PRINT-1 the frame leaves off the list of screens, the top bar, the title row, the saved line and its ways on', () => {
        for (const selector of ['.side', '.toolbar', '.view-bar', '.screen-head', '.saved-line', '.leave-status', '.home-ways']) {
            expect([selector, ruleFor(frame, selector)]).toEqual([selector, expect.stringMatching(/display: none !important;/)]);
        }
        // The preview's and the trial's bar, over Kvell, is the page's, not Kvell's; every page takes page.css (SHOW-780).
        const page = printRules(read('core/build/page.css'));
        expect([ruleFor(page, '.bar'), ruleFor(page, '.bar ~ #app')]).toEqual([expect.stringMatching(/display: none;/), expect.stringMatching(/--kv-host-top: 0;/)]);
    });
});

describe('PRINT-2 nothing cut across two pages', () => {
    test('PRINT-2 cards, rows and entries stay whole, headings stay with what follows, a list breaks between its rows', () => {
        for (const selector of ['.kv-card:not(:has(.kv-row))', '.kv-row', 'li', 'tr']) {
            expect([selector, ruleFor(shared, selector)]).toEqual([selector, expect.stringMatching(/break-inside: avoid;/)]);
        }
        for (const selector of ['h1', 'h2', 'h3', 'h4', '.kv-panel-title']) {
            expect([selector, ruleFor(shared, selector)]).toEqual([selector, expect.stringMatching(/break-after: avoid;/)]);
        }
        // Paper has no hover: a month's day on Coverage is written out whole, never cut short.
        const month = printRules(lwc('kvellCalendar'));
        expect([ruleFor(month, '.cell'), ruleFor(month, '.cell-fact')]).toEqual([expect.stringMatching(/height: auto;[\s\S]*overflow: visible;/), expect.stringMatching(/white-space: normal;/)]);
        const year = printRules(lwc('kvellSchoolYear'));
        expect([ruleFor(year, '.kv-card.year'), ruleFor(year, '.month')]).toEqual([expect.stringMatching(/break-inside: auto;/), expect.stringMatching(/break-inside: avoid;/)]);
    });
});

describe('PRINT-3 one thing chosen prints alone', () => {
    test('PRINT-3 the chosen thing\'s panel prints in the page\'s flow, without the list it was chosen from', () => {
        expect(ruleFor(shared, '.kv-split:has(.kv-panel-open) > .kv-main')).toMatch(/display: none;/);
        const panel = ruleFor(shared, '.kv-panel.kv-panel-open');
        for (const d of ['position: static;', 'max-height: none;', 'overflow: visible;', 'box-shadow: none;']) expect([d, panel.includes(d)]).toEqual([d, true]);
    });
});

describe('PRINT-4 colour is never the only signal on paper', () => {
    test('PRINT-4 fills, stripes and drawn icons print as drawn, whatever the browser\'s background setting', () => {
        expect(ruleFor(shared, ':host')).toMatch(/-webkit-print-color-adjust: exact;\s*print-color-adjust: exact;/);
    });

    test('PRINT-4 Rooms\' staffing dots print with their count in words beside them', () => {
        expect(ruleFor(printRules(lwc('kvellUsualRooms')), '.print-count')).toMatch(/display: inline;/);
    });
});

describe('PRINT-6 half-inch margins on the printer\'s own paper', () => {
    test('PRINT-6 every page Kvell opens in sets the same margins, and none forces a paper size', () => {
        const pages = {
            // Every page that holds Kvell (the preview, the trial, the Windows and Cloudflare page) takes page.css (SHOW-780).
            'core/build/page.css': read('core/build/page.css'),
            // The frame's and the plan's own, where a screen's styles reach the page itself.
            'kvellApp.css': lwc('kvellApp'),
            'kvellPrintPlan.css': lwc('kvellPrintPlan')
        };
        for (const [name, text] of Object.entries(pages)) {
            expect([name, (text.match(/@page \{[^}]*\}/g) ?? []).map((r) => r.replace(/\s+/g, ' '))]).toEqual([name, ['@page { margin: 0.5in; }']]);
        }
    });
});

describe('PRINT-8 a board that scrolls sideways prints every column', () => {
    test('PRINT-8 Rooms\' usual rooms wrap to the page\'s width, Not placed in the flow', () => {
        const board = printRules(lwc('kvellUsualRooms'));
        expect(ruleFor(board, '.board')).toMatch(/overflow: visible;/);
        expect(ruleFor(board, '.lanes')).toMatch(/display: block;\s*width: auto;/);
        expect(ruleFor(board, '.group-rooms')).toMatch(/flex-wrap: wrap;/);
        expect(ruleFor(board, '.column_out')).toMatch(/position: static;/);
        expect(ruleFor(board, '.column')).toMatch(/break-inside: avoid;/);
    });
});
