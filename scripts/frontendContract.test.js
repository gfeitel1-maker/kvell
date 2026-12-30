/**
 * D302 / SHOW-786. lockedLook.test.js checks declarations. Here we check that
 * templates actually choose the shared pieces, including inside nested LWC templates.
 * No new visual exceptions without review. Keep print and calendar exceptions scoped.
 */
const { read, styledFiles } = require('./look/look');

// Existing special headings and non-data tables. Counts are upper bounds, never targets.
const legacy = {
    kvellTimeOffForm: { 'h1.title': 1 },
    kvellFirstSetup: { 'h1.box-title': 1 },
    kvellMonthDays: { 'h3.month': 1, 'table.days': 1 },
    kvellApp: { 'h1.title': 1 },
    kvellPrintPlan: { 'h1.title': 2, 'h2.big': 1, 'h2.part-title': 5, 'table.stretches': 2 }
};

function checkTemplate(html, screen) {
    const left = { ...legacy[screen] };
    const errors = [];
    const holder = globalThis.document.createElement('template');
    holder.innerHTML = html;
    const targets = new Set();
    const links = [];
    function walk(root) {
        for (const el of root.querySelectorAll('*')) {
            const tag = el.localName;
            if (el.id) targets.add(el.id);
            if (tag === 'template') walk(el.content);
            const has = (c) => el.classList.contains(c);
            const key = tag + '.' + el.classList[0];
            const heading = /^h[1-6]$/.test(tag);
            const usesTitle = ['kv-title', 'kv-panel-title', 'kv-fold-title', 'kv-part', 'kv-label', 'kv-small-strong'].some(has);
            if ((heading && !usesTitle) || (tag === 'table' && !has('kv-table'))) {
                if (left[key] > 0) left[key]--;
                else errors.push(key + ' needs ' + (heading ? 'a shared heading' : 'kv-table'));
            }
            if (heading && el.parentElement?.classList.contains('kv-list-head') && !has('kv-title') && !has('kv-fold-title')) {
                errors.push(key + ' needs kv-title or kv-fold-title inside kv-list-head');
            }
            const rail = screen === 'kvellNav' && has('fold') && el.hasAttribute('aria-label') && el.hasAttribute('aria-expanded');
            if (has('kv-fold-head') || (!rail && el.getAttribute('data-action') === 'fold')) {
                if (tag !== 'button' || !has('kv-focus') || !has('kv-fold-head') || !el.closest('.kv-fold-title')) {
                    errors.push('Use a keyboard-focusable kv-fold-head inside kv-fold-title');
                }
                for (const attr of ['aria-expanded', 'aria-controls']) {
                    if (!el.getAttribute(attr)?.trim()) errors.push('Missing ' + attr);
                }
                const id = el.getAttribute('aria-controls');
                if (id && !id.startsWith('{')) links.push(id);
            }
            if (tag === 'button' && !has('kv-focus') && !el.getAttribute('class')?.startsWith('{')) errors.push('Button lacks kv-focus');
        }
    }
    walk(holder.content);
    for (const id of links) if (!targets.has(id)) errors.push('Unknown controlled panel ' + id);
    return errors;
}

test('Shared titles, folds, data tables and keyboard focus in screen templates', () => {
    const files = styledFiles().filter((p) => p.includes('/lwc/') && p.endsWith('.html'));
    expect(files).toContain('core/screens/lwc/kvellSetup/kvellSetup.html');
    expect(files.flatMap((file) => checkTemplate(read(file), file.split('/').at(-2)).map((e) => file + ': ' + e))).toEqual([]);
});

const fold = '<template><template lwc:if={open}><h3 class="kv-fold-title"><button class="kv-fold-head kv-focus" data-action="fold" aria-expanded={shown} aria-controls="detail">Staff</button></h3><div id="detail"></div></template></template>';
test('An ordinary section, fold and data table pass', () => {
    expect(checkTemplate(fold + '<div class="kv-list-head"><h2 class="kv-title">Staff</h2></div><table class="kv-table"></table>')).toEqual([]);
});
test.each([
    fold.replace('kv-focus', ''), fold.replace('kv-fold-head', 'custom'), fold.replace('kv-fold-title', 'title'),
    fold.replace('aria-expanded', 'data-open'), fold.replace('id="detail"', 'id="other"'),
    '<div class="kv-list-head"><h2 class="kv-label">Staff</h2></div>', '<table class="days"></table>',
    '<button>Save</button>', '<h2 class="my-kv-title">Staff</h2>'
])('Rejects a broken shared component: %s', (html) => {
    expect(checkTemplate(html, 'newScreen').length).toBeGreaterThan(0);
});

test('Each screen uses its shared heading and Staff keeps its directory type', () => {
    const { pageTitle } = require('c/kvellBar');
    expect(['home', 'leave', 'tosend'].map(pageTitle)).toEqual(['daily', 'daily', 'daily']);
    for (const key of ['day', 'calendar', 'rooms', 'setup', 'history']) expect(pageTitle(key)).toBe('section');
    expect(['teacher', 'room'].map(pageTitle)).toEqual(['record', 'record']);
    expect(pageTitle('teachers')).toBe('directory');
});
