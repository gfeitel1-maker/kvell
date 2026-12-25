// Kvell's field contract (core/door/fields.json, DATA-47): every field a change may write, held to
// Salesforce's field files and to the Kvell file's FIELD_LIMITS, so every record keeper refuses alike.
import { FIELD_LIMITS, LISTS } from 'c/kvellFile';
import { toRecordFields } from 'c/kvellRecords';

const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '../../..');
const contract = JSON.parse(fs.readFileSync(path.join(repo, 'core/door/fields.json'), 'utf8')).objects;
const objects = path.join(repo, 'salesforce/force-app/main/default/objects');

/** The objects Salesforce's door lets a change write (KvellDoor.OBJECTS). */
function doorObjects() {
    const door = fs.readFileSync(path.join(repo, 'salesforce/force-app/main/default/classes/KvellDoor.cls'), 'utf8');
    return [...door.match(/OBJECTS = new Set<String>\{([^}]*)\}/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/** One object's fields as its Salesforce files hold them, in the contract's words. */
function fromSalesforce(o) {
    const tag = (xml, t) => xml.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1];
    const fields = {};
    const nameField = fs.readFileSync(path.join(objects, o, `${o}.object-meta.xml`), 'utf8').match(/<nameField>[\s\S]*?<\/nameField>/)[0];
    // A name Salesforce numbers itself is never written.
    if (tag(nameField, 'type') === 'Text') fields.Name = { type: 'text', length: 80 };
    for (const file of fs.readdirSync(path.join(objects, o, 'fields'))) {
        const xml = fs.readFileSync(path.join(objects, o, 'fields', file), 'utf8');
        const type = tag(xml, 'type');
        // A choice's values as saved (its XML's &amp; read as &), leaving out any no longer active.
        const unescape = (v) => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
        const values = () => [...xml.matchAll(/<value>([\s\S]*?)<\/value>/g)]
            .filter((m) => !/<isActive>false<\/isActive>/.test(m[1]))
            .map((m) => unescape(tag(m[1], 'fullName')));
        const where = `${o}.${file}`;
        // Every choice is held to its values: one Salesforce would take beyond them would break the contract.
        if (/Picklist/.test(type)) expect([where, tag(xml, 'restricted')]).toEqual([where, 'true']);
        const spec = {
            Text: () => ({ type: 'text', length: Number(tag(xml, 'length')) }),
            LongTextArea: () => ({ type: 'text', length: Number(tag(xml, 'length')) }),
            Phone: () => ({ type: 'text', length: 40 }),
            Email: () => ({ type: 'email', length: 80 }),
            Picklist: () => ({ type: 'choice', values: values() }),
            MultiselectPicklist: () => ({ type: 'choices', values: values() }),
            Number: () => ({ type: 'number', digits: Number(tag(xml, 'precision')), decimals: Number(tag(xml, 'scale')) }),
            Date: () => ({ type: 'date' }),
            Time: () => ({ type: 'time' }),
            DateTime: () => ({ type: 'moment' }),
            Checkbox: () => ({ type: 'yesNo' }),
            Lookup: () => ({ type: 'lookup', to: tag(xml, 'referenceTo') }),
            MasterDetail: () => ({ type: 'lookup', to: tag(xml, 'referenceTo') })
        }[type];
        expect([where, Boolean(spec)]).toEqual([where, true]);
        fields[file.replace('.field-meta.xml', '')] = spec();
    }
    return fields;
}

/** What each of the Kvell file's kinds of limit is in the contract. */
const CONTRACT_TYPE = {
    text: 'text', needs: 'text', texts: 'text', dates: 'text', weeks: 'text', weekMarks: 'text', email: 'email', number: 'number', choice: 'choice', weekday: 'choice',
    choices: 'choices', weekdays: 'choices', time: 'time', date: 'date', moment: 'moment', yesNo: 'yesNo'
};

describe('DATA-47 Kvell\'s field contract (core/door/fields.json)', () => {
    test('DATA-47 it is every field of every object the door writes, with the type, length and values Salesforce\'s field files give it', () => {
        const names = doorObjects();
        expect(Object.keys(contract).sort()).toEqual([...names].sort());
        for (const o of names) expect([o, contract[o]]).toEqual([o, fromSalesforce(o)]);
    });

    test('DATA-47 the Kvell file\'s FIELD_LIMITS agree with it on every field a file writes', () => {
        const KIND = { center: 'center', ...Object.fromEntries(LISTS.map(({ list, kind }) => [list, kind])) };
        let checked = 0;
        for (const [list, limits] of Object.entries(FIELD_LIMITS)) {
            for (const [field, limit] of Object.entries(limits)) {
                if (limit.kind === 'none') continue;
                if (list === 'center' && field === 'lastIdNumber') continue; // the series' own field, not a location's (DATA-63): kvellFile.test.js holds it to its object
                const { apiName, fields } = toRecordFields(KIND[list], { [field]: null });
                // A message's sent time is written on its own, not through toRecordFields.
                const name = list === 'messages' && field === 'sentAt' ? 'Sent_At__c' : Object.keys(fields)[0];
                const held = contract[apiName]?.[name];
                const where = `${list}.${field} (${apiName}.${name})`;
                expect([where, held?.type]).toEqual([where, CONTRACT_TYPE[limit.kind]]);
                if (limit.max !== undefined) expect([where, limit.max]).toEqual([where, held.length]);
                if (limit.kind === 'number') expect([where, limit.digits, held.decimals]).toEqual([where, held.digits, 0]);
                if (limit.of) {
                    const written = limit.of.map((v) => toRecordFields(KIND[list], { [field]: limit.kind === 'choices' ? [v] : v }).fields[name]);
                    expect([where, [...written].sort()]).toEqual([where, [...held.values].sort()]);
                }
                checked++;
            }
        }
        expect(checked).toBeGreaterThan(90);
    });
});
