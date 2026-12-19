// The center's message wording as records, and how changes to it are named. Every name here is invented.
import { toCenterData, toRecordFields, toDoorSteps } from 'c/kvellRecords';
import { describeChange, recordName } from 'c/kvellChangeWords';

const raw = {
    messageTemplates: [
        { Id: 'mt1', Name: 'A change', Kind__c: 'Change', Subject__c: 'A change on {Day}', Body__c: 'Hi {First name}', Fields__c: null },
        { Id: 'mt2', Name: 'Staff meeting', Kind__c: 'Own', Subject__c: null, Body__c: 'At {Meeting time} in {Room}', Fields__c: 'Meeting time\n Room \n' }
    ],
    messages: [{ Id: 'm1', Teacher__c: 't1', Date__c: null, Kind__c: 'Written', Status__c: 'Draft', Body__c: 'Hi' }]
};

describe('DATA-38 the center\'s message wording, and messages about no day, read and written through kvellRecords', () => {
    test('read: kind, name, subject, text and its own fields one per line; a written message with no day', () => {
        const data = toCenterData(raw);
        expect(data.messageTemplates).toEqual([
            { id: 'mt1', name: 'A change', kind: 'change', subject: 'A change on {Day}', body: 'Hi {First name}', fields: [] },
            { id: 'mt2', name: 'Staff meeting', kind: 'own', subject: '', body: 'At {Meeting time} in {Room}', fields: ['Meeting time', 'Room'] }
        ]);
        expect(data.messages[0]).toMatchObject({ date: null, kind: 'written', status: 'draft' });
    });

    test('written back as Salesforce holds it, and as door steps', () => {
        expect(toRecordFields('messageTemplate', { kind: 'own', name: 'Staff meeting', subject: '', body: 'B', fields: ['Meeting time', 'Room'] })).toEqual({
            apiName: 'Kvell_Message_Template__c',
            fields: { Kind__c: 'Own', Name: 'Staff meeting', Subject__c: null, Body__c: 'B', Fields__c: 'Meeting time\nRoom' }
        });
        expect(toRecordFields('messageTemplate', { id: 'mt1', kind: 'back', fields: [] }).fields).toEqual({ Id: 'mt1', Kind__c: 'Back', Fields__c: null });
        expect(toRecordFields('message', { teacherId: 't1', date: null, kind: 'written' }).fields).toEqual({ Teacher__c: 't1', Date__c: null, Kind__c: 'Written' });
        expect(toDoorSteps({ type: 'removeRecord', kind: 'messageTemplate', id: 'mt2' }, toCenterData(raw))).toEqual([
            { op: 'delete', o: 'Kvell_Message_Template__c', id: 'mt2', name: 'Staff meeting' }
        ]);
    });
});

describe('HIST-20 changes to the message wording, and messages written, named in the history', () => {
    const data = { ...toCenterData(raw), teachers: [{ id: 't1', name: 'Ana Example' }, { id: 't2', name: 'Ben Sample' }], words: {} };
    test('a kind\'s wording changed, made or put back; a ready-made message added, changed, removed', () => {
        expect(describeChange({ type: 'saveRecord', kind: 'messageTemplate', record: { id: 'mt1', body: 'x' } }, data)).toEqual({ label: 'Changed the wording of messages about a change', area: 'Messages', action: 'Changed' });
        expect(describeChange({ type: 'saveRecord', kind: 'messageTemplate', record: { kind: 'update', body: 'x' } }, data).label).toBe('Changed the wording of messages about another change, after one was sent');
        expect(describeChange({ type: 'removeRecord', kind: 'messageTemplate', id: 'mt1' }, data).label).toBe("Put back Kvell's wording for messages about a change");
        expect(describeChange({ type: 'saveRecord', kind: 'messageTemplate', record: { kind: 'own', name: 'Snow day', body: 'x' } }, data)).toEqual({ label: 'Added a ready-made message, Snow day', area: 'Messages', action: 'Added' });
        expect(describeChange({ type: 'saveRecord', kind: 'messageTemplate', record: { id: 'mt2', subject: 'x' } }, data).label).toBe('Changed the ready-made message Staff meeting');
        expect(describeChange({ type: 'removeRecord', kind: 'messageTemplate', id: 'mt2' }, data).label).toBe('Removed the ready-made message Staff meeting');
        expect(recordName({ type: 'saveRecord', kind: 'messageTemplate', record: { id: 'mt1' } }, data)).toBe("Kvell's wording for a change");
    });

    test('MSG-502 HIST-20 the wording of a message to a room\'s other teachers, named as Setup names it, changed or put back', () => {
        expect(describeChange({ type: 'saveRecord', kind: 'messageTemplate', record: { kind: 'room', body: 'x' } }, data).label).toBe('Changed the wording of messages about a cover in their room');
        const held = { ...data, messageTemplates: [...(data.messageTemplates ?? []), { id: 'mt9', kind: 'room', body: 'x' }] };
        expect(describeChange({ type: 'removeRecord', kind: 'messageTemplate', id: 'mt9' }, held).label).toBe("Put back Kvell's wording for messages about a cover in their room");
        expect(recordName({ type: 'saveRecord', kind: 'messageTemplate', record: { id: 'mt9' } }, held)).toBe("Kvell's wording for a cover in their room");
    });

    test('a wording whose kind is named like something every object has is named as any kind Kvell doesn\'t know (follow-up 42)', () => {
        for (const kind of ['constructor', 'toString', '__proto__']) {
            expect(describeChange({ type: 'saveRecord', kind: 'messageTemplate', record: { kind, body: 'x' } }, data).label).toBe('Changed the wording of messages about a message');
            expect(recordName({ type: 'saveRecord', kind: 'messageTemplate', record: { kind } }, data)).toBe("Kvell's wording for a message");
        }
    });

    test('in the center\'s words: "Wrote 2 notes: Staff meeting"', () => {
        const change = { type: 'saveRecords', written: true, name: 'Staff meeting', changes: [{ type: 'saveRecord', kind: 'message', record: { teacherId: 't1' } }, { type: 'saveRecord', kind: 'message', record: { teacherId: 't2' } }] };
        expect(describeChange(change, data)).toEqual({ label: 'Wrote 2 messages: Staff meeting', area: 'Messages', action: 'Added' });
        expect(describeChange(change, { ...data, words: { message: 'note', messages: 'notes' } }).label).toBe('Wrote 2 notes: Staff meeting');
        expect(describeChange({ ...change, name: '' }, data).label).toBe('Wrote 2 messages');
    });
});
