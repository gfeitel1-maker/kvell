// Setup on a department's sheet (docs/protocol/kinds.md), with a made-up one: what it offers and calls things, and that
// only what the center typed is ever saved. The other tests of Setup are all on the first sheet.
import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { toCenterData, toRecordFields } from 'c/kvellRecords';
import { sheetOf } from 'c/kvellKinds';
import { MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';
import { STRANGE } from '../../../../../scripts/lib/strangeSheet';

jest.mock('c/kvellKinds', () => {
    const kinds = jest.requireActual('c/kvellKinds');
    return { ...kinds, sheetOf: jest.fn(kinds.sheetOf) };
});

const RAW = { Id: 'ctr', Name: 'Example Place', Open_Time__c: '08:00:00.000Z', Close_Time__c: '17:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday', Time_Zone__c: 'America/New_York' };
const read = (words) => toCenterData({ centers: [{ ...RAW, Words__c: words }] });
const { sheetOf: first } = jest.requireActual('c/kvellKinds');

let el;
let sent;
let tabs;
async function setup(data) {
    el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = MONDAY;
    sent = [];
    el.addEventListener('save', (e) => sent.push(e.detail.change));
    el.addEventListener('sections', (e) => (tabs = e.detail.sections));
    document.body.appendChild(el);
    await flush();
}
const $ = (selector) => el.shadowRoot.querySelector(selector);
const $$ = (selector) => [...el.shadowRoot.querySelectorAll(selector)];
async function openWords() {
    el.openSection('words');
    await flush();
}
async function type(key, value) {
    const input = $(`.words [data-key="${key}"]`);
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
}
const box = (key) => $(`.words [data-key="${key}"]`).closest('.word');
const hintOf = (key) => box(key).querySelector('span.kv-label')?.textContent ?? null;

beforeEach(() => sheetOf.mockReturnValue(STRANGE));
afterEach(() => {
    resetPage();
    sheetOf.mockImplementation(first);
});

describe('KIND-4 only what the center typed is saved', () => {
    test('KIND-4 each box holds the center\'s own word or nothing; one more typed saves the two, and none of the sheet\'s', async () => {
        await setup(read('{"room":"bunk"}'));
        expect(el.data.words).toMatchObject({ room: 'bunk', teacher: 'zorp' });
        await openWords();
        expect($$('.words input').filter((i) => i.value).map((i) => [i.dataset.key, i.value])).toEqual([['room', 'bunk']]);
        await type('teacher', 'counselor');
        expect(sent.map((c) => c.record)).toEqual([{ id: 'ctr', words: { room: 'bunk', teacher: 'counselor' } }]);
        // As stored, and read back: the same two, and the save is known to have worked.
        const stored = toRecordFields('center', sent[0].record).fields.Words__c;
        expect(stored).toBe('{"room":"bunk","teacher":"counselor"}');
        el.data = read(stored);
        el.saved = { token: sent[0].token, ok: true, error: null };
        await flush();
        expect(tabs.map((t) => t.unsaved).filter(Boolean)).toEqual([]);
        expect(box('teacher').querySelector('input').value).toBe('counselor');
    });

    test('KIND-4 a center that typed none saves none, whatever else it saves; the sheet\'s own word typed is not one of the center\'s, and Kvell\'s is', async () => {
        await setup(read(null));
        await openWords();
        expect($$('.words input').filter((i) => i.value)).toEqual([]);
        expect($('[data-action="default-words"]')).toBeNull();
        await type('room', 'plim');
        expect([box('room').querySelector('.changed'), sent.at(-1).record.words]).toEqual([null, {}]);
        resetPage();
        await setup(read(null));
        await openWords();
        await type('room', 'room');
        expect([box('room').querySelector('.changed') !== null, sent.at(-1).record.words]).toEqual([true, { room: 'room' }]);
    });
});

describe('KIND-7 what the sheet hasn\'t isn\'t offered', () => {
    test('KIND-7 without a school year there is no section for a new one; with one, its tab says the sheet\'s word', async () => {
        await setup(read(null));
        expect(tabs.map((t) => t.key)).not.toContain('newYear');
        sheetOf.mockReturnValue({ ...STRANGE, pieces: ['schoolYear'] });
        resetPage();
        await setup(read(null));
        expect(tabs.find((t) => t.key === 'newYear').label).toBe('New gloaming');
    });

    test('KIND-7 a role or a nap the sheet hasn\'t is no word to rename; the labels and hints are the sheet\'s', async () => {
        await setup(read('{"teacher":"counselor"}'));
        await openWords();
        const keys = $$('.words input').map((i) => i.dataset.key);
        for (const key of ['lead', 'admin', 'admins', 'nap', 'child', 'children', 'schoolYear', 'school']) expect([key, keys.includes(key)]).toEqual([key, false]);
        expect(['room', 'teachers', 'assistant', 'substitutes'].map((k) => box(k).querySelector('label').textContent)).toEqual(['Plim', 'Zorpim', 'Under-zorp', 'Spare zorps']);
        // Kvell's labels for its own words, and their hints, stay whatever the center types (SETUP-191).
        expect(['center', 'float', 'covering', 'usualSchedule'].map(hintOf)).toEqual([
            'What Kvell calls your whole organization, as in "the plimworks is closed"', 'A zorp who moves between plims', 'As in "Ana covering Glooms"', "A zorp's regular week"
        ]);
        await type('substitute', 'spare');
        expect(hintOf('substitutes')).toBe('More than one. Shown as "spares"');
    });
});

test('KIND-6 SETUP-8 the center\'s section says nothing of early childhood on another sheet, and the center\'s own word where it has one', async () => {
    await setup({ ...read(null), center: { ...read(null).center, teachersEmail: true } });
    const page = () => $('.form').textContent;
    expect(page()).not.toMatch(/teacher|\broom|child|school|\bnap\b|\blead\b/i);
    expect(page()).toContain('Zorpim can send requests on the form page');
    sheetOf.mockImplementation(first);
    resetPage();
    await setup({ ...read('{"teacher":"educator","room":"studio"}'), center: { ...read(null).center, teachersEmail: true } });
    for (const said of [
        'Educators can send requests on the form page', 'Educators may also email time-off requests here, from their own address',
        'The educator form turns away a request with less.', "When the educator form can't take a request, it says",
        'note when another educator in the studio is already out then', 'draft a message to the educator', 'Educators talk to, about time off'
    ]) expect(page()).toContain(said);
});
