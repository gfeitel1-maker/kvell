const fs = require('node:fs');
const read = path => fs.readFileSync(path, 'utf8');
const component = name => read('core/screens/lwc/' + name + '/' + name + '.html');
const css = () => read('core/screens/lwc/kvellStyles/kvellStyles.css');
test('phone and desktop each own one date control, queue actions cannot displace it', () => {
    const app = component('kvellApp');
    expect(app.match(/aria-label=\{barDates.group\}/g)).toHaveLength(2);
    expect(app).toContain('lwc:if={toolbarActions}');
    expect(app).not.toContain('menu-caption');
    expect(css()).toContain('.kv-frame-date .step');
});
test('daily and weekly rows share their box, label and detail', () => {
    expect(css()).toMatch(/\.kv-staff-row\s*\{[^}]*box-sizing: border-box;[^}]*min-height: var\(--kv-target-touch\)/);
    expect(read('cloudflare/combined/staffSummary.ts')).not.toMatch(/style=|kv-fold-head/);
});

test('page navigation owns actions before the strip and records stay flat', () => {
    const app = component('kvellApp');
    expect(app).toMatch(/<nav [^>]*data-surface="PageSurface"[^>]*>\s*<c-kvell-board-tools[^>]*kv-queue-actions/);
    expect(app.indexOf('kv-queue-actions')).toBeLessThan(app.indexOf('queue-week='));
    for (const name of ['kvellSchoolYear','kvellToSend','kvellLeave']) {
        expect(component(name)).toContain('data-surface="RecordList"');
    }
    expect(css()).toMatch(/\[data-surface="RecordList"\][^{]*\{[^}]*background: transparent;[^}]*box-shadow: none;/);
});
