import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advisoriesOf, allowProblems, unwaived } from './audit.mjs';

const URL_A = 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc';
const URL_B = 'https://github.com/advisories/GHSA-dddd-eeee-ffff';
const report = {
    vulnerabilities: {
        one: { via: [{ source: 1, name: 'one', url: URL_A, severity: 'high' }] },
        two: { via: ['one', { source: 2, name: 'two', url: URL_B, severity: 'critical' }] },
        low: { via: [{ source: 3, name: 'low', url: 'https://github.com/advisories/GHSA-gggg-hhhh-iiii', severity: 'moderate' }] }
    },
    metadata: { vulnerabilities: {} },
};
const TODAY = '2026-12-20';

test('reads each advisory once from npm audit --json', () => {
    assert.deepEqual(advisoriesOf(report).map((a) => a.id), ['GHSA-aaaa-bbbb-cccc', 'GHSA-dddd-eeee-ffff', 'GHSA-gggg-hhhh-iiii']);
});

test('high and critical fail unless waived; moderate never does', () => {
    assert.deepEqual(unwaived(advisoriesOf(report), [], TODAY).map((a) => a.name), ['one', 'two']);
    const allow = [{ id: URL_A, reason: 'dev tool only', expires: '2027-01-31' }, { id: 'ghsa-dddd-eeee-ffff', reason: 'unused path', expires: TODAY }];
    assert.deepEqual(unwaived(advisoriesOf(report), allow, TODAY), []);
    assert.deepEqual(allowProblems(allow, TODAY), []);
});

test('an expired or incomplete waiver fails and no longer waives', () => {
    const allow = [{ id: URL_A, reason: 'dev tool only', expires: '2026-12-19' }, { id: URL_B, expires: '2027-01-01' }];
    assert.deepEqual(unwaived(advisoriesOf(report), allow, TODAY).map((a) => a.name), ['one', 'two']);
    assert.equal(allowProblems(allow, TODAY).length, 2);
});

test('a report npm could not finish fails closed, never reads as nothing found', () => {
    const offline = { message: 'request to https://registry.npmjs.org failed, reason: connect ECONNREFUSED', error: { code: 'ECONNREFUSED', summary: 'connect ECONNREFUSED' } };
    for (const bad of [offline, {}, { vulnerabilities: {} }, { metadata: {} }, null]) {
        assert.throws(() => advisoriesOf(bad), /npm audit did not finish/);
    }
});

test('an allow-list id that is not text is a problem, never a crash', () => {
    const allow = [{ id: 42, reason: 'r', expires: '2099-01-01' }];
    assert.deepEqual(allowProblems(allow, TODAY), ['entry 1: needs id, reason and expires (YYYY-MM-DD)']);
    assert.equal(unwaived(advisoriesOf(report), allow, TODAY).length, 2);
});
