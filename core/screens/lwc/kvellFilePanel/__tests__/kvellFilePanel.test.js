// Back up or move (docs/protocol/file.md): what the admin sees and asks for. Every name is invented.
import KvellFilePanel from 'c/kvellFilePanel';
import { saveFile } from 'c/kvellFile';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { recordsOf } from 'kvell-test/asRecords';
import { exampleCenter } from 'kvell-test/centers/index';
import { clearPage, mount, settle } from 'kvell-test/testSupport';

const $ = (el, s) => el.shadowRoot.querySelector(s);
const text = (el, s) => $(el, s)?.textContent.trim() ?? null;
global.TextEncoder = require('util').TextEncoder; // as every browser has
let sent;
let file;
let clicks;
const data = { center: { id: 'c', name: 'Example Center' }, words: {} };

beforeAll(async () => {
    const door = memoryDoor(recordsOf(exampleCenter('demo')), { me: 'u1' });
    file = await saveFile(door.file, door.records.centers[0].Id, { id: 'b'.repeat(32), savedAt: '2026-12-11T17:00:00.000Z' });
});

beforeEach(() => {
    clicks = [];
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
        clicks.push({ name: this.download, href: this.href });
    });
});

afterEach(() => {
    clearPage();
    jest.restoreAllMocks();
});

const render = (props = {}) => {
    const el = mount('c-kvell-file-panel', KvellFilePanel, { data, ...props });
    sent = [];
    el.addEventListener('kvellfile', (e) => sent.push(e.detail));
    return el;
};
const choose = async (el, contents, size) => {
    const chosen = new File([contents], 'x.kvell');
    if (size) Object.defineProperty(chosen, 'size', { value: size });
    const input = $(el, 'input[type="file"]');
    Object.defineProperty(input, 'files', { value: chosen && [chosen], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await settle();
};
const press = async (el, action) => {
    $(el, `[data-action="${action}"]`).click();
    await settle();
};

describe('FILE-9 saving a Kvell file', () => {
    test('it says what the file holds and that it is private, asks once, and downloads what comes back, once', async () => {
        const el = render();
        expect(el.shadowRoot.textContent).toContain('It holds everything at Example Center.');
        expect(el.shadowRoot.textContent).toContain('private details, such as why someone was absent');
        await press(el, 'save-file');
        expect(sent).toEqual([{ do: 'save', id: expect.stringMatching(/^[0-9a-f]{32}$/) }]);
        el.work = { doing: 'save', done: 2, total: 17 };
        await settle();
        expect(text(el, '[data-note="save"]')).toBe('Making the file… 3 of 17');
        await press(el, 'save-file');
        expect(sent).toHaveLength(1);
        const made = { ...file, id: sent[0].id, location: 'Cedar/Birch é' };
        el.work = { did: 'save', file: made };
        await settle();
        expect(clicks.map((c) => c.name)).toEqual(['Cedar Birch é 2026-12-11.kvell']);
        const held = Buffer.from(clicks[0].href.split('base64,')[1], 'base64').toString('utf8');
        expect(JSON.parse(held)).toEqual(made);
        expect(text(el, '[data-note="save"]')).toBe('Cedar Birch é 2026-12-11.kvell is downloading.');
        el.work = { did: 'save', file: made };
        expect(clicks).toHaveLength(1);
    });

    test('the file is downloaded though the admin looked at another screen meanwhile, and one not asked for here never is', async () => {
        const el = render();
        await press(el, 'save-file');
        const { id } = sent[0];
        clearPage();
        render({ work: { did: 'save', file: { ...file, id: 'c'.repeat(32) } } });
        expect(clicks).toHaveLength(0);
        render({ work: { did: 'save', file: { ...file, id } } });
        expect(clicks).toHaveLength(1);
    });

    test('it is downloaded from the browser\'s memory where the page may, however long it is', async () => {
        URL.createObjectURL = jest.fn(() => 'blob:x');
        const el = render();
        await press(el, 'save-file');
        el.work = { did: 'save', file: { ...file, id: sent[0].id } };
        delete URL.createObjectURL;
        expect(clicks.map((c) => c.href)).toEqual(['blob:x']);
    });

    test('why one couldn\'t be made is said', async () => {
        const el = render({ work: { did: 'save', error: 'Something changed.' } });
        expect(text(el, '[role="alert"]')).toBe('Something changed.');
    });
});

describe('FILE-9 opening a Kvell file', () => {
    test('a chosen file is shown for what it is, named, and asked for; then how far, then everything arrived', async () => {
        const el = render();
        expect(el.shadowRoot.textContent).toContain('It opens as a new location. Nothing already here changes.');
        expect(el.shadowRoot.textContent).toContain("Change nothing in it, then remove it from its Setup.");
        const input = jest.spyOn($(el, 'input[type="file"]'), 'click').mockImplementation(() => {});
        await press(el, 'choose-file');
        expect(input).toHaveBeenCalled();
        await choose(el, JSON.stringify(file));
        expect(text(el, '[data-note="chosen"]')).toBe(`${file.location}, saved Dec 11, 2026`);
        expect(el.shadowRoot.textContent).toContain(`${file.counts.teachers} teachers`);
        const name = $(el, 'input.kv-input');
        expect(name.value).toBe(file.location);
        expect(el.shadowRoot.activeElement).toBe(name);
        const type = (value) => {
            name.value = value;
            name.dispatchEvent(new CustomEvent('input'));
        };
        type('  ');
        await press(el, 'open-file');
        expect([text(el, '.kv-error'), name.getAttribute('aria-invalid'), sent]).toEqual(['Give the location a name.', 'true', []]);
        // SHOW-178: a location's name holds 80 characters, an emoji counted as two.
        type('\u{1F331}'.repeat(41));
        await press(el, 'open-file');
        expect([text(el, '.kv-error'), sent]).toEqual(['Use 80 characters or fewer.', []]);
        type(' Moved Example ');
        await press(el, 'open-file');
        expect(sent).toEqual([{ do: 'open', file, name: 'Moved Example' }]);
        for (const [work, said] of [
            [{ doing: 'open', done: 0, total: 0 }, 'Opening the file…'],
            [{ doing: 'open', done: 3, total: 18 }, 'Opening the file… 4 of 18. Please keep this page open.'],
            [{ doing: 'open', done: 18, total: 18 }, 'Checking that everything arrived…']
        ]) {
            el.work = work;
            await settle();
            expect(text(el, '[data-note="open"]')).toBe(said);
        }
        await press(el, 'open-file');
        expect(sent).toHaveLength(1);
        $(el, '[data-action="open-file"]').focus();
        el.work = { did: 'open', location: 'new', name: 'Moved Example', report: { counts: { ...file.counts, specialDays: 1 }, problems: [], unread: 2 } };
        await settle();
        expect(text(el, '[data-note="report"] .kv-title')).toBe('Everything arrived');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-note="report"] .kv-title'));
        expect(text(el, '[data-note="report"]')).toContain('New time-off requests now show today');
        expect([...el.shadowRoot.querySelectorAll('.file-lines li')].map((l) => l.textContent)).toEqual(expect.arrayContaining([`${file.counts.rooms} rooms`, '1 special day']));
        expect([$(el, '[data-note="chosen"]'), text(el, '[data-action="go"]')]).toEqual([null, 'Open Moved Example']);
        await press(el, 'go');
        expect(sent[1]).toEqual({ do: 'go', location: 'new' });
    });

    test('what didn\'t arrive is listed, the first twenty', async () => {
        const problems = Array.from({ length: 23 }, (_, i) => `Room ${i} didn't arrive.`);
        const el = render({ work: { did: 'open', location: 'new', name: 'X', report: { counts: {}, problems } } });
        expect(text(el, '[data-note="report"] .kv-title')).toBe("Some of it didn't arrive as it was");
        const lines = [...el.shadowRoot.querySelectorAll('li.kv-warning')].map((l) => l.textContent);
        expect([lines.length, lines.at(-1)]).toEqual([21, 'And 3 more.']);
    });

    test('a failure is said, and the same file tried again', async () => {
        const el = render();
        await choose(el, JSON.stringify(file));
        el.work = { did: 'open', error: 'No.' };
        await settle();
        expect([text(el, '[role="alert"]'), text(el, '[data-action="open-file"]')]).toEqual(['No.', 'Try again']);
        await press(el, 'open-file');
        expect(sent).toHaveLength(1);
        await press(el, 'cancel-file');
        expect([$(el, '[data-note="chosen"]'), $(el, '[role="alert"]')]).toEqual([null, null]);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="choose-file"]'));
    });

    test('FILE-4 a file that can\'t be read is said, and nothing is kept of it', async () => {
        const el = render();
        await choose(el, 'nonsense');
        expect([text(el, '[role="alert"]'), $(el, '[data-note="chosen"]')]).toEqual(["That isn't a Kvell file, or it is damaged.", null]);
        await choose(el, '{}', 60000000);
        expect(text(el, '[role="alert"]')).toBe('That file is too big to be a Kvell file.');
        jest.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function read() {
            this.onerror();
        });
        await choose(el, '{}');
        expect(text(el, '[role="alert"]')).toBe("That file couldn't be read. Please try again.");
    });

    test('before there is a center there is nothing to save, only a file to open', async () => {
        const el = render({ openOnly: true, data: undefined });
        expect([$(el, '[data-action="save-file"]'), $(el, '[data-action="choose-file"]') !== null]).toEqual([null, true]);
        await choose(el, JSON.stringify({ ...file, savedAt: 'x' }));
        expect([text(el, 'label'), text(el, '[data-note="chosen"]')]).toEqual(["The center's name", `${file.location}, saved on a day it doesn't say`]);
    });
});

describe('KIND-6 what a file held, in the location\'s words', () => {
    test('KIND-6 special programs are counted in its word for one', async () => {
        const said = async (words) => {
            const el = render({ data: { ...data, words }, work: { did: 'open', location: 'new', name: 'X', report: { counts: { programs: 2 }, problems: [] } } });
            await settle();
            const lines = [...el.shadowRoot.querySelectorAll('.file-lines li')].map((l) => l.textContent);
            clearPage();
            return lines;
        };
        expect(await said({})).toEqual(['2 special programs']);
        expect(await said({ program: 'odd fandango', programs: 'odd fandangos' })).toEqual(['2 odd fandangos']);
    });
});
