import { createElement } from 'lwc';
import KvellLogo from 'c/kvellLogo';
import { clearPage } from 'kvell-test/testSupport';
import fs from 'node:fs';
import path from 'node:path';

const BRAND = path.join(__dirname, '..', '..', '..', '..', 'brand');
const drawn = (file) => [...fs.readFileSync(path.join(BRAND, file), 'utf8').matchAll(/ d="([^"]*)"/g)].map((m) => m[1]);
const shown = (mark) => {
    const el = createElement('c-kvell-logo', { is: KvellLogo });
    el.mark = mark;
    document.body.appendChild(el);
    return el.shadowRoot.querySelector('svg');
};

describe("Kvell's logo (D173)", () => {
    afterEach(() => {
        clearPage();
    });

    test('the screens draw the same logo as core/brand/kvell-logo.svg, named "Kvell"', () => {
        const svg = shown(false);
        expect([svg.getAttribute('role'), svg.getAttribute('aria-label'), svg.getAttribute('viewBox')]).toEqual(['img', 'Kvell', '0 0 1254 358']);
        expect(fs.readFileSync(path.join(BRAND, 'kvell-logo.svg'), 'utf8')).toContain('viewBox="0 0 1254 358"');
        expect([...svg.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(drawn('kvell-logo.svg'));
        // The blue and the ink come from the shared tokens, never typed in.
        expect([...svg.querySelectorAll('path')].map((p) => p.getAttribute('class'))).toEqual(['blue', 'ink']);
    });

    test('the mark alone is the same as core/brand/kvell-mark.svg, named "Kvell"', () => {
        const svg = shown(true);
        expect([svg.getAttribute('role'), svg.getAttribute('aria-label'), svg.getAttribute('viewBox')]).toEqual(['img', 'Kvell', '0 0 358 358']);
        expect(fs.readFileSync(path.join(BRAND, 'kvell-mark.svg'), 'utf8')).toContain('viewBox="0 0 358 358"');
        expect([...svg.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(drawn('kvell-mark.svg'));
    });

    test('the files hold only drawing: the two colours are the blue and ink tokens, and no font or picture', () => {
        const styles = fs.readFileSync(path.join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        const token = (name) => new RegExp(`--kv-${name}:\\s*(#[0-9a-f]{6})`).exec(styles)[1];
        for (const file of ['kvell-logo.svg', 'kvell-mark.svg']) {
            const svg = fs.readFileSync(path.join(BRAND, file), 'utf8');
            const colours = new Set(svg.match(/#[0-9a-f]{6}/gi));
            expect([...colours].every((c) => [token('blue'), token('ink')].includes(c.toLowerCase()))).toBe(true);
            expect(svg).not.toMatch(/<text|<image|font|href/);
        }
    });
});
