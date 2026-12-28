/**
 * A day's work at a center not moved over, over the Kvell in the folder given, for core/door/unmoved.test.mjs: a process of its own,
 * since the screens' `c/name` imports lead to one folder's screens. `node unmovedWalk.mjs <folder> make` prints the made-up records;
 * `… walk` takes them on stdin and prints every call's answer, what the screens' code shows of each load, and everything kept.
 * Every name is invented.
 */
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

const [root, mode] = process.argv.slice(2);
const from = (file) => import(pathToFileURL(path.join(root, file)).href);
registerHooks(await from('salesforce/connect/hooks.mjs'));

const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
const START = Date.UTC(2026, 11, 7, 12);
const clone = (x) => JSON.parse(JSON.stringify(x ?? null));

/** The demo school alone, and beside it a second location with a teacher of the same name as one there, as two locations are today. */
async function make() {
    const { exampleCenter } = await from('core/preview/centers/index.js');
    const { leaveCenter } = await from('core/preview/testCenters.js');
    const { recordsOf } = await from('core/preview/asRecords.js');
    const school = exampleCenter('demo');
    const second = leaveCenter();
    const namesake = school.teachers[0];
    second.requests[0].status = 'setAside'; // else the one erased below still has a request open
    Object.assign(second.teachers[0], { name: namesake.name, email: namesake.email ?? second.teachers[0].email });
    const both = {};
    for (const [id, data] of [['c1', school], ['c2', second]]) {
        for (const [list, rows] of Object.entries(recordsOf({ ...data, center: { ...data.center, id } }))) (both[list] ??= []).push(...rows.map((r) => (list === 'centers' ? r : { ...r, Center__c: id })));
    }
    return { 'one location': recordsOf(school), 'two locations': both };
}

async function walk(records) {
    const { memoryDoor } = await from('core/door/memoryDoor.js');
    const { rustDoor } = await from('core/door/rustDoor.ts');
    const { kvellHost } = await from('core/door/host.ts');
    const { toCenterData } = await import('c/kvellRecords');
    const rules = await import('c/kvellRules');
    const wasm = new globalThis.WebAssembly.Module(fs.readFileSync(path.join(root, 'core/door/kvellDoor.wasm')));
    const keepers = { memoryDoor, rustDoor: (given, options) => rustDoor(given, { ...options, wasm }) };

    /** What a screen draws from: the day planned, its status, the usual day and the hours, each day of the week. */
    const shown = (answer) => {
        const data = toCenterData(answer.records);
        return WEEK.map((date) => {
            const plan = rules.planDay(data, date);
            return clone({ date, plan, status: rules.dayStatus(plan), usual: rules.usualDay(data, date), hours: rules.dayHours(data, date) });
        });
    };

    const found = {};
    for (const [centre, given] of Object.entries(records)) {
        for (const [keeper, open] of Object.entries(keepers)) {
            const door = open(clone(given), { me: 'u1', start: START, users: { u1: 'Pat Example' }, emails: { u1: 'pat@example.com' }, overseers: ['u1'] });
            const host = kvellHost(door, { me: 'u1' });
            const steps = [];
            const call = async (step, name, params) => {
                let answer;
                try {
                    answer = clone(await host.call(name, params));
                } catch (e) {
                    if (!e.body) throw e;
                    answer = { refused: e.body.message };
                }
                steps.push([step, answer]);
                return answer;
            };
            const locations = given.centers.map((c) => c.Id);
            const load = async (step) => {
                const all = [];
                for (const locationId of locations) {
                    const answer = await call(`${step}: load ${locationId}`, 'KvellController.loadCenter', { fromDate: WEEK[0], toDate: WEEK.at(-1), locationId });
                    steps.push([`${step}: shown at ${locationId}`, shown(answer)]);
                    all.push(answer);
                }
                return all;
            };
            const save = async (step, location, change) => {
                const answer = await call(step, 'KvellController.applyChange', { change: { label: step, area: 'Teachers', action: 'Changed', seen: door.now(), location, ...change } });
                await load(step);
                return answer;
            };
            const worked = async (...args) => {
                const answer = await save(...args);
                if (answer.ok !== true) throw new Error(`${centre}, ${keeper}, "${args[0]}": ${JSON.stringify(answer)}`);
                return answer;
            };

            const before = await load('as it was');
            const here = locations.at(-1);
            const [one, other] = before.at(-1).records.teachers;
            const update = (o, id, fields) => ({ op: 'update', o, id, name: 'x', fields });
            const absence = await worked('a day out recorded', here, { steps: [{ op: 'create', o: 'Kvell_Absence__c', ref: 'a', name: 'x', fields: { Teacher__c: one.Id, Date__c: WEEK[2], Reason__c: 'Sick' } }] });
            const room = before.at(-1).records.rooms[0].Id;
            await worked('a cover put in', here, { steps: [{ op: 'cover', ref: 'k', teacherId: other.Id, roomId: room, date: WEEK[2], start: '09:00', end: '11:00' }] });
            const details = await worked('details changed', here, { steps: [update('Kvell_Teacher__c', one.Id, { Name: 'Zoe Quill', Email__c: 'zoe@example.com', Mobile__c: '555-555-0143', Employee_Number__c: '700' })] });
            await worked('and undone', here, { undo: details.entryId });
            await worked('the day out taken away', here, { steps: [{ op: 'delete', o: 'Kvell_Absence__c', id: absence.ids.a, name: 'x' }] });
            await worked('changed again', here, { steps: [update('Kvell_Teacher__c', one.Id, { Mobile__c: '555-555-0177' })] });
            const blocks = door.records.usualBlocks.filter((b) => b.Teacher__c === one.Id);
            await worked('made inactive', here, { steps: [...blocks.map((b) => ({ op: 'delete', o: 'Kvell_Usual_Block__c', id: b.Id, name: 'x' })), update('Kvell_Teacher__c', one.Id, { Active__c: false })] });
            await worked('erased', here, { erase: one.Id, name: one.Name });
            await call('what changed', 'KvellController.changesSince', { since: new Date(START).toISOString(), locationId: here });
            await call('history', 'KvellController.loadHistory', { day: '2026-12-07', locationId: here });
            found[`${centre}, ${keeper}`] = { steps, kept: clone({ records: door.records, history: door.history, state: door.state() }) };
        }
    }
    return found;
}

/** What was piped in, read as it comes: reading it at once fails when the pipe has nothing yet (EAGAIN). */
const given = async () => JSON.parse(Buffer.concat(await process.stdin.toArray()).toString('utf8'));

process.stdout.write(JSON.stringify(mode === 'make' ? await make() : await walk(await given())));
