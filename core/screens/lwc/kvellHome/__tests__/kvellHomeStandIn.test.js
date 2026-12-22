// SHOW-161 (D163, D207): on Today, someone out the whole day can have one person put in their place,
// from their pop-up (SHOW-633). Every name is invented.
import KvellHome from 'c/kvellHome';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, mount } from 'kvell-test/testSupport';
import { reachable } from 'c/kvellKeepFocus';

const absent = (teacherId, start, end) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end });
const tile = (el) => el.shadowRoot.querySelector('[data-count="timeOff"]');
// D256: a person's pop-up opens from their name in Time off's pop-up.
const openFor = async (el, teacherId) => {
    tile(el).click();
    await flush();
    el.shadowRoot.querySelector(`.out-name[data-teacher-id="${teacherId}"]`).click();
    await flush();
};
const pop = (el) => el.shadowRoot.querySelector('[data-panel="person"]');
const standIn = (el) => el.shadowRoot.querySelector('c-kvell-stand-in-day');

afterEach(() => {
    resetPage();
});

describe('SHOW-161 a stand-in on Today', () => {
    test('SHOW-161 SHOW-633 someone out the whole day: their pop-up shows who could be put in their place, once; out for part of the day it does not', async () => {
        const el = mount('c-kvell-home', KvellHome, { data: smallCenter({ absences: [absent('t-ben', null, null), absent('t-ana', '13:00', '14:00')] }), today: MONDAY });
        await flush();
        await openFor(el, 't-ben');
        expect(el.shadowRoot.querySelectorAll('c-kvell-stand-in-day')).toHaveLength(1);
        expect(pop(el).querySelector('c-kvell-stand-in-day')).toBe(standIn(el));
        expect([standIn(el).teacherId, standIn(el).date]).toEqual(['t-ben', MONDAY]);
        // Its Put in reaches the frame as any change does.
        const saved = jest.fn();
        el.addEventListener('save', saved);
        // A day of one shift is one stand-in for the day (R40).
        standIn(el).shadowRoot.querySelector('c-kvell-stand-in').shadowRoot.querySelector('[data-action="put-in"][data-teacher-id="t-cara"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change).toMatchObject({ type: 'standIn', standIn: { teacherId: 't-cara', standsInFor: 't-ben', date: MONDAY } });
        // Someone out for part of the day: their pop-up, with no stand-in.
        pop(el).querySelector('[data-action="close"]').click();
        await flush();
        await openFor(el, 't-ana');
        expect([pop(el).querySelector('h2').textContent, standIn(el)]).toEqual(['Ana Example', null]);
    });

    test('SHOW-161 SHOW-632 once someone is in their place, Time off\'s pop-up and theirs say so', async () => {
        const data = smallCenter({
            absences: [absent('t-ben', null, null)],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '18:00', standsInFor: 't-ben' }]
        });
        const el = mount('c-kvell-home', KvellHome, { data, today: MONDAY });
        tile(el).click();
        await flush();
        expect(el.shadowRoot.querySelector('.out-day').textContent).toBe('Mon, Dec 7: 7:00 AM to 6:00 PM; Cara Float in their place');
        el.shadowRoot.querySelector('.out-name[data-teacher-id="t-ben"]').click();
        await flush();
        expect(pop(el).querySelector('.kv-dialog-sub').textContent).toBe('Mon, Dec 7: 7:00 AM to 6:00 PM; Cara Float in their place');
        expect(standIn(el)).not.toBeNull();
    });

    test('SHOW-161 SHOW-637 the pop-up gives the stand-in its full width, and fills the screen at 900px and narrower; Take out keeps its own width', () => {
        const fs = require('fs');
        const path = require('path');
        const css = (c) => fs.readFileSync(path.join(__dirname, '..', '..', c, `${c}.css`), 'utf8');
        expect(css('kvellHome')).toMatch(/\.sheet-body > c-kvell-stand-in-day \{\s*justify-self: stretch;/);
        // Below a header the host keeps fixed over the page, as Salesforce's (SHOW-133).
        expect(css('kvellStyles')).toMatch(/\.kv-dialog \{\s*position: fixed;\s*inset: var\(--kv-host-top, 0px\) 0 0;[\s\S]*?max-height: calc\(100vh - var\(--kv-host-top, 0px\) - 2 \* var\(--kv-space-5\)\);/);
        expect(css('kvellStyles')).toMatch(/@media \(max-width: 900px\) \{[\s\S]*?\.kv-dialog \{\s*width: auto;\s*max-width: none;/);
        expect(css('kvellStandIn')).toMatch(/\.stand-in > \[data-action='ask-take-out'\],\s*\.stand-in > \.kv-actions \{\s*justify-self: start;/);
    });

    test('SHOW-633 SHOW-623 the pop-up keeps Tab inside it, its stand-in list included; focus dropped out comes back in, and Escape still closes it', async () => {
        const el = mount('c-kvell-home', KvellHome, { data: smallCenter({ absences: [absent('t-ben', null, null)] }), today: MONDAY });
        await flush();
        await openFor(el, 't-ben');
        const deep = () => {
            let a = document.activeElement;
            while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
            return a;
        };
        const key = (k, shiftKey = false) => {
            const event = new KeyboardEvent('keydown', { key: k, shiftKey, cancelable: true, bubbles: true });
            window.dispatchEvent(event);
            return event.defaultPrevented;
        };
        const all = reachable(pop(el));
        const close = pop(el).querySelector('[data-action="close"]');
        const last = all[all.length - 1];
        // The stand-in list's own controls are in the pop-up's Tab order, after Open their week.
        // Whose piece a control is in: its shadow roots' hosts, up to This week's.
        const hosts = (node) => {
            const found = [];
            for (let root = node.getRootNode(); root.host; root = root.host.getRootNode()) found.push(root.host);
            return found;
        };
        expect([all[0] === close, all[1].dataset.action, hosts(last).includes(standIn(el)), all.filter((c) => hosts(c).includes(standIn(el))).length > 1]).toEqual([true, 'teacher', true, true]);
        last.focus();
        expect([key('Tab'), deep() === close]).toEqual([true, true]);
        expect([key('Tab', true), deep() === last]).toEqual([true, true]);
        // Within the pop-up, Tab is the browser's own.
        close.focus();
        expect(key('Tab')).toBe(false);
        // On the stand-in list's heading (where focus goes after Put in or Take out), Tab and Shift+Tab are the browser's own too.
        const list = standIn(el).shadowRoot.querySelector('c-kvell-stand-in');
        const heading = list.shadowRoot.querySelector('[data-focus="heading"]');
        heading.focus();
        expect([deep() === heading, key('Tab'), key('Tab', true)]).toEqual([true, false, false]);
        // Focus dropped out of the pop-up (its title clicked): Tab brings it back in.
        deep().blur();
        expect([key('Tab'), deep() === close]).toEqual([true, true]);
        close.blur();
        key('Escape');
        await flush();
        expect([pop(el), el.shadowRoot.activeElement === tile(el)]).toEqual([null, true]);
        // Closed, the window's keys are left alone.
        expect(key('Tab')).toBe(false);
    });

    test('SHOW-633 SHOW-623 a Tab the browser takes out of the person\'s pop-up, behind the scrim, comes straight back to Close', async () => {
        const behind = document.createElement('button');
        document.body.appendChild(behind);
        const el = mount('c-kvell-home', KvellHome, { data: smallCenter({ absences: [absent('t-ben', null, null)] }), today: MONDAY });
        await flush();
        await openFor(el, 't-ben');
        pop(el).querySelector('[data-action="teacher"]').focus();
        const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
        behind.focus();
        expect(el.shadowRoot.activeElement === pop(el).querySelector('[data-action="close"]')).toBe(true);
    });
});
