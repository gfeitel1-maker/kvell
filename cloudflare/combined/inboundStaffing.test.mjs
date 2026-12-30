import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewStaff } from './inboundStaffing.ts';
import { campProfile, deskProfile } from './department.ts';

function host(source) {
    const scope = { actor: 'director', installation: 'synthetic', department: 'camp', source };
    return {
        ...scope, profile: campProfile, roles: ['Counselor', 'Unit head'], groups: ['Maples'],
        grant: { ...scope, operation: 'previewStaff' },
    };
}

const first = { name: 'Sky Blue', role: 'Unit head', group: 'Maples' };
const second = { name: 'Sky Blue', role: 'Counselor' };
const batch = { version: 1, staff: [first, second] };
const file = 'Group\tName\tJob / role\r\nmaples\tSky Blue\tunit HEAD\r\n\tSky Blue\tCounselor';

for (const [source, input] of [['file', file], ['api', batch]]) {
    test(source + ' requires scoped permission before checking any rows', () => {
        const target = host(source);
        const wrong = [{ actor: 'other' }, { actor: ' ' }, { operation: 'open' }, { installation: 'other' },
            { department: 'desk' }, { source: source === 'file' ? 'api' : 'file' }];
        for (const grant of [null, ...wrong.map(change => ({ ...target.grant, ...change }))]) {
            for (const body of [input, null])
                assert.deepEqual(previewStaff({ ...target, grant }, body), { status: 'denied' });
        }
        assert.deepEqual(previewStaff({ ...target, profile: deskProfile }, input), { status: 'denied' });
    });

    test(source + ' keeps namesakes separate and verified matches pending human review on retry', () => {
        const target = host(source);
        const expected = { status: 'review', batch, pendingHumanConfirmation: [] };
        assert.deepEqual(previewStaff(target, input), expected);
        const verified = { ...target, verifiedMatches: [2] };
        const result = previewStaff(verified, input);
        assert.deepEqual(result, { ...expected, pendingHumanConfirmation: [2] });
        result.batch.staff[0].name = 'Changed draft';
        assert.deepEqual(previewStaff(verified, input), { ...expected, pendingHumanConfirmation: [2] });
        assert.deepEqual(previewStaff({ ...verified, verifiedMatches: [3] }, input), { status: 'invalid' });
        assert.deepEqual(previewStaff(target, input), expected);
    });

    test(source + ' rejects ambiguous destinations and roles without returning any staff', () => {
        for (const [field, choices] of [['group', { groups: ['Maples', 'Maples'] }],
            ['role', { roles: ['Unit head', 'Unit head', 'Counselor'] }]]) {
            assert.deepEqual(previewStaff({ ...host(source), ...choices }, input), { status: 'check', row: 1, field });
        }
    });
}

test('file uses department vocabulary and rejects unexpected scheduling or identity columns', () => {
    const target = { ...host('file'), profile: { ...campProfile, words: { ...campProfile.words, room: 'team' } } };
    assert.deepEqual(previewStaff(target, file.replace('Group', 'Team')).batch, batch);
    for (const extra of ['Day', 'Repeats', 'Verified ID', 'Confirm link'])
        assert.deepEqual(previewStaff(target, 'Name\tRole\t' + extra + '\nSky\tCounselor\t1'), { status: 'invalid' });
    assert.deepEqual(previewStaff(target, 'Sky\tCounselor\tUnknown'), { status: 'check', row: 1, field: 'group' });
});

test('API refuses injected authority, schedules, malformed batches and invalid labels, then recovers', () => {
    const target = host('api');
    for (const body of [file, null, { ...batch, version: 2 }, { ...batch, actor: 'director' },
        { ...batch, staff: [] }, { ...batch, staff: Array(501).fill(first) }])
        assert.deepEqual(previewStaff(target, body), { status: 'invalid' });
    for (const [field, change] of [['row', { verifiedId: '1' }], ['row', { confirmed: true }],
        ['row', { day: 'Monday' }], ['row', { repeats: true }], ['name', { name: 'A\nB' }],
        ['name', { name: 'A'.repeat(76) }], ['role', { role: 'counselor' }], ['group', { group: 1 }]]) {
        assert.deepEqual(previewStaff(target, { version: 1, staff: [first, { ...second, ...change }] }),
            { status: 'check', row: 2, field });
    }
    for (const group of [null, '', undefined])
        assert.deepEqual(previewStaff(target, { version: 1, staff: [first, { ...second, group }] }).batch, batch);
    assert.equal(previewStaff(target, { version: 1, staff: Array(500).fill(first) }).batch.staff.length, 500);
});
