// SHOW-167: the right column stays pinned under the heading card only while both fit in the window.
const fs = require('fs');
const path = require('path');
import { sideFits, watchSide, stopSide } from 'c/kvellSideFit';

const LWC = path.join(__dirname, '..', '..');
const read = (c, ext) => fs.readFileSync(path.join(LWC, c, `${c}.${ext}`), 'utf8');

describe('SHOW-167 pinned only while it fits', () => {
    test('SHOW-167 the card, the gap, the column and the space under it must fit in the window', () => {
        const at = { top: 16, headHeight: 180, gap: 16, sideHeight: 600, bottom: 16 };
        expect(sideFits({ ...at, viewport: 900 })).toBe(true);
        expect(sideFits({ ...at, viewport: 827 })).toBe(false);
        expect(sideFits({ ...at, viewport: 828 })).toBe(true);
    });

    test('SHOW-167 watched, the split is marked tall or fits as the column grows and shrinks; stopped, nothing more', () => {
        const observers = [];
        global.ResizeObserver = class {
            constructor(fn) {
                this.fn = fn;
                this.watched = [];
                observers.push(this);
            }
            observe(el) {
                this.watched.push(el);
            }
            disconnect() {
                this.watched = [];
            }
        };
        const root = document.createElement('div');
        root.innerHTML = '<div class="kv-split"><div class="kv-head"></div><div class="kv-main"></div><div class="kv-side"></div></div>';
        document.body.appendChild(root);
        const split = root.querySelector('.kv-split');
        let sideHeight = 300;
        root.querySelector('.kv-head').getBoundingClientRect = () => ({ height: 180 });
        root.querySelector('.kv-side').getBoundingClientRect = () => ({ height: sideHeight });
        window.innerHeight = 900;
        const watch = watchSide(root, null, { split: '.kv-split', head: '.kv-head', side: '.kv-side' });
        expect(split.getAttribute('data-side')).toBe('fits');
        expect(observers[0].watched).toHaveLength(2);
        // The same parts are watched once.
        expect(watchSide(root, watch, { split: '.kv-split', head: '.kv-head', side: '.kv-side' })).toBe(watch);
        sideHeight = 1200;
        observers[0].fn();
        expect(split.getAttribute('data-side')).toBe('tall');
        sideHeight = 300;
        window.dispatchEvent(new Event('resize'));
        expect(split.getAttribute('data-side')).toBe('fits');
        stopSide(watch);
        sideHeight = 1200;
        window.dispatchEvent(new Event('resize'));
        expect(split.getAttribute('data-side')).toBe('fits');
        root.remove();
        delete global.ResizeObserver;
    });

    test('SHOW-167 without ResizeObserver nothing is watched and nothing is marked', () => {
        const root = document.createElement('div');
        root.innerHTML = '<div class="kv-split"><div class="kv-head"></div><div class="kv-side"></div></div>';
        expect(watchSide(root, null, { split: '.kv-split', head: '.kv-head', side: '.kv-side' })).toBeNull();
        expect(root.querySelector('.kv-split').hasAttribute('data-side')).toBe(false);
    });

    // So it can't come back: every screen with a pinned heading card and a column under it is watched,
    // and its CSS lets both go when the split is marked tall.
    test.each([
        ['kvellHome', '.home_framed', '.head', '.right'],
        ['kvellTeachers', '.kv-split', '.kv-head', '.kv-side'],
        ['kvellRooms', '.kv-split', '.kv-head', '.kv-side'],
        ['kvellLeave', '.kv-split', '.kv-head', '.kv-side'],
        ['kvellSchoolYear', '.kv-split', '.kv-head', '.kv-side'],
        ['kvellSetup', '.setup', '.kv-head', '.kv-side']
    ])('SHOW-167 %s watches its column and lets it go when tall', (component, split, head, side) => {
        expect(read(component, 'js')).toContain(`watchSide(this.template, this.sideWatch, { split: '${split}', head: '${head}', side: '${side}' })`);
        expect(read(component, 'js')).toContain('stopSide(this.sideWatch)');
        const own = read(component, 'css');
        const shared = read('kvellStyles', 'css');
        const rule = (css, sel) => new RegExp(`${sel.replace(/\./g, '\\.')}\\[data-side='tall'\\] > ${head.replace('.', '\\.')},\\s*${sel.replace(/\./g, '\\.')}\\[data-side='tall'\\] > ${side.replace('.', '\\.')} \\{\\s*position: static;`).test(css);
        expect(rule(own, split) || (split === '.kv-split' && rule(shared, '.kv-split'))).toBe(true);
    });

    test('SHOW-167 every screen whose CSS pins a column under the heading card is in the list above', () => {
        const pinned = fs.readdirSync(LWC).filter((c) => {
            const file = path.join(LWC, c, `${c}.html`);
            if (!fs.existsSync(file)) return false;
            const html = fs.readFileSync(file, 'utf8');
            return /<slot name="head">/.test(html) && /class="kv-side"|class="right"/.test(html);
        });
        expect(pinned.sort()).toEqual(['kvellHome', 'kvellLeave', 'kvellRooms', 'kvellSchoolYear', 'kvellSetup', 'kvellTeachers']);
    });
});
