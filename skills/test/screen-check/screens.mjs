// The pictures the screen check takes (D164): each main screen of the preview, at each size below.
// `center` is the preview's ?center= (the demo center, the 10-room school of D274, when left out); `wide` and `phone` are what to do in
// the page first (script text, with the helpers in check.mjs's PRELUDE); `phoneTop`, where to start a phone's
// top picture when the page's own top would only repeat another screen's. A long page is taken at its top,
// middle and bottom; the names say which. A long page whose pictures would all be the same (its content stays
// put while it scrolls) is taken once, with no position in its name. Where a panel opens over the page and scrolls by itself (a
// person's card on a phone), that panel is what is scrolled; where a window opens over the page and its content
// doesn't fit in its own frame (a person's pop-up), that window is.
// SHOW-760: on a computer every one of Setup's tabs is in view, in the top bar or wrapped under it; one cut off or
// scrolled out of sight fails the check (U15 lets only a phone scroll them sideways).
const setupTabsInView = `if (innerWidth >= 1024) { const cut = [...sr('c-kvell-app').querySelectorAll('[role=tab][data-section]')].filter((t) => { const r = t.getBoundingClientRect(); const l = t.parentElement.getBoundingClientRect(); const hit = r.width >= 1 && t.getRootNode().elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !hit || !t.contains(hit) || r.left < Math.max(0, l.left) - 1 || r.right > Math.min(innerWidth, l.right) + 1; }); if (cut.length) throw new Error('Setup tabs out of view: ' + cut.map((t) => t.textContent.trim()).join(', ')); }`;
// SHOW-741, SHOW-744: a week moved forward, so Today shows after the arrows; on a phone it must wrap under the
// dates rather than run past the window, so the page scrolling sideways or Today cut off fails the check.
const weekMoved = `sr('c-kvell-app').querySelector('[data-nav=next]').click(); await settle(); blurAll();
    const t = sr('c-kvell-app').querySelector('[data-nav=today]'); if (!t) throw new Error('no Today after moving a week');
    const r = t.getBoundingClientRect(); if (r.right > innerWidth || document.documentElement.scrollWidth > innerWidth) throw new Error('the dates and Today run past the window: ' + Math.round(r.right) + 'px');`;
// TEACH-668, TEACH-669 (D282): in the messy center, the one who left (inactive, nothing planned) chosen, "Erase this person"
// opened and its warning shown, nothing typed yet; the button that opened it is gone while it is open.
const eraseWarning = `nav('Teachers'); await settle(); const left = sr('c-kvell-teachers').querySelector('[data-group=inactive] button.kv-row');
    if (!left) throw new Error('no one inactive'); left.click(); await settle();
    sr('c-kvell-teacher-card').querySelector('[data-fold=erase]').click(); await settle();
    sr('c-kvell-erase-person').querySelector('[data-action=erase]').click(); await settle();
    if (sr('c-kvell-erase-person').querySelector('[data-action=erase]')) throw new Error('TEACH-669: Erase this person is still there over the warning');`;
// SHOW-167 (T29): the side column's shadows, measured in this browser. A tall spacer is put in the column so it scrolls;
// at its top only the lower shadow shows, in the middle both, at its very bottom only the upper, and once the spacer
// is gone (the column's content shrinks and it stops scrolling) none. A text test of the stylesheet let T25's fix
// through: Chrome 159 rounded its margin away and the shadow stayed. At 1180px and up the panel sits beside the list as a
// column that scrolls on its own, so there the column MUST be found and MUST scroll with the spacer in it, or this throws
// (a measurement that finds nothing must not pass). Below 1180px the panel is a drawer over the screen (a phone's card
// scrolls with the page, a narrow window's drawer has its own frame), not the column SHOW-167 describes, so there it
// measures the column only if it scrolls and otherwise leaves it. The spacer is removed and the column scrolled back,
// so the picture is unchanged.
const sideShadows = `{ const col = deep(document, '.kv-side')[0]; const must = innerWidth >= 1180;
    if (must && !col) throw new Error('SHOW-167: no side column (.kv-side) to measure at ' + innerWidth + 'px');
    if (col) {
        const shown = () => { const s = getComputedStyle(col).boxShadow; let above = 0, below = 0;
            for (const m of s.matchAll(/rgba?\\(([^)]*)\\)\\s+[-\\d.]+px\\s+([-\\d.]+)px/g)) { const c = m[1].split(',').map(Number); const a = (c.length === 4 ? c[3] : 1) / 0.45; if (Number(m[2]) < 0) above += a; else below += a; }
            return { above, below }; };
        const spacer = document.createElement('div'); spacer.style.height = '600px'; col.appendChild(spacer); await wait(300);
        if (col.scrollHeight > col.clientHeight + 40) {
            const say = (where, s, want) => { if (Math.abs(s.above - want[0]) > 0.1 || Math.abs(s.below - want[1]) > 0.1) throw new Error('SHOW-167: the shadows of the side column ' + where + ' are above ' + s.above.toFixed(2) + ', below ' + s.below.toFixed(2) + ' (wanted ' + want + ')'); };
            col.scrollTop = 0; await wait(250); say('at its top', shown(), [0, 1]);
            col.scrollTop = (col.scrollHeight - col.clientHeight) / 2; await wait(250); say('in its middle', shown(), [1, 1]);
            col.scrollTop = 1e6; await wait(250); say('at its very bottom', shown(), [1, 0]);
            spacer.remove(); await wait(300);
            say('after its content shrank and it stopped scrolling', shown(), [0, 0]);
        } else { spacer.remove(); if (must) throw new Error('SHOW-167: the side column does not scroll at ' + innerWidth + 'px even with a tall spacer in it (' + col.scrollHeight + ' of ' + col.clientHeight + 'px)'); }
        col.scrollTop = 0; await wait(200);
    } }`;
// Kvell opens on This week (SHOW-638); it is chosen again first, which changes nothing.
const today = `nav('This week'); await settle();`;
// The Twos 1 lead's name in Time off's pop-up (D256), out sick all day, opens their pop-up, with who could stand in (SHOW-633, SHOW-161).
const outAllDay = `${today} const r = sr('c-kvell-home'); r.querySelector('[data-count=timeOff]').click(); await settle();
    const who = [...r.querySelectorAll('button.out-name')].find((b) => b.textContent.includes('Jordan Lindenmoss')); if (!who) throw new Error('Jordan Lindenmoss is not out this week'); who.click(); await settle();`;
// Every group of the stand-in list opened: the longest it gets.
const allOfThem = `for (const b of sr('c-kvell-stand-in').querySelectorAll('[data-action=toggle-group][aria-expanded=false]')) b.click(); await settle();`;

// The move to People and access, opened from the quiet line at the end of Setup, Your Center, its page read.
const move = `nav('Setup'); await settle(); sr('c-kvell-setup').querySelector('[data-action=open-move]').click(); await settle(); if (!sr('c-kvell-move').querySelector('[data-title]')) throw new Error('the move shows nothing'); blurAll();`;
// People and access open, its page read.
const people = `nav('People and access'); await settle(); if (!sr('c-kvell-people').querySelector('section')) throw new Error('People and access shows nothing'); blurAll();`;
// Someone found there by their whole name, and the warning before erasing them opened.
const findToErase = (name) => `${people}
    const form = () => sr('c-kvell-people-erase'); const field = form().querySelector('[data-field=name]'); field.value = '${name}';
    field.dispatchEvent(new Event('input', { bubbles: true })); await settle(); form().querySelector('[data-action=find]').click(); await settle(); blurAll();
    if (!form().querySelector('c-kvell-erase-person')) throw new Error('nobody is found to erase'); clickText('c-kvell-erase-person', /^Erase this person$/); await settle(); blurAll();
    // Only its card is left, so the pictures are of it and not of the rest of a long page.
    for (const card of sr('c-kvell-people').querySelectorAll('section')) if (!card.querySelector('[data-erase]')) card.style.display = 'none';`;

// The preschool with people who have a second job (?center=joined): Tuesday in Coverage; Twos 1's pop-up there with Bea chosen, and no
// other department named anywhere on the page; and Ana's week.
const awayDay = `nav('Coverage'); await settle(); view('rooms'); await settle(); sr('c-kvell-app').querySelector('[data-nav=next]').click(); await settle(); blurAll();`;
const awayPopUp = `${awayDay} sr('c-kvell-daily-view').querySelector('button.kv-mark-under').click(); await settle(); const pop = () => sr('c-kvell-room-popup');
    const box = pop().querySelector('input.search'); box.value = 'c'; box.dispatchEvent(new Event('input', { bubbles: true })); await settle();
    [...pop().querySelectorAll('.card')].find((c) => /^Bea/.test(c.textContent.trim())).click(); await settle(); blurAll();
    if (!/Not available then, so this won't count/.test(pop().textContent)) throw new Error("SHOW-822: it doesn't say it won't count");`;
const awayWeek = `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Ana Fernsby/); await settle(); clickText('c-kvell-teacher-card', /Open their week/); await settle(); blurAll();`;

// One person in two departments (SHOW-850 to SHOW-854), in the center whose access Kvell keeps, as whoever opens both (?center=access-sam, which opens
// on a department with nobody yet, so Early childhood is chosen first): their card; the two cards side by side, found from Jordan's own; then joined, with the ID number chosen.
const theirCard = `deep(document, 'c-kvell-app')[0].dispatchEvent(new CustomEvent('switchlocation', { detail: { id: 'early' } })); await settle();
    nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Jordan Lindenmoss/); await settle();`;
const bothCards = `${theirCard}
    sr('c-kvell-teacher-card').querySelector('[data-fold=also]').click(); await settle();
    const where = sr('c-kvell-also-works').querySelector('[data-field=department]'); where.value = 'camp'; where.dispatchEvent(new Event('change')); await settle();
    const search = sr('c-kvell-teacher-picker').querySelector('input'); search.focus(); search.value = 'Jordan'; search.dispatchEvent(new Event('input', { bubbles: true })); await settle();
    const other = [...sr('c-kvell-teacher-picker').querySelectorAll('[role=option]')].find((o) => /Jordan Thimbleton/.test(o.textContent)); if (!other) throw new Error('Jordan Thimbleton is not offered'); other.click(); await settle();
    sr('c-kvell-also-works').querySelector('[data-action=see-both]').click(); await settle();`;
const nowJoined = `${bothCards} sr('c-kvell-one-person').querySelector('input[name=keep]').click(); await settle();
    sr('c-kvell-one-person').querySelector('[data-action=join]').click(); await settle(); await settle();
    if (!sr('c-kvell-also-works').querySelector('[data-also]')) throw new Error('SHOW-853: the card names no other department');`;
// Carmen, who has both jobs, gone from both (?center=joined-both, as the super admin who opens the two): nothing planned and inactive in each.
const goneFromBoth = `let host = deep(document, 'c-kvell-app')[0];
    for (const id of ['early', 'after', 'early']) {
        if (host.location !== id) { host.dispatchEvent(new CustomEvent('switchlocation', { detail: { id } })); await settle(); host = deep(document, 'c-kvell-app')[0]; }
        const c = host.data.teachers.find((t) => t.name === 'Carmen Reedwell'); if (c.active === false) continue;
        const changes = [...host.data.usualBlocks.filter((b) => b.teacherId === c.id).map((b) => ({ type: 'removeRecord', kind: 'usualBlock', id: b.id })), { type: 'saveRecord', kind: 'teacher', record: { id: c.id, active: false } }];
        host.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes } } })); await settle(); await settle();
    }`;
const namesOther = (words) => `const other = sr('c-kvell-erase-person').querySelector('[data-part=elsewhere]');
    if (!other || !${words}.test(other.textContent)) throw new Error('DATA-82: the other department is not named: ' + (other && other.textContent)); blurAll();`;

// SHOW-763 (D239): one spacing rule. On every screen in the frame, at every size, the top bar's left edge and the cards'
// under it start in one place: the bar's own edge wider than 900px, the start of its words in the title row at 900px
// and narrower (on a phone the bar runs edge to edge, its words one space in). The cards' edge is the leftmost card
// under the bar (a side panel's card sits to the right, higher or lower), leaving out the bar's own, an empty status
// line, a card scrolled out of a box that clips it, and anything in a window over the page. Checked after a
// screen's steps; a screen out of line stops the run, naming it and both edges.
export const LINE_UP = `if (!deep(document, 'c-kvell-first-setup').length) {
    const app = sr('c-kvell-app');
    const heading = app.querySelector('.screen-head c-kvell-heading');
    const toolbar = app.querySelector('.toolbar');
    const bar = heading ? heading.shadowRoot.querySelector('.kv-card').getBoundingClientRect().left
        : toolbar.getBoundingClientRect().left + parseFloat(getComputedStyle(toolbar).paddingLeft);
    const up = (e) => e.parentElement || e.getRootNode().host;
    const within = (e, test) => { for (e = up(e); e && e.nodeType === 1; e = up(e)) if (test(e)) return true; return false; };
    const cards = deep(app.querySelector('.screen'), '.kv-card').map((c) => [c, c.getBoundingClientRect()])
        .filter(([c, r]) => r.width > 0 && r.height > 0 && !(c.matches('.kv-status') && !c.textContent.trim()) && !c.matches('.screen-head *, .toolbar *') &&
            getComputedStyle(c).position !== 'fixed' && !within(c, (e) => e.matches('.screen-head, .toolbar') || getComputedStyle(e).position === 'fixed' ||
                (getComputedStyle(e).overflowX !== 'visible' && r.left < e.getBoundingClientRect().left - 0.5)))
        .sort(([, a], [, b]) => a.left - b.left);
    if (!cards.length) throw new Error('SHOW-763: no card under the top bar');
    const [first, r] = cards[0];
    if (Math.abs(r.left - bar) > 0.5) throw new Error('SHOW-763: the top bar starts at ' + Math.round(bar) + 'px but the cards under it (' + first.className + ') at ' + Math.round(r.left) + 'px');
    // D257: the top bar's controls side by side (the date between its arrows, the week of the cycle, the views) are
    // set apart by the house spacing, never touching: at least 8px between any two on the same row.
    const middle = heading && heading.shadowRoot.querySelector('.middle slot');
    const groups = [...(middle ? middle.assignedElements({ flatten: true }) : []), ...app.querySelectorAll('.toolbar .view-bar > *')]
        .map((e) => [e, e.getBoundingClientRect()]).filter(([, b]) => b.width > 0 && b.height > 0);
    for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
        const [a, ra] = groups[i];
        const [b, rb] = groups[j];
        if (a.parentElement !== b.parentElement || Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) <= 0) continue;
        const gap = Math.max(rb.left - ra.right, ra.left - rb.right);
        if (gap < 8) throw new Error('D257: in the top bar ' + a.tagName.toLowerCase() + '.' + a.className + ' and ' + b.tagName.toLowerCase() + '.' + b.className + ' are ' + Math.round(gap) + 'px apart, closer than the house spacing');
    }
}`;

// SHOW-780 (D254): the preview's whole page as it opens, its bar and Kvell under it. The bar runs the window's full width
// at its top, one line, its title one space in (where the frame's own margin is); the list of screens, or on a phone
// the title row, starts right under it.
const page = `const bar = document.querySelector('.bar'); const b = bar.getBoundingClientRect();
    if (b.top !== 0 || b.left !== 0 || Math.abs(b.width - innerWidth) > 0.5) throw new Error('SHOW-780: the bar is not across the top: ' + JSON.stringify(b));
    if (bar.scrollWidth > bar.clientWidth + 0.5) throw new Error('SHOW-780: the bar runs past the window');
    for (const e of bar.querySelectorAll('h1, .picker, #status')) { const r = e.getBoundingClientRect(); if (r.height > 0 && (r.top < b.top || r.bottom > b.bottom)) throw new Error('SHOW-780: the bar takes more than one line'); }
    const app = sr('c-kvell-app'); const margin = parseFloat(getComputedStyle(app.querySelector('.app')).paddingLeft);
    const title = bar.querySelector('h1').getBoundingClientRect().left;
    if (Math.abs(title - margin) > 0.5) throw new Error('SHOW-780: the bar starts its words at ' + title + 'px, Kvell at ' + margin + 'px');
    const under = innerWidth < 600 ? app.querySelector('.toolbar') : app.querySelector('.side');
    const top = under.getBoundingClientRect().top;
    if (Math.abs(top - b.bottom) > 0.5) throw new Error('SHOW-780: Kvell starts at ' + top + 'px, the bar ends at ' + b.bottom + 'px');`;

export const SCREENS = [
    { name: 'page', sizes: ['1440', '375'], wide: page },
    { name: 'today', wide: today, phone: today },
    // SHOW-161, SHOW-633: the person's pop-up with the stand-in list, every group open; on a phone it fills the screen.
    { name: 'today-stand-in', wide: `${outAllDay} ${allOfThem}` },
    // R40, SHOW-177: a split-shift teacher out all day, in the split-shift center, whose whole day nobody can
    // take: one list for each shift, under the day's heading (kvellStandInDay's h3), in their pop-up.
    { name: 'today-shifts', center: 'split', wide: `${outAllDay.replaceAll('Jordan Lindenmoss', 'Ira Sorrelby')}` },
    // SHOW-643, D237: Requests' and Messages' pop-ups over This week, on a computer and filling a phone; a request
    // chosen opens beside its list on a computer and under it on a phone.
    { name: 'today-requests', sizes: ['1440', '375'], wide: `${today} sr('c-kvell-home').querySelector('[data-count=requests]').click(); await settle();
        const row = sr('c-kvell-leave').querySelector('button.kv-row'); if (!row) throw new Error('no request waiting'); row.click(); await settle(); blurAll();` },
    // D256: Time off's pop-up over This week: who is out this week, each with their days and times.
    { name: 'today-out', sizes: ['1440', '375'], wide: `${today} sr('c-kvell-home').querySelector('[data-count=timeOff]').click(); await settle(); blurAll();` },
    { name: 'today-messages', sizes: ['1440', '375'], wide: `${today} sr('c-kvell-home').querySelector('[data-count=messages]').click(); await settle(); blurAll();` },
    { name: 'coverage-day', wide: `nav('Coverage'); await settle(); view('rooms'); await settle();` },
    // R45 (D197): a center on a two-week schedule: the week label beside the date, the float's block with its
    // Weeks ticks open, and a meeting in week 2 only with its Weeks ticks.
    { name: 'coverage-day-cycle', center: 'cycle', wide: `nav('Coverage'); await settle(); view('rooms'); await settle();` },
    { name: 'teachers-cycle', center: 'cycle', wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Bo Fennelbrook/); await settle();
        sr('c-kvell-teacher-card').querySelector('[data-action=by-day]').click(); await settle();
        sr('c-kvell-teacher-card').querySelector('[data-action=change][data-id=ub-0124]').click(); await settle(); blurAll();` },
    { name: 'calendar-cycle', center: 'cycle', wide: `nav('Calendar'); await settle(); clickText('c-kvell-meetings', new RegExp('^' + named('Lead check-in'))); await settle(); blurAll();` },
    // D206, SHOW-602: the menu folded to icons, its counts as badges on them, at a computer's size only. The fold
    // is then forgotten, so the pictures after it open the menu as it always opens.
    { name: 'menu-folded', sizes: ['1440'], wide: `nav('Coverage'); await settle(); view('rooms'); await settle();
        sr('c-kvell-nav').querySelector('[data-action=fold]').click(); localStorage.removeItem('kvell.rail'); await settle();` },
    { name: 'coverage-week', wide: `nav('Coverage'); await settle(); view('week'); await settle();` },
    // D251: the month in words, no stripes, on a computer and a phone.
    { name: 'coverage-month', sizes: ['1440', '375'], wide: `nav('Coverage'); await settle(); view('month'); await settle();` },
    { name: 'calendar', wide: `nav('Calendar'); await settle();` },
    { name: 'rooms', wide: `nav('Rooms'); await settle();` },
    { name: 'teachers-person', wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Ellis Gorsemoor/); await settle(); ${sideShadows}` },
    // TEACH-669: the warning before erasing a person's details, the name not typed yet, so its button is unavailable.
    // HIST-34: the one general line of what may remain is said, in the answer's words.
    { name: 'teachers-erase', center: 'messy', sizes: ['1440', '375'], wide: `${eraseWarning}
        const may = sr('c-kvell-erase-person').querySelector('[data-part=may-remain]');
        if (!may || may.textContent.trim() !== 'Kvell removes the details it can find; names and numbers written another way, or shared with other people, may remain, and Kvell tells you what it knows it left.') throw new Error('TEACH-669: what may remain is not said');
        blurAll();` },
    // TEACH-669, HIST-34: a room renamed first to hold the person's name ("<their name> Room"): the warning names it, and
    // the screen it is renamed in, as the answer will.
    { name: 'teachers-erase-place', center: 'messy', sizes: ['1440'], wide: `nav('Teachers'); await settle();
        const gone = sr('c-kvell-teachers').querySelector('[data-group=inactive] button.kv-row'); if (!gone) throw new Error('no one inactive'); gone.click(); await settle();
        const who = sr('c-kvell-teacher-card').querySelector('[data-editor-title]').textContent.trim();
        nav('Rooms'); await settle(); sr('c-kvell-rooms').querySelector('button.kv-row[data-id=room-01]').click(); await settle();
        const name = sr('c-kvell-rooms').querySelector('input[data-field=name]'); name.value = who + ' ' + named('Room');
        name.dispatchEvent(new Event('input', { bubbles: true })); name.dispatchEvent(new Event('change', { bubbles: true })); await settle(); await settle();
        ${eraseWarning}
        const said = sr('c-kvell-erase-person').querySelector('[data-part=places]');
        const rooms = sheetSaid('rooms', 'rooms'); const want = 'Their name is in the ' + sheetSaid('room', 'room') + ' ' + who + ' ' + named('Room') + ', so it will stay there until you rename it in ' + rooms[0].toUpperCase() + rooms.slice(1) + '. Messages and history that mention it keep the old name.';
        if (!said || said.textContent.trim() !== want) throw new Error('TEACH-669: the room holding their name is not said as ' + JSON.stringify(want) + ': ' + (said && said.textContent));
        blurAll();` },
    // TEACH-670: their name typed and the erasure sent: the card reads "Former teacher", one line under it saying so (which
    // took the focus), with nothing that edits them and no "Erase this person".
    { name: 'teachers-erased', center: 'messy', sizes: ['1440'], wide: `${eraseWarning}
        const box = sr('c-kvell-erase-person'); const field = box.querySelector('[data-field=erase-name]');
        field.value = sr('c-kvell-teacher-card').querySelector('[data-editor-title]').textContent.trim(); field.dispatchEvent(new Event('input', { bubbles: true })); await settle();
        box.querySelector('[data-action=erase-yes]').click(); await settle(); await settle();
        const card = sr('c-kvell-teacher-card');
        if (card.querySelector('[data-editor-title]').textContent.trim() !== 'Former teacher') throw new Error('TEACH-670: the card does not read Former teacher');
        if (card.querySelector('[data-fold-section=erase]')) throw new Error('TEACH-670: Erase this person is still on the card');
        if (card.activeElement !== card.querySelector('[data-erased]')) throw new Error('TEACH-670: the line saying they were erased did not take the focus');
        blurAll();` },
    // TEACH-668: someone made inactive with their usual week still on: the section says what is in the way, with nothing to press.
    { name: 'teachers-erase-in-the-way', center: 'messy', sizes: ['1440'], wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Wynn Cloverdell/); await settle();
        const card = sr('c-kvell-teacher-card'); card.querySelector('[data-fold=role]').click(); await settle();
        card.querySelector('[data-field=active]').click(); await settle(); await settle();
        card.querySelector('[data-fold=role]').click(); await settle();
        card.querySelector('[data-fold=erase]').click(); await settle(); blurAll();
        const why = sr('c-kvell-erase-person').querySelector('[data-in-the-way]');
        if (!why || sr('c-kvell-erase-person').querySelector('[data-action=erase]')) throw new Error('TEACH-668: what is in the way is not said, or something is offered');` },
    // D216, TEACH-663, TEACH-664: a teacher's week under the top bar, their card beside it.
    { name: 'teacher-week', wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Ellis Gorsemoor/); await settle();
        clickText('c-kvell-teacher-card', /Open their week/); await settle(); blurAll();` },
    // The same weeks moved forward, at a phone's size (weekMoved).
    { name: 'today-week-moved', sizes: ['375'], wide: `${today} ${weekMoved}` },
    { name: 'teacher-week-moved', sizes: ['375'], wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Ellis Gorsemoor/); await settle();
        clickText('c-kvell-teacher-card', /Open their week/); await settle(); ${weekMoved}` },
    { name: 'room-week-moved', sizes: ['375'], wide: `nav('Rooms'); await settle(); sr('c-kvell-rooms').querySelector('button.kv-row[data-id=room-01]').click(); await settle();
        clickText('c-kvell-rooms', /^Open its week$/); await settle(); ${weekMoved}` },
    { name: 'time-off', wide: `nav('Time off'); await settle();` },
    // LEAVE-15, SHOW-71: the absences on a phone, stacked rows, nothing scrolled sideways.
    { name: 'time-off-absences', sizes: ['375'], wide: `nav('Time off'); await settle(); clickText('c-kvell-leave', /^Absences/); await settle(); blurAll();
        if (document.documentElement.scrollWidth > innerWidth) throw new Error('the absences run past the window');` },
    { name: 'to-send', wide: `nav('To send'); await settle();` },
    // SETUP-170, SETUP-172: a new Kvell opens on the box; "Start by hand" leaves the four cards, the center's open.
    { name: 'first-setup', center: 'empty', wide: '' },
    { name: 'first-setup-cards', center: 'empty', wide: `clickText('c-kvell-first-setup', /^Start by hand/); await settle();` },
    // People and access (docs/engineering/access-door.md), in the made-up center whose access Kvell keeps: a super admin's, one request
    // to decide, a removal, an ending and a stepping down before their yes, and what someone in charge of one department sees, which names no other.
    { name: 'people', center: 'access', wide: people },
    { name: 'people-decide', center: 'access', sizes: ['1440', '375'], wide: `${people} sr('c-kvell-people').querySelector('[data-action=look][data-id=ask-riley]').click(); await settle(); blurAll();` },
    { name: 'people-remove', center: 'access', sizes: ['1440', '375'], wide: `${people} sr('c-kvell-people').querySelector('[data-action=remove][data-id=jordan]').click(); await settle(); blurAll();` },
    { name: 'people-end', center: 'access', sizes: ['1440', '375'], wide: `${people} sr('c-kvell-people').querySelector('[data-action=end][data-user=lee]').click(); await settle(); blurAll();` },
    { name: 'people-step-down', center: 'access', sizes: ['1440', '375'], wide: `${people} sr('c-kvell-people').querySelector('[data-action=step-down]').click(); await settle(); blurAll();` },
    { name: 'people-name-out', center: 'access', sizes: ['1440', '375'], wide: `${people} sr('c-kvell-people').querySelector('[data-action=erase-name][data-id=chris]').click(); await settle(); blurAll();` },
    // Someone found by their whole name, in a department the super admin doesn't open: the warning, and nothing of where they work.
    { name: 'people-erase', center: 'access', sizes: ['1440', '375'], wide: findToErase('Frankie Hazelwick') },
    // What was done from the account, until a super admin has seen it: with "Seen", and to whoever it is about without.
    { name: 'people-to-see', center: 'access-named', sizes: ['1440', '375'], wide: `${people} if (!sr('c-kvell-people').querySelector('[data-to-see] [data-action=seen]')) throw new Error('nothing to say was seen');` },
    { name: 'people-ask', center: 'access-casey', sizes: ['1440', '375'], wide: `${people}
        const other = /After school|Fitness|Maple Community|Early childhood/.exec(deep(sr('c-kvell-people'), '*').map((e) => e.textContent).join(' ')); if (other) throw new Error('another department is named: ' + other[0]);` },
    // "Not available" (SHOW-820), in the made-up preschool where three people have a second job: Tuesday in Coverage, its pop-up with someone
    // chosen who isn't available, Wednesday's stand-ins, a person's week, and the times that may have changed as whoever opens both is told.
    { name: 'away-day', center: 'joined', sizes: ['1440', '375'], wide: awayDay },
    { name: 'away-pop-up', center: 'joined', sizes: ['1440', '375'], wide: awayPopUp },
    { name: 'away-stand-in', center: 'joined', sizes: ['1440', '375'], wide: `${today} const r = sr('c-kvell-home'); r.querySelector('[data-count=timeOff]').click(); await settle();
        [...r.querySelectorAll('button.out-name')].find((b) => /^Jo /.test(b.textContent)).click(); await settle(); blurAll();` },
    { name: 'away-out', center: 'joined', sizes: ['1440', '375'], wide: `${today} sr('c-kvell-home').querySelector('[data-count=timeOff]').click(); await settle(); blurAll();` },
    { name: 'away-teacher-week', center: 'joined', sizes: ['1440', '375'], wide: awayWeek },
    { name: 'away-card', center: 'joined', sizes: ['1440', '375'], wide: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Carmen Reedwell/); await settle();
        const fold = sr('c-kvell-teacher-card').querySelector('[data-fold="week"]'); if (fold.getAttribute('aria-expanded') !== 'true') fold.click(); await settle(); blurAll();` },
    { name: 'away-coverage-week', center: 'joined', sizes: ['1440', '375'], wide: `nav('Coverage'); await settle(); view('week'); await settle();` },
    { name: 'away-hours', center: 'joined', sizes: ['1440', '375'], wide: `nav('Time off'); await settle(); clickText('c-kvell-leave', /^Hours/); await settle(); const h = sr('c-kvell-payroll-hours'); [...h.querySelectorAll('[data-action=open]')].find((b) => /^Ana/.test(b.textContent)).click(); await settle(); blurAll();` },
    { name: 'away-older', center: 'joined-both', sizes: ['1440', '375'], wide: awayWeek },
    { name: 'away-older-pop-up', center: 'joined-both', sizes: ['1440', '375'], wide: awayPopUp },
    // One person in two departments: the two cards with an ID number still to choose, the card once joined, taking them apart asked about,
    // Role with the first and last day, and the warning before erasing someone with a job in both, on their card and on People and access.
    { name: 'person-two-cards', center: 'access-sam', sizes: ['1440', '375'], wide: `${bothCards} blurAll();
        if (!sr('c-kvell-one-person').querySelector('[data-action=join]').disabled) throw new Error('SHOW-852: yes can be said with no ID number chosen');` },
    { name: 'person-joined', center: 'access-sam', sizes: ['1440', '375'], wide: `${nowJoined} blurAll();` },
    { name: 'person-apart', center: 'access-sam', sizes: ['1440', '375'], wide: `${nowJoined} sr('c-kvell-also-works').querySelector('[data-action=two-people]').click(); await settle(); blurAll();
        if (!sr('c-kvell-also-works').querySelector('[data-action=apart]')) throw new Error('SHOW-853: taking them apart is not asked about');` },
    { name: 'person-days', center: 'access-sam', sizes: ['1440', '375'], wide: `${theirCard}
        const card = sr('c-kvell-teacher-card'); card.querySelector('[data-fold=role]').click(); await settle(); blurAll();
        if (!card.querySelector('[data-field=firstDay]') || !card.querySelector('[data-field=lastDay]')) throw new Error('SHOW-854: no first and last day');` },
    { name: 'person-erase', center: 'joined-both', sizes: ['1440', '375'], wide: `${goneFromBoth} nav('Teachers'); await settle(); sr('c-kvell-teachers').querySelector('[data-group=inactive] button.kv-row').click(); await settle();
        sr('c-kvell-teacher-card').querySelector('[data-fold=erase]').click(); await settle(); clickText('c-kvell-erase-person', /^Erase this person$/); await settle();
        ${namesOther("new RegExp('^They also work in ' + named('After school') + '[.]')")}` },
    { name: 'person-erase-people', center: 'joined-both', sizes: ['1440', '375'], wide: `${goneFromBoth} ${findToErase('Carmen Reedwell')}
        ${namesOther('/^They work in .+ and .+\\. Erasing takes their details away in both\\.$/')}` },
    // The move to it (docs/engineering/access-move.md), in made-up centers: an ordinary one, one where everything needs an answer, before the
    // yes and ready for it, and the check after it; then the two quiet lines of Setup, the move's and the one of a center one person runs.
    { name: 'move-ordinary', center: 'move-ordinary', sizes: ['1440', '375'], wide: move },
    { name: 'move', center: 'move', sizes: ['1440', '375'], wide: `${move} if (!sr('c-kvell-move').querySelector('[data-action=yes][aria-disabled=true]')) throw new Error('yes can be said with questions left');` },
    { name: 'move-ready', center: 'move-ready', sizes: ['1440', '375'], wide: `${move} if (sr('c-kvell-move').querySelector('[data-action=yes]').getAttribute('aria-disabled')) throw new Error("yes can't be said with everything answered");` },
    { name: 'move-done', center: 'move-done', sizes: ['1440', '375'], wide: move },
    { name: 'setup-move', center: 'move', sizes: ['1440', '375'], wide: `nav('Setup'); await settle(); sr('c-kvell-setup').querySelector('[data-action=open-move]').scrollIntoView({ block: 'center' }); await settle();` },
    { name: 'setup-one-admin', center: 'one-admin', sizes: ['1440', '375'], wide: `nav('Setup'); await settle(); if (deep(document, 'c-kvell-nav button').some((b) => /People and access/.test(b.textContent))) throw new Error('People and access is in the menu');
        sr('c-kvell-setup').querySelector('[data-action=let-someone]').scrollIntoView({ block: 'center' }); await settle();` },
    { name: 'setup', wide: `nav('Setup'); await settle(); ${setupTabsInView}` },
    // D262: History holds the day's changes, then Back up or move.
    { name: 'setup-history', wide: `nav('Setup'); await settle(); clickText('c-kvell-app', /^History$/); await settle();` },
    // With its first day chosen, so who returns shows (SHOW-162). Its tab is in the frame's top bar (D226).
    { name: 'setup-new-year', wide: `nav('Setup'); await settle(); clickText('c-kvell-app', /^New school year/); await settle();
        const field = sr('c-kvell-date-field').querySelector('input'); field.value = 'Aug 30, 2027';
        field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true })); await settle();` }
];

// `only`: the screens a size takes, when not all of them (a screen's own `sizes`, the sizes that take it). `host`: a header fixed over the top of the page,
// as Salesforce's is (138px, kvellSalesforceApp's --kv-host-top), so what sticks must stick below it.
const SQUEEZED = ['today', 'today-stand-in', 'coverage-day', 'teachers-person', 'teacher-week', 'time-off', 'setup'];
export const SIZES = [
    { key: '1440', width: 1440, height: 900 },
    { key: '1280', width: 1280, height: 720 },
    { key: '1024', width: 1024, height: 768, only: SQUEEZED },
    { key: '375', width: 375, height: 812, phone: true },
    { key: 'salesforce-1440', width: 1440, height: 900, host: 138, only: ['today', 'today-stand-in', 'teachers-person'] }
];

// D248: the key screens and both plans on paper. Each is opened at a computer's size, then laid out as the browser lays
// out a print: print media, at the width and height of a Letter page inside its half-inch margins (7.5 by 10 inches,
// PAPER). The picture is that print-styled view's top, 720 by 960, never split into pages. `pages`: how many Letter
// pages it must print to, counted from a real print. `spare`: the least room, in pixels, a one-page summary leaves at
// the page's foot. `text`: words that must show on paper. `center`: the preview's ?center=, as for the screens.
// Before the picture, PRINT_CLEAN fails the run if anything that only works on a screen shows, or anything runs past
// the paper's edge.
export const PAPER = { key: 'print-letter', width: 720, height: 960 };
const printPlan = (which) => `window.print = () => {}; ${today} const r = sr('c-kvell-home');
    const choice = r.querySelector('input[name=plan-which][value=${which}]'); choice.click(); choice.dispatchEvent(new Event('change')); await settle();
    r.querySelector('[data-panel=plan] [data-action=print]').click(); await wait(1500);`;
export const PRINTS = [
    // PRINT-9: This week as it reads, without the plan's choices.
    { name: 'today', steps: today },
    // PRINT-7: the browser's Print on the Day view prints the Daily summary for the date shown.
    { name: 'coverage-day', steps: `nav('Coverage'); await settle(); view('rooms'); await settle(); window.dispatchEvent(new Event('beforeprint')); await settle();`, pages: 1, spare: 48 },
    // SETUP-820: the Daily summary of a day with someone planned who isn't available says so, and no more.
    { name: 'away-summary', center: 'joined', steps: `${awayDay} window.dispatchEvent(new Event('beforeprint')); await settle();`, text: ['Not available', 'Ana Fernsby'], pages: 1 },
    { name: 'coverage-week', steps: `nav('Coverage'); await settle(); view('week'); await settle();` },
    { name: 'coverage-month', steps: `nav('Coverage'); await settle(); view('month'); await settle();` },
    { name: 'calendar', steps: `nav('Calendar'); await settle();` },
    // PRINT-8: every room, wrapped to the page; PRINT-1: the choices as one line, the age groups and rooms lists open.
    { name: 'rooms', steps: `nav('Rooms'); await settle(); window.dispatchEvent(new Event('beforeprint')); await settle();`, text: ['Every day · All age groups', 'used by 3 rooms', '8 children'] },
    // PRINT-1: a link whose words are content prints as words: Needs you's names, never blank rows.
    { name: 'teachers', steps: `nav('Teachers'); await settle();`, text: ['Needs you', 'No way to message', 'Cam Gorsemoor'] },
    // PRINT-3: the person chosen prints alone.
    // PRINT-3: a chosen teacher's card alone, every section opened by the browser's Print.
    { name: 'teachers-person', steps: `nav('Teachers'); await settle(); clickText('c-kvell-teachers', /^Ellis Gorsemoor/); await settle(); window.dispatchEvent(new Event('beforeprint')); await settle();`, text: ['Week', 'Contact', 'Email', 'Role', 'Name (required)'] },
    { name: 'time-off', steps: `nav('Time off'); await settle();` },
    { name: 'to-send', steps: `nav('To send'); await settle();` },
    { name: 'setup', steps: `nav('Setup'); await settle();` },
    // PRINT-1: History's chips left off, the area chosen printed as one line.
    { name: 'history', steps: `nav('Setup'); await settle(); deep(document, '[role=tab][data-section=history]')[0].click(); await settle();`, text: ['Show: All'] },
    // SETUP-9, SETUP-76: This week's Print, both plans, in the demo center.
    { name: 'plan-all-rooms', steps: printPlan('all') },
    { name: 'plan-summary', steps: printPlan('summary'), pages: 1, spare: 48 },
    // PRINT-6: the Daily summary of a center of about 30 rooms on one page, in the 30-room test fixture (the preview's
    // demo before D274, opened only by this key outside the trial, never in the picker).
    { name: 'plan-summary-thirty-rooms', center: 'thirty-rooms', steps: printPlan('summary'), pages: 1, spare: 48 }
];

// PRINT-1, PRINT-8: on paper nothing that only works on a screen shows (the page's own header over Kvell included), and
// nothing is cut off at the paper's edge, the page's or a box's that scrolls sideways on screen.
export const PRINT_CLEAN = `const screenOnly = 'c-kvell-nav, .toolbar, .view-bar, .screen-head, .saved-line, c-kvell-search, input[type=search], .kv-button, .kv-tabs, [role=tablist], [role=radiogroup], .filter-row, .kv-popover, .kv-screen-only, .kv-link_back, .kv-side-actions, [aria-modal=true], body > .bar';
    const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const shown = [...document.querySelectorAll('body > .bar'), ...deep(document, screenOnly)].filter(seen);
    if (shown.length) throw new Error('PRINT-1: on paper, ' + [...new Set(shown.map((e) => (e.className || e.tagName.toLowerCase()) + ' "' + e.textContent.trim().slice(0, 30) + '"'))].join('; '));
    const arrows = deep(document, '.kv-link_forward, .kv-fold-head').filter((e) => seen(e) && getComputedStyle(e, '::after').content !== 'none');
    if (arrows.length) throw new Error('PRINT-1: an arrow on paper: ' + arrows.map((e) => '"' + e.textContent.trim().slice(0, 30) + '"').join('; '));
    const blank = deep(document, 'li').filter((e) => seen(e) && !e.innerText.trim());
    if (blank.length) throw new Error('PRINT-1: ' + blank.length + ' row(s) print empty, in ' + [...new Set(blank.map((e) => e.parentElement?.className || 'a list'))].join(', '));
    if (document.documentElement.scrollWidth > innerWidth + 1) throw new Error('PRINT-8: the page runs ' + (document.documentElement.scrollWidth - innerWidth) + 'px past the paper');
    const cut = deep(document, '*').filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1 && seen(e) && e.clientWidth > 0);
    if (cut.length) throw new Error('PRINT-8: cut off at the paper\\'s edge: ' + cut.map((e) => e.className || e.tagName.toLowerCase()).join(', '));`;
