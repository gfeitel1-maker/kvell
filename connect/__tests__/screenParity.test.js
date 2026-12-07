/* global document */
// The same Accept on the Time off screen and through the connector makes the same change (Shoresh
// review item 4). Saving it is one module for both (kvellSave), so what is compared here is what
// each side builds before saving. Every name here is invented.
import { createElement } from 'lwc';
import KvellLeave from 'c/kvellLeave';
import { toCenterData } from 'c/kvellRecords';
import { windowAround } from '../session.js';
import { acceptChange } from '../tools.js';
import { centerRecords } from './fakeOrg';

const settle = async () => {
    for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('API-8 an action through the connector leaves exactly what the same screen action leaves', () => {
    test('Accept on Time off: the same absences and request, with the screen\'s reason and checks', async () => {
        const records = centerRecords();
        records.specialDays.push({ Id: 's1', Name: 'Closed', Date__c: '2026-12-16', Closed__c: true });
        records.absences.push({ Id: 'a-7', Teacher__c: 't-dov', Date__c: '2026-12-17' });
        records.requests.push({ Id: 'q-10', Teacher__c: 't-ben', Source__c: 'Paste', Kind__c: 'Other', Status__c: 'New', Start_Date__c: '2026-12-08', Start_Time__c: '09:00:00.000Z', End_Time__c: '11:00:00.000Z' });
        const range = windowAround('2026-12-07');
        const data = { ...toCenterData(records), range };
        for (const id of ['q-1', 'q-2', 'q-10']) {
            const el = createElement('c-kvell-leave', { is: KvellLeave });
            el.data = data;
            el.today = '2026-12-07';
            const sent = jest.fn();
            el.addEventListener('save', sent);
            document.body.appendChild(el);
            await settle();
            el.shadowRoot.querySelector(`.kv-row[data-id="${id}"]`).click();
            await settle();
            el.shadowRoot.querySelector('[data-action="accept"]').click();
            await settle();
            const fromScreen = sent.mock.calls.at(-1)[0].detail.change;
            const request = data.requests.find((r) => r.id === id);
            expect([id, acceptChange(data, request).change.changes]).toEqual([id, fromScreen.changes]);
            document.body.removeChild(el);
        }
    });
});
