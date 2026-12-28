// Kvell's one save sequence over a stand-in adapter. Every name here is invented.
import { saveSequence, windowAround, centeredOn, NOTHING_TO_UNDO } from 'c/kvellSave';

const DATA = { teachers: [], rooms: [{ id: 'r1', name: 'Toddlers 1' }], covers: [], messages: [], words: {} };

function adapter({ answers = [], failReads = 0 } = {}) {
    const calls = [];
    const door = {
        apply: jest.fn(async (change) => {
            calls.push(['apply', change.undo ? 'undo' : change.label]);
            const next = answers.shift();
            if (next instanceof Error) throw next;
            return next ?? { ok: true, entryId: `e${calls.length}` };
        }),
        send: jest.fn(async () => ({ ok: true, results: [] })),
        reload: jest.fn(async (date, again) => {
            calls.push(['reload', date ?? null, again]);
            if (failReads-- > 0) throw new Error('offline');
            return DATA;
        }),
        held: () => ({ data: DATA, seen: '2026-12-07T14:00:00.000Z' }),
        today: () => '2026-12-07'
    };
    return { door, calls };
}

describe('HIST-1 HIST-3 the save sequence', () => {
    test('the dates read around a day, and the day a window is read around', () => {
        expect(windowAround('2026-12-07')).toEqual({ from: '2026-11-30', to: '2027-01-07' });
        expect(windowAround('2026-12-20')).toEqual({ from: '2026-12-01', to: '2027-01-20' });
        expect(centeredOn({ from: '2026-12-01', to: '2027-01-20' })).toBe('2026-12-20');
    });

    test('a read that fails after a change is tried once more before the change is answered', async () => {
        const { door, calls } = adapter({ failReads: 1 });
        const saver = saveSequence(door, { now: () => 1 });
        const result = await saver.save({ type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        expect(result).toMatchObject({ ok: true, entryIds: ['e1'], drafted: [], draftProblem: '' });
        expect(calls).toEqual([['apply', 'Changed Toddlers 1'], ['reload', null, false], ['reload', null, true]]);
        expect(door.apply.mock.calls[0][0]).toMatchObject({ seen: '2026-12-07T14:00:00.000Z', group: expect.stringMatching(/^g1-\d+$/) });
    });

    test('SHOW-134 MSG-42 a save that went, whose reads then fail, is said as done with a note, never as refused; a Send too', async () => {
        const { door } = adapter({ failReads: 2 });
        const saver = saveSequence(door);
        const saved = await saver.save({ type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        expect(saved).toMatchObject({ ok: true, entryIds: ['e1'] });
        expect(saved.draftProblem).toBe("Your change is saved, but no messages were drafted. Please reload the page to see the latest.");
        const sendDoor = adapter({ failReads: 2 }).door;
        const sent = await saveSequence(sendDoor).save({ type: 'sendMessages', ids: ['m1'] });
        expect(sent.ok).toBe(true);
        expect(sent.draftProblem).toBe("The messages were sent. Please reload the page to see the latest.");
    });

    test('a failed read\'s support code is passed on', async () => {
        const { door } = adapter({ failReads: 2 });
        door.reload = jest.fn().mockRejectedValue(new Error('Something went wrong. For support: K7Q-4MX.'));
        const saved = await saveSequence(door).save({ type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        expect(saved.draftProblem).toBe('Your change is saved, but no messages were drafted. Please reload the page to see the latest. For support: K7Q-4MX.');
    });

    test('one change at a time: a door that throws rejects only its own change, and the next still goes', async () => {
        const { door, calls } = adapter({ answers: [new Error('no answer')] });
        const saver = saveSequence(door);
        const first = saver.save({ type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        const second = saver.save({ type: 'removeRecord', kind: 'room', id: 'r1' }, { seen: 'earlier' });
        await expect(first).rejects.toThrow('no answer');
        expect((await second).ok).toBe(true);
        expect(calls.map((c) => c[0])).toEqual(['apply', 'apply', 'reload']);
        expect(door.apply.mock.calls[1][0].seen).toBe('earlier');
    });

    test('Kvell asking first stops the sequence with nothing read; a change it doesn\'t know is ignored', async () => {
        const { door, calls } = adapter({ answers: [{ ok: false, kind: 'ask', message: 'Go ahead?' }] });
        const saver = saveSequence(door);
        expect(await saver.save({ type: 'removeRecord', kind: 'room', id: 'r1' })).toEqual({ asked: { ok: false, kind: 'ask', message: 'Go ahead?' } });
        expect(await saver.save({ type: 'payroll' })).toBeNull();
        expect(calls).toEqual([['apply', 'Removed Toddlers 1']]);
    });

    test('R15 HIST-8 Undo takes back its own changes newest first; refused or changed since, the next goes to the one before', async () => {
        const { door } = adapter({ answers: [{ ok: true, entryId: 'a' }, { ok: true, entryId: 'b' }, { ok: false, kind: 'changed', message: 'Jordan changed it.' }, { ok: false, kind: 'problem', message: 'For support: K7Q-4MX.' }] });
        const saver = saveSequence(door);
        const begin = jest.fn();
        expect(await saver.save({ type: 'undo' }, { begin })).toMatchObject({ ok: false, nothing: true, message: NOTHING_TO_UNDO });
        expect(begin).not.toHaveBeenCalled();
        await saver.save({ type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        await saver.save({ type: 'removeRecord', kind: 'room', id: 'r1' });
        expect(saver.undoable()).toMatchObject({ label: 'Removed Toddlers 1', entryId: 'b' });
        expect(await saver.save({ type: 'undo' }, { begin })).toMatchObject({ ok: false, kind: 'changed' });
        expect(begin).toHaveBeenCalledTimes(1);
        expect(door.apply.mock.calls[2][0]).toEqual({ undo: 'b', words: {} });
        expect(saver.undoable()).toMatchObject({ label: 'Changed Toddlers 1' });
        expect(await saver.save({ type: 'undo' })).toMatchObject({ ok: false, kind: 'problem' });
        expect(saver.undoable()).toMatchObject({ label: 'Changed Toddlers 1' }); // a problem keeps it
    });

    test('D93 a change given the records it was worked out from is described, sent and read again around them', async () => {
        const { door, calls } = adapter();
        const saver = saveSequence(door);
        const mine = { ...DATA, rooms: [{ id: 'r1', name: 'Twos 2' }], range: { from: '2026-11-30', to: '2027-01-07' } };
        await saver.save({ type: 'removeRecord', kind: 'room', id: 'r1' }, { data: mine, seen: 'then' });
        expect(door.apply.mock.calls[0][0]).toMatchObject({ label: 'Removed Twos 2', seen: 'then' });
        expect(door.reload.mock.calls[0]).toEqual([undefined, false, mine]);
        expect(calls.at(-1)).toEqual(['reload', null, false]);
    });

    test('ACT-50 a change that can\'t be put together goes nowhere and is said; a refusal whose reads then fail is still said', async () => {
        const { door } = adapter({ answers: [{ ok: false, kind: 'problem', message: 'For support: K7Q-4MX.', code: 'K7Q-4MX' }], failReads: 2 });
        const saver = saveSequence(door);
        expect(await saver.save({ type: 'saveRecord', kind: 'payroll', record: {} })).toMatchObject({ ok: false, message: 'Not a kind Kvell saves: payroll' });
        expect(door.apply).not.toHaveBeenCalled();
        expect(await saver.save({ type: 'removeRecord', kind: 'room', id: 'r1' })).toMatchObject({ ok: false, kind: 'problem', code: 'K7Q-4MX', message: 'For support: K7Q-4MX.' });
    });

    test('D93 an older read time moves on to the latest read only when everything saved since was its own', async () => {
        const sent = async (since) => {
            const { door } = adapter();
            door.since = since;
            await saveSequence(door).save({ type: 'removeRecord', kind: 'room', id: 'r1' }, { seen: '2026-12-07T13:00:00.000Z' });
            return door.apply.mock.calls[0][0].seen;
        };
        expect(await sent(async () => [])).toBe('2026-12-07T14:00:00.000Z');
        expect(await sent(async () => [{ id: 'someone else' }])).toBe('2026-12-07T13:00:00.000Z');
        expect(await sent(async () => null)).toBe('2026-12-07T13:00:00.000Z');
        expect(await sent(async () => Promise.reject(new Error('offline')))).toBe('2026-12-07T13:00:00.000Z');
        expect(await sent(undefined)).toBe('2026-12-07T13:00:00.000Z');
    });

    test('MSG-12 sending goes to the adapter\'s send with the history\'s words, and is never offered to Undo', async () => {
        const { door } = adapter();
        const saver = saveSequence(door);
        const result = await saver.save({ type: 'sendMessages', ids: ['m1', 'm2'] }, { confirm: 'K7QXMN' });
        expect(door.send).toHaveBeenCalledWith(['m1', 'm2'], 'Sent 2 messages', { confirm: 'K7QXMN' });
        expect(result).toMatchObject({ ok: true, answer: { ok: true, results: [] } });
        expect(saver.undoable()).toBeNull();
    });
});

describe('DATA-76 DATA-80 people with a job elsewhere', () => {
    test('DATA-76 the times marked are worked out after the records are read again; when that fails the change is saved all the same', async () => {
        const { door, calls } = adapter();
        door.redo = jest.fn(async () => {
            calls.push(['redo']);
            throw new Error('offline');
        });
        const result = await saveSequence(door).save({ type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        expect(result).toMatchObject({ ok: true, draftProblem: '' });
        expect(calls.map((c) => c[0])).toEqual(['apply', 'reload', 'redo']);
    });

    test('DATA-80 what changed at their other job never drafts a message here', async () => {
        const block = { id: 'b1', teacherId: 't1', kind: 'room', roomId: 'r1', weekday: 1, start: '09:00', end: '12:00' };
        const data = { ...DATA, center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5] }, teachers: [{ id: 't1', name: 'Ana Example', role: 'lead', active: true }], usualBlocks: [block], absences: [] };
        const { door } = adapter();
        door.held = () => ({ data, seen: '2026-12-07T14:00:00.000Z' });
        door.reload = jest.fn(async () => ({ ...data, notHere: [{ teacherId: 't1', date: '2026-12-07', start: '00:00', end: '24:00' }] }));
        const result = await saveSequence(door).save({ type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        expect(result).toMatchObject({ ok: true, drafted: [] });
        expect(door.apply).toHaveBeenCalledTimes(1);
    });
});

describe('ACT-76 a stand-in through the save sequence', () => {
    test('ACT-76 one change, one door call with its cover steps and label, read again around its day, and offered to Undo as one', async () => {
        const data = { ...DATA, teachers: [{ id: 't1', name: 'Ana Example' }, { id: 't2', name: 'Ida Office' }] };
        const { door, calls } = adapter();
        door.held = () => ({ data, seen: '2026-12-07T14:00:00.000Z' });
        const saver = saveSequence(door, { now: () => 1 });
        const pieces = [{ roomId: 'r1', start: '07:00', end: '12:00' }, { roomId: 'r1', start: '12:30', end: '18:00' }];
        const result = await saver.save({ type: 'standIn', standIn: { teacherId: 't2', standsInFor: 't1', date: '2026-12-08', pieces } });
        expect(result).toMatchObject({ ok: true, entryIds: ['e1'] });
        expect(door.apply).toHaveBeenCalledTimes(1);
        expect(door.apply.mock.calls[0][0].steps.map((s) => [s.op, s.standsInFor, s.start])).toEqual([['cover', 't1', '07:00'], ['cover', 't1', '12:30']]);
        expect(calls.slice(0, 2)).toEqual([['apply', 'Put Ida Office in for Ana Example on Tue, Dec 8'], ['reload', '2026-12-08', false]]);
        expect(saver.undoable()).toMatchObject({ label: 'Put Ida Office in for Ana Example on Tue, Dec 8' });
    });
});

describe('SHOW-134 SHOW-291 D200 a save the screens leave to the frame to say leaves an Undo entry', () => {
    // The screens' lines never say "Saved." for these: the frame's saved line says it, and it does so only
    // for a change that leaves an Undo entry, so every such change must leave one. Those that leave none
    // (who can open a location, messages written or sent) are said "Saved." by their own screens.
    test('SHOW-134 SHOW-291 D200 every saveRecord, saveRecords and removeRecord leaves a new Undo entry; whoOpens and written messages leave none', async () => {
        const { door } = adapter();
        const saver = saveSequence(door, { now: () => 1 });
        const changes = [
            { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } },
            { type: 'saveRecords', changes: [{ type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 8 } }] },
            { type: 'removeRecord', kind: 'room', id: 'r1' }
        ];
        const entries = [];
        for (const change of changes) {
            const result = await saver.save(change);
            expect(result.ok).toBe(true);
            entries.push(saver.undoable()?.entryId);
        }
        expect(entries.every(Boolean) && new Set(entries).size).toBe(changes.length);
        for (const change of [
            { type: 'whoOpens', everyone: true },
            { type: 'saveRecords', written: true, name: 'Staff meeting', changes: [{ type: 'saveRecord', kind: 'message', record: { teacherId: 't1', text: 'Hello' } }] }
        ]) {
            await saver.save(change);
            expect(saver.undoable()?.entryId).toBe(entries.at(-1));
        }
    });
});

describe('HIST-25 HIST-28 erasing a person goes through the same sequence', () => {
    test('HIST-25 TEACH-669 the door gets the erasure as its own change, { erase, name, seen }; HIST-28 it is never offered to Undo, and nothing is drafted', async () => {
        const { door, calls } = adapter({ answers: [{ ok: true, entryId: 'e-erase', said: "Erased a person's details." }] });
        const saver = saveSequence(door);
        const result = await saver.save({ type: 'erase', teacherId: 't-erin', name: 'erin leftwood', token: 'erase-1' });
        // KIND-13: with the words on screen, which the door says its answer in.
        expect(door.apply.mock.calls[0][0]).toEqual({ erase: 't-erin', name: 'erin leftwood', seen: '2026-12-07T14:00:00.000Z', words: {} });
        expect(result).toMatchObject({ ok: true, said: "Erased a person's details.", entryIds: ['e-erase'], drafted: [] });
        expect(calls.filter(([what]) => what === 'apply')).toHaveLength(1);
        expect(saver.undoable()).toBeNull();
        const refused = await saveSequence(adapter({ answers: [{ ok: false, kind: 'refused', message: "The name typed doesn't match. Nothing was erased." }] }).door).save({ type: 'erase', teacherId: 't-erin', name: 'x' });
        expect(refused).toMatchObject({ ok: false, message: "The name typed doesn't match. Nothing was erased." });
    });

    test('DATA-82 with it go the jobs a screen showed of someone with several, as they were given', async () => {
        const { door } = adapter({ answers: [{ ok: true, entryId: 'e-erase' }] });
        await saveSequence(door).save({ type: 'erase', teacherId: 't-erin', name: 'erin leftwood', jobs: ['t-erin', 't-erin-at-camp'] });
        expect(door.apply.mock.calls[0][0]).toMatchObject({ erase: 't-erin', jobs: ['t-erin', 't-erin-at-camp'] });
    });
});
