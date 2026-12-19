// The pictures the screen check takes (D164): each main screen of the preview, at each size below.
// `center` is the preview's ?center= (the demo center when left out); `wide` and `phone` are what to do in
// the page first (script text, with the helpers in check.mjs's PRELUDE); `phoneTop`, where to start a phone's
// top picture when the page's own top would only repeat another screen's. A long page is taken at its top,
// middle and bottom; the names say which. Where a panel opens over the page and scrolls by itself (a
// person's card on a phone), that panel is what is scrolled.
// Kvell opens on Coverage (SHOW-240): Today is chosen first.
const today = `nav('Today'); await settle();`;
const eden = `${today} const r = sr('c-kvell-home'); [...r.querySelectorAll('button[data-id]')].find((b) => b.textContent.includes('Eden Cedarline')).click(); await settle();`;
const edenPhone = `${today} const r = sr('c-kvell-home'); [...r.querySelectorAll('[data-item]')].find((d) => d.textContent.includes('Eden Cedarline')).querySelector('[data-action=stand-in]').click(); await settle();`;
// Every group of the stand-in list opened: the longest it gets.
const allOfThem = `for (const b of sr('c-kvell-stand-in').querySelectorAll('[data-action=toggle-group][aria-expanded=false]')) b.click(); await settle();`;

export const SCREENS = [
    { name: 'today', wide: today, phone: today },
    // SHOW-161: the stand-in list, every group open; on a phone its top picture starts at the list.
    { name: 'today-stand-in', wide: `${eden} ${allOfThem}`, phone: `${edenPhone} ${allOfThem}`,
        phoneTop: `return Math.round(sr('c-kvell-stand-in').querySelector('h3').getBoundingClientRect().top + scrollY - 100);` },
    // R40, SHOW-177: a split-shift teacher out all day, in the split-shift center, whose whole day nobody can
    // take: one list for each shift, under the day's heading (kvellStandInDay's h3).
    { name: 'today-shifts', center: 'split', wide: `${eden.replace('Eden Cedarline', 'Ira Sorrelby')}`, phone: `${edenPhone.replace('Eden Cedarline', 'Ira Sorrelby')}`,
        phoneTop: `return Math.round(sr('c-kvell-stand-in-day').querySelector('h3').getBoundingClientRect().top + scrollY - 100);` },
    { name: 'coverage-day', wide: `nav('Coverage'); await settle(); view('rooms'); await settle();` },
    // R45 (D197): a center on a two-week schedule: the week label beside the date, the float's block with its
    // Weeks ticks open, and a meeting in week 2 only with its Weeks ticks.
    { name: 'coverage-day-cycle', center: 'cycle', wide: `nav('Coverage'); await settle(); view('rooms'); await settle();` },
    { name: 'teachers-cycle', center: 'cycle', wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Nico Pebblegate/); await settle();
        sr('c-kvell-teachers').querySelector('[data-action=by-day]').click(); await settle();
        sr('c-kvell-teachers').querySelector('[data-action=change][data-id=ub-0071]').click(); await settle(); blurAll();` },
    { name: 'calendar-cycle', center: 'cycle', wide: `nav('Calendar'); await settle(); clickText('c-kvell-meetings', /^Lead check-in/); await settle(); blurAll();` },
    // D206, SHOW-602: the menu folded to icons, its counts as badges on them, at a computer's size only. The fold
    // is then forgotten, so the pictures after it open the menu as it always opens.
    { name: 'menu-folded', sizes: ['1440'], wide: `nav('Coverage'); await settle(); view('rooms'); await settle();
        sr('c-kvell-nav').querySelector('[data-action=fold]').click(); localStorage.removeItem('kvell.rail'); await settle();` },
    { name: 'coverage-week', wide: `nav('Coverage'); await settle(); view('week'); await settle();` },
    { name: 'calendar', wide: `nav('Calendar'); await settle();` },
    { name: 'rooms', wide: `nav('Rooms'); await settle();` },
    { name: 'teachers-person', wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Avery Brookfield/); await settle();` },
    { name: 'time-off', wide: `nav('Time off'); await settle();` },
    { name: 'to-send', wide: `nav('To send'); await settle();` },
    // SETUP-170, SETUP-172: a new Kvell opens on the box; "Start by hand" leaves the four cards, the center's open.
    { name: 'first-setup', center: 'empty', wide: '' },
    { name: 'first-setup-cards', center: 'empty', wide: `clickText('c-kvell-first-setup', /^Start by hand/); await settle();` },
    { name: 'setup', wide: `nav('Setup'); await settle();` },
    // With its first day chosen, so who returns shows (SHOW-162).
    { name: 'setup-new-year', wide: `nav('Setup'); await settle(); clickText('c-kvell-setup', /^New school year/); await settle();
        const field = sr('c-kvell-date-field').querySelector('input'); field.value = 'Aug 30, 2027';
        field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true })); await settle();` }
];

// `only`: the screens a size takes, when not all of them (a screen's own `sizes`, the sizes that take it). `host`: a header fixed over the top of the page,
// as Salesforce's is (138px, kvellSalesforceApp's --kv-host-top), so what sticks must stick below it.
const SQUEEZED = ['today', 'today-stand-in', 'coverage-day', 'teachers-person', 'time-off'];
export const SIZES = [
    { key: '1440', width: 1440, height: 900 },
    { key: '1280', width: 1280, height: 720 },
    { key: '1024', width: 1024, height: 768, only: SQUEEZED },
    { key: '375', width: 375, height: 812, phone: true },
    { key: 'salesforce-1440', width: 1440, height: 900, host: 138, only: ['today', 'today-stand-in', 'teachers-person'] }
];
