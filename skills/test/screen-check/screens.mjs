// The pictures the screen check takes (D164): each main screen of the preview, at a computer's width and a
// phone's. `center` is the preview's ?center= (the demo center when left out); `wide` and `phone` are what to
// do in the page first (script text, with the helpers in check.mjs's PRELUDE). A long page is taken at its
// top, middle and bottom; the names say which. Where a panel opens over the page and scrolls by itself (a
// person's card on a phone), that panel is what is scrolled.
const eden = `const r = sr('c-kvell-home'); [...r.querySelectorAll('button[data-id]')].find((b) => b.textContent.includes('Eden Cedarline')).click(); await settle();`;
const edenPhone = `const r = sr('c-kvell-home'); [...r.querySelectorAll('[data-item]')].find((d) => d.textContent.includes('Eden Cedarline')).querySelector('[data-action=stand-in]').click(); await settle();`;
const allOfThem = `sr('c-kvell-stand-in').querySelector('[data-action=toggle-group]').click(); await settle();`;

export const SCREENS = [
    { name: 'today', wide: '', phone: '' },
    // SHOW-161: the stand-in list, every group open (the longest it gets).
    { name: 'today-stand-in', wide: `${eden} ${allOfThem}`, phone: `${edenPhone} ${allOfThem}` },
    { name: 'coverage-day', wide: `nav('Coverage'); await settle(); view('rooms'); await settle();` },
    { name: 'coverage-week', wide: `nav('Coverage'); await settle(); view('week'); await settle();` },
    { name: 'coverage-teachers', wide: `nav('Coverage'); await settle(); view('teachers'); await settle();` },
    { name: 'calendar', wide: `nav('Calendar'); await settle();` },
    { name: 'rooms', wide: `nav('Rooms'); await settle();` },
    { name: 'teachers-person', wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Avery Brookfield/); await settle();` },
    { name: 'time-off', wide: `nav('Time off'); await settle();` },
    { name: 'to-send', wide: `nav('To send'); await settle();` },
    { name: 'setup', wide: `nav('Setup'); await settle();` },
    // With its first day chosen, so who returns shows (SHOW-162).
    { name: 'setup-new-year', wide: `nav('Setup'); await settle(); clickText('c-kvell-setup', /^New school year/); await settle();
        const field = sr('c-kvell-date-field').querySelector('input'); field.value = 'Aug 30, 2027';
        field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true })); await settle();` }
];

export const SIZES = [
    { key: '1440', width: 1440, height: 900, phone: false },
    { key: '375', width: 375, height: 812, phone: true }
];
