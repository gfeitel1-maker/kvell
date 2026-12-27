// Synthetic in-tab example. Never persist staff or contact a scheduling service.
type Engine = {
    change(op: number, id: number, v: number, d: number): number;
    camp_read(key: number, id: number, d: number): number;
};
const { instance } = await WebAssembly.instantiateStreaming(fetch('/camp.wasm'));
const engine = instance.exports as unknown as Engine;
const get = (key: number, i = 0, d = 0) => engine.camp_read(key, i, d) >>> 0;
const el = (id: string) => document.getElementById(id)!;
// Command and field IDs follow the tiny Camp ABI in door/examples/camp.rs.
const err = [
    '',
    'Check this selection.',
    'Camp is closed.',
    'Refresh availability before assigning this person.',
    'Unavailable on Wednesday.',
    'Only the owner can do this.',
    'Complete the review first.',
    'Cancel time off before assigning this person.',
    'Confirm this link first.',
];
function act(op: number, i = 0, v = 0, d = 0) {
    const code = engine.change(op, i, v, d);
    if (code) throw new Error(err[code]);
}
const off = 4294967295;
const datesOfSeason = Array.from(
    { length: 40 },
    (_, d) => new Date(Date.UTC(2026, 6, 6 + Math.floor(d / 5) * 7 + (d % 5))),
);
const labelDay = (d: number) =>
    datesOfSeason[d].toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
let week = 0;
const weekDays = (w: number) =>
    datesOfSeason
        .slice(w * 5, w * 5 + 5)
        .map((d) => d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) + ' ' + d.getUTCDate());
let days = weekDays(0);
function weeks() {
    return (
        '<div class="tabs">' +
        Array.from({ length: 8 }, (_, i) => tab('Week ' + (i + 1), 'week:' + i, week === i)).join('') +
        '</div>'
    );
}
const roles = ['Counselor', 'Unit head', 'Director', 'Specialist', 'Counselor in training'];
let camp = 'Willow Day Camp',
    start = '08:30',
    end = '16:30',
    breaks = 0;
const units = ['Sprouts', 'Trailblazers'];
const groups = [
    { name: 'Acorns', unit: 0 },
    { name: 'Maples', unit: 0 },
    { name: 'Oaks', unit: 1 },
];
const staff: { name: string; role: string }[] = [];
const log: string[] = [];
const timeline: string[] = [];
function remember() {
    while (timeline.length < get(10)) {
        const i = timeline.length;
        timeline.push(row(labelDay(get(11, i, 1)) + ' · ' + person(get(11, i)), group(get(11, i, 2))));
    }
}
let day = 0,
    page = 'This week',
    message = '',
    draft = '',
    pasted = '',
    pending = -1;
function add(name: string, role: string, g: number) {
    act(2, 0, g);
    staff.push({ name, role });
}
groups.forEach(() => act(1));
add('Robin West', 'Unit head', 1);
add('Drew Fox', 'Counselor', 1);
add('Kai Bell', 'Counselor', 2);
add('Ari Lane', 'Unit head', 3);
add('Jo Park', 'Specialist', 0);
for (let d = 0; d < 5; d++)
    for (let i = 0; i < 4; i++) act(3, i, i === 1 && d === 1 ? off : i === 3 && d === 2 ? 0 : get(8, i), d);
act(13, 0, 1);
act(4, 3, 1);
act(6, 3);
act(13);
const esc = (v: string) =>
    v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const person = (i: number) => esc(staff[i].name);
const group = (g: number) => (g === off ? 'Time off' : g ? esc(groups[g - 1].name) : 'Unassigned');
const job = (i: number, d = day) => get(9, i, week * 5 + d);
const card = (title: string, body: string) =>
    `<article class="kv-card"><h2 class="kv-title">${title}</h2>${body}</article>`;
const row = (a: string, b = '') => `<div class="row"><strong>${a}</strong>${b}</div>`;
const btn = (label: string, action: string, cls = 'kv-button kv-button_secondary') =>
    `<button class="${cls}" data-action="${action}">${label}</button>`;
const tab = (s: string, a: string, current: boolean) =>
    `<button class="plain" aria-current="${current}" data-action="${a}">${s}</button>`;
const nav = (list: string[]) => list.map((s) => tab(s, 'go:' + s, page === s)).join('');
const select = (label: string, key: string, opts: string[], value: number) =>
    `<label>${label}<select class="kv-select" name="${key}">${opts.map((s, i) => `<option value="${i}" ${i === value ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>`;
const field = (label: string, key: string, value = '', type = 'text') =>
    `<label>${label}<input class="kv-input" required maxlength="75" type="${type}" name="${key}" value="${esc(value)}"></label>`;
const form = (a: string, body: string, label = 'Save') =>
    `<form data-action="${a}">${body}<button class="kv-button">${label}</button></form>`;
const expand = (title: string, detail: string, body: string) =>
    `<details><summary><b>${title}</b><span>${detail}</span></summary>${body}</details>`;
const picks = () => ['Unassigned', ...groups.map((g) => g.name)];
const dates = () => '<div class="tabs">' + days.map((d, i) => tab(d, 'day:' + i, day === i)).join('') + '</div>';
function roster(d: number) {
    const away = staff.map((_, i) => (job(i, d) === off ? person(i) : '')).filter(Boolean);
    return (
        groups
            .map((g, k) =>
                row(
                    esc(g.name),
                    staff
                        .map((_, i) => (job(i, d) === k + 1 ? person(i) : ''))
                        .filter(Boolean)
                        .join(', ') || '<small>No assignment</small>',
                ),
            )
            .join('') + (away.length ? row('Time off', away.join(', ')) : '')
    );
}
function matrix() {
    return card(
        'Who is where this week',
        units
            .map(
                (u, k) =>
                    '<h3 class="kv-title">' +
                    esc(u) +
                    '</h3>' +
                    groups
                        .map((g, n) =>
                            g.unit === k
                                ? expand(
                                      esc(g.name),
                                      staff.filter((_, i) => days.some((_, d) => job(i, d) === n + 1)).length + ' staff',
                                      days
                                          .map((d, j) =>
                                              row(
                                                  d,
                                                  staff
                                                      .map((_, i) => (job(i, j) === n + 1 ? person(i) : ''))
                                                      .filter(Boolean)
                                                      .join(', ') || 'No assignment',
                                              ),
                                          )
                                          .join(''),
                                  )
                                : '',
                        )
                        .join(''),
            )
            .join(''),
    );
}
function board() {
    return (
        dates() +
        card('Group coverage · ' + days[day], roster(day)) +
        card(
            'Assignments',
            staff
                .map((p, i) =>
                    job(i) === off
                        ? row(person(i), 'Time off ' + btn('Cancel time off', 'clear:' + i))
                        : form(
                              'assign:' + i,
                              select(p.name, 'group', picks(), job(i)) +
                                  select('Apply to', 'span', ['This day', 'Whole week'], 0) +
                                  '<small>' +
                                  esc(p.role) +
                                  '</small>',
                              'Apply',
                          ),
                )
                .join(''),
        )
    );
}
function edit(i: number) {
    const p = staff[i];
    return form(
        'staff:' + i,
        field('Name', 'name', p?.name) +
            select('Job / role', 'role', roles, p ? roles.indexOf(p.role) : 0) +
            select('Home group', 'group', picks(), p ? get(8, i) : 0),
        p ? 'Save' : 'Add staff',
    );
}
function people() {
    return (
        card(
            'Staff · ' + staff.length,
            '<p>Home groups are optional. Set daily staffing in Coverage.</p>' +
                staff.map((p, i) => expand(person(i), esc(p.role) + ' · ' + group(get(8, i)), edit(i))).join('') +
                expand('Add staff', '', edit(staff.length)),
        ) + card('Intake', btn('Import staff', 'go:Import'))
    );
}
function structure() {
    return (
        units
            .map((u, i) =>
                card(
                    esc(u),
                    form('unit:' + i, field('Unit', 'name', u), 'Rename') +
                        groups
                            .map((g, k) =>
                                g.unit === i
                                    ? expand(
                                          esc(g.name),
                                          staff.filter((_, n) => get(8, n) === k + 1).length + ' staff',
                                          form(
                                              'group:' + k,
                                              field('Group', 'name', g.name) + select('Unit', 'unit', units, i),
                                          ),
                                      )
                                    : '',
                            )
                            .join('') +
                        form(
                            'group:' + groups.length,
                            field('New group', 'name') + select('Unit', 'unit', units, i),
                            'Add group',
                        ),
                ),
            )
            .join('') + card('New unit', form('unit:' + units.length, field('Name', 'name'), 'Add unit'))
    );
}
function intake() {
    return card(
        'Import staff',
        '<p>Paste fictional rows from Excel. Use Name, Job / role and optional Group, separated by tabs. Each row creates a separate job. Link people separately in Owner review.</p>' +
            '<div class="tabs">' +
            btn('Use example', 'example') +
            '<a download="camp-staff.tsv" href="data:text/tab-separated-values,Name%09Job%20%2F%20role%09Group%0A">Download template</a></div>' +
            form(
                'paste',
                '<label>Staff rows<textarea class="kv-textarea" name="rows" required maxlength="24000">' +
                    esc(pasted) +
                    '</textarea></label>',
                'Check rows',
            ) +
            (draft ? form('commit', draft, 'Add to staff') : ''),
    );
}
function future() {
    return (
        datesOfSeason
            .map((_, d) => {
                const assigned = staff
                    .map((p, i) => {
                        const g = get(9, i, d);
                        return !g || g === off ? '' : person(i) + ' · ' + group(g);
                    })
                    .filter(Boolean);
                return assigned.length ? row(labelDay(d), assigned.join(', ')) : '';
            })
            .join('') || '<p>No future assignments.</p>'
    );
}
function owner() {
    if (!get(3))
        return card(
            get(1) ? 'Scheduling closed for recovery' : get(2) ? 'Camp disabled' : 'Owner review',
            '<p>Switch to the owner example to manage links, recovery and departments.</p>',
        );
    if (get(1))
        return card(
            'Reconcile before reopening',
            '<p>Scheduling is closed. Verify each restored link.</p>' +
                staff
                    .map((_, i) =>
                        get(5, i)
                            ? row(person(i) + ' ↔ ECLC example ' + (i + 1), btn('Confirm restored link', 'restore:' + i))
                            : '',
                    )
                    .join('') +
                btn('Reopen Camp', 'reopen'),
        );
    if (get(2)) return card('Camp is disabled', btn('Enable Camp', 'enable'));
    return (
        card(
            'Review job links',
            '<p>These fictional ECLC candidates have verified IDs. Confirm each match yourself. The second job occupies Wednesday.</p>' +
                staff
                    .map((_, i) =>
                        row(
                            person(i) + ' · #' + (i + 1),
                            get(6, i)
                                ? get(7, i)
                                    ? btn('Refresh availability', 'refresh:' + i)
                                    : btn('Simulate stale availability', 'stale:' + i)
                                : pending === i
                                  ? 'ECLC #' + (i + 1) + btn('Confirm link', 'link:' + i) + btn('Keep separate', 'decline')
                                  : btn('Review match', 'match:' + i),
                        ),
                    )
                    .join(''),
        ) +
        card(
            'Recovery rehearsal',
            '<p>Close scheduling and reconcile the current sample links. This exercise uses the active roster in this tab.</p>' +
                btn('Start reconciliation', 'recover'),
        ) +
        card(
            'Disable Camp',
            '<p>Review assignments across the season. Disabling preserves assignments and history.</p>' +
                future() +
                btn('I reviewed future work', 'review') +
                (get(4) ? btn('Disable Camp', 'disable') : ''),
        )
    );
}
function view() {
    if (page === 'History')
        return card('Activity', log.map((s) => row(esc(s))).join('') + [...timeline].reverse().join(''));
    if (page === 'Owner review' || get(1) || get(2)) return owner();
    if (page === 'Calendar')
        return card(
            'Staff by day',
            staff
                .map((p, i) =>
                    expand(
                        person(i),
                        esc(p.role),
                        days.map((d, k) => row(d, group(job(i, k)) + btn('Edit', 'edit:' + k))).join(''),
                    ),
                )
                .join(''),
        );
    if (page === 'Coverage') return board();
    if (page === 'Staff') return people();
    if (page === 'Groups') return structure();
    if (page === 'Import') return intake();
    if (page === 'Setup')
        return (
            card(
                'Your Camp',
                '<p>Summer 2026 · July 6 to August 28 · Monday through Friday</p>' +
                    form(
                        'setup',
                        field('Camp name', 'name', camp) +
                            field('Starts', 'start', start, 'time') +
                            field('Ends', 'end', end, 'time') +
                            select(
                                'Breaks',
                                'breaks',
                                ['No breaks', '15 minutes', '30 minutes', '45 minutes', '60 minutes'],
                                breaks,
                            ),
                    ),
            ) +
            card('Set up your team', '<div class="tabs">' + nav(['Groups', 'Staff', 'Import', 'Owner review']) + '</div>')
        );
    if (page === 'Time off')
        return (
            dates() +
            card(
                'Full-day time off',
                staff
                    .map((_, i) =>
                        row(
                            person(i),
                            job(i) === off ? btn('Cancel time off', 'clear:' + i) : btn('Mark off', 'away:' + i),
                        ),
                    )
                    .join(''),
            )
        );
    if (page === 'To send' && staff.some((_, i) => job(i) > 0 && job(i) !== off && (get(7, i) || (get(6, i) && day === 2))))
        return (
            dates() +
            card(
                'Check availability',
                '<p>Refresh availability and resolve conflicts before sharing this day.</p>' +
                    btn('Check coverage', 'go:Coverage'),
            )
        );
    if (page === 'To send')
        return (
            dates() +
            card(
                'Daily staffing summary',
                '<p>' +
                    esc(camp) +
                    ' · ' +
                    labelDay(week * 5 + day) +
                    ' · ' +
                    start +
                    '–' +
                    end +
                    '</p>' +
                    roster(day) +
                    btn('Print', 'print') +
                    btn('Copy summary', 'copy') +
                    '<p>Preview only. No messages are sent.</p>',
            )
        );
    return (
        '<div class="grid">' +
        days.map((d, i) => card(labelDay(week * 5 + i), roster(i) + btn('Edit coverage', 'edit:' + i))).join('') +
        '</div>' +
        matrix() +
        card(
            'Without a home group',
            staff.map((_, i) => (!get(8, i) ? row(person(i), btn('Edit staff', 'editstaff:' + i)) : '')).join('') ||
                '<p>All staff have home groups.</p>',
        )
    );
}
function show() {
    remember();
    el('side').innerHTML =
        '<h2 class="kv-title">Daily work · Camp</h2><nav>' +
        nav(['This week', 'Coverage', 'Calendar', 'Time off', 'To send']) +
        '</nav><h2 class="kv-title">Demo center</h2><nav><a href="/">Early childhood</a>' +
        '<strong><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 20 14 3M21 20 10 3M2 20h20M9 20l3-6 3 6"/></svg> Camp</strong><div class="branch">' +
        nav(['Groups', 'Staff', 'Setup', 'Import']) +
        '</div>' +
        nav(['History', 'Owner review']) +
        '</nav>';
    el('title').innerHTML =
        '<div class="spread"><h1>' +
        esc(page) +
        '</h1><small>' +
        esc(camp) +
        ' · ' +
        labelDay(week * 5) +
        ' – ' +
        labelDay(week * 5 + 4) +
        ' · ' +
        start +
        '–' +
        end +
        ' · ' +
        (breaks ? breaks * 15 + ' min breaks' : 'No breaks') +
        '</small></div>';
    el('access').textContent = get(3) ? 'Owner · switch' : 'Director · switch';
    el('notice').textContent = message;
    el('content').innerHTML =
        (!get(1) && !get(2) && ['This week', 'Calendar', 'Coverage', 'Time off', 'To send'].includes(page) ? weeks() : '') +
        view();
}
let batch: { name: string; role: string; group: number }[] = [];
function checkRows() {
    draft = '';
    batch = [];
    const rows = pasted
        .trim()
        .split(/\r?\n/)
        .map((s) => s.split('\t').map((v) => v.trim()));
    if (rows[0][0].toLowerCase() === 'name' && /role|job/i.test(rows[0][1])) rows.shift();
    if (!rows.length || rows.length > 100) throw new Error('Use 1 to 100 rows.');
    batch = rows.map(([name, role, g, ...extra], i) => {
        const k = g ? picks().indexOf(g) : 0;
        if (extra.length || name.length > 75 || !name || !role)
            throw new Error('Check row ' + (i + 1) + '. Enter a name and job, plus an optional group.');
        return { name, role, group: k };
    });
    draft = batch
        .map(
            (b, i) =>
                '<div class="row intake"><strong>' +
                esc(b.name) +
                '</strong>' +
                select(
                    'Job / role',
                    'role' + i,
                    [...roles, 'Check ' + b.role],
                    roles.includes(b.role) ? roles.indexOf(b.role) : roles.length,
                ) +
                select('Group', 'group' + i, [...picks(), 'Check group'], b.group < 0 ? picks().length : b.group) +
                '</div>',
        )
        .join('');
}
function action(a: string, f = new FormData()) {
    const [op, x] = a.split(':');
    const i = Number(x);
    const val = (k: string) => String(f.get(k) ?? '').trim();
    const name = val('name');
    message = '';
    switch (op) {
        case 'go':
            page = x === 'Camp' ? 'This week' : x;
            pending = -1;
            draft = '';
            batch = [];
            break;
        case 'week':
            week = i;
            days = weekDays(i);
            day = 0;
            break;
        case 'editstaff':
            page = 'Staff';
            break;
        case 'day':
            day = i;
            break;
        case 'edit':
            day = i;
            page = 'Coverage';
            break;
        case 'access':
            act(13, 0, 1 - get(3));
            pending = -1;
            break;
        case 'print':
            window.print();
            return;
        case 'copy':
            navigator.clipboard
                .writeText(
                    [camp, labelDay(week * 5 + day), ...staff.map((p, n) => p.name + ' · ' + group(job(n)))].join('\n'),
                )
                .then(() => {
                    el('notice').textContent = 'Summary copied.';
                })
                .catch(() => {
                    el('notice').textContent = 'Clipboard unavailable. Use Print.';
                });
            return;
        case 'match':
            pending = i;
            break;
        case 'decline':
            pending = -1;
            break;
        case 'link':
            if (pending !== i) throw new Error(err[8]);
            act(4, i, 1);
            pending = -1;
            message = 'Linked. Refresh availability before assigning.';
            break;
        case 'refresh':
            act(6, i);
            message =
                'Availability refreshed. Wednesday is unavailable.' +
                (job(i, 2) > 0 && job(i, 2) !== off ? ' Reassign Wednesday coverage.' : '');
            break;
        case 'stale':
            act(5, i);
            message = 'Assignments blocked until refreshed.';
            break;
        case 'recover':
            act(7);
            break;
        case 'restore':
            act(8, i, 1);
            break;
        case 'reopen':
            act(9);
            message = 'Reopened. Refresh linked staff before assigning.';
            break;
        case 'review':
            act(10);
            message = 'Review complete. Disable below or continue scheduling.';
            break;
        case 'disable':
            act(11);
            log.unshift('Camp disabled after review');
            break;
        case 'enable':
            act(12);
            log.unshift('Camp enabled');
            break;
        default:
            if (get(1) || get(2)) throw new Error(err[2]);
            if (['group', 'unit', 'setup', 'staff'].includes(op) && !name) throw new Error('Enter a name.');
            switch (op) {
                case 'assign':
                    if (val('span') === '1') act(15, i, +val('group'), week * 5);
                    else act(3, i, +val('group'), week * 5 + day);
                    message = 'Assignment updated.';
                    break;
                case 'away':
                    act(3, i, off, week * 5 + day);
                    message = 'Time off saved. Previous group removed for this day.';
                    break;
                case 'clear':
                    act(16, i, 0, week * 5 + day);
                    message = 'Available for reassignment.';
                    break;
                case 'setup':
                    if (val('start') >= val('end')) throw new Error('Choose a later closing time.');
                    camp = name;
                    start = val('start');
                    end = val('end');
                    breaks = +val('breaks');
                    message = 'Camp settings saved.';
                    break;
                case 'staff': {
                    const role = roles[+val('role')],
                        g = +val('group');
                    if (i === staff.length) add(name, role, g);
                    else {
                        act(14, i, g);
                        staff[i] = { name, role };
                    }
                    message = 'Staff saved.';
                    break;
                }
                case 'unit':
                    if (units.some((u, k) => k !== i && u.toLowerCase() === name.toLowerCase()))
                        throw new Error('That unit already exists.');
                    units[i] = name;
                    break;
                case 'group':
                    if (
                        ['unassigned', 'time off'].includes(name.toLowerCase()) ||
                        groups.some((g, k) => k !== i && g.name.toLowerCase() === name.toLowerCase())
                    )
                        throw new Error('Choose a unique group name.');
                    if (i === groups.length) act(1);
                    groups[i] = { name, unit: +val('unit') };
                    break;
                case 'example':
                    pasted = 'Alex Reed\tUnit head\t' + groups[0].name + '\nSam Lee\tCounselor';
                    checkRows();
                    break;
                case 'paste':
                    pasted = val('rows');
                    checkRows();
                    break;
                case 'commit': {
                    if (!batch.length) throw new Error('Check the rows first.');
                    const accepted = batch.map((b, n) => {
                        const r = val('role' + n),
                            g = val('group' + n);
                        if (!r || !g || !roles[+r] || !picks()[+g])
                            throw new Error('Check the role and group on row ' + (n + 1) + '. Nothing added.');
                        return { name: b.name, role: roles[+r], group: +g };
                    });
                    accepted.forEach((b) => add(b.name, b.role, b.group));
                    message = batch.length + ' jobs added. No links created.';
                    draft = pasted = '';
                    batch = [];
                    page = 'Staff';
                    break;
                }
                default:
                    return;
            }
    }
    el('side').classList.remove('open');
    el('menu').setAttribute('aria-expanded', 'false');
    show();
    if (op === 'editstaff') {
        const panel = el('content').querySelectorAll('details')[i];
        panel.open = true;
        panel.scrollIntoView({ block: 'center' });
    }
    if (message || op === 'go' || op === 'edit') window.scrollTo(0, 0);
}
function run(a: string, f?: FormData) {
    try {
        action(a, f);
    } catch (e) {
        el('notice').textContent = e instanceof Error ? e.message : 'Check this action.';
        el('notice').scrollIntoView({ block: 'nearest' });
    }
}
document.addEventListener('submit', (e) => {
    e.preventDefault();
    const target = e.target as HTMLFormElement;
    run(target.dataset.action!, new FormData(target));
});
document.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    if (target) run(target.dataset.action!);
});
document.addEventListener('input', (e) => {
    if ((e.target as HTMLElement).matches('textarea')) {
        draft = '';
        batch = [];
        document.querySelector('form[data-action="commit"]')?.remove();
    }
});
el('access').onclick = () => run('access');
el('menu').onclick = () => el('menu').setAttribute('aria-expanded', String(el('side').classList.toggle('open')));
show();
export {};
