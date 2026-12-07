import { utf8Encode } from 'c/kvellSheets';
import { flush, saves, resetPage } from 'kvell-test/testSupport';
import { shownText, labelOf, markedRequired } from 'kvell-test/fieldDriver';
import { render, $, $$, text, panel, rows, click, choose, setField, answer, problems, chosenTeacher, held, center, TEXT } from './leaveKit';

// Reading a request's message: shown only here, what was read marked until checked, adding one by paste, file or forward (LEAVE-8, 9, 13, 52, 53).
// Every name, address and message here is invented. MONDAY is 2026-12-07.

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
    jest.restoreAllMocks();
});

describe('LEAVE-8 a message shows only on this screen, like a reason', () => {
    test('the chosen request shows its message as it came, where it came from and its sender', async () => {
        const el = render();
        await choose(el, 'rq-1');
        expect(text($(el, '.message'))).toBe(TEXT);
        expect(text(panel(el, 'request').querySelector('.kv-panel-kind'))).toBe('Request · Sick · New');
        expect(text(panel(el, 'request').querySelector('.kv-panel-head + .kv-label'))).toBe('Pasted · From ana@center.test');
        await choose(el, 'rq-5');
        expect(text($(el, '.message'))).toBe('Can I have a day off?');
    });
});

describe('LEAVE-9 what was read from a message is marked until checked (D66)', () => {
    test('a pasted, uploaded or emailed request is marked, in a quiet grey box headed by the words (not the dashed problem look, not the chosen blue, U23)', async () => {
        const el = render();
        await choose(el, 'rq-1');
        expect(text($(el, '[data-note="unchecked"]'))).toBe('?Read from the message, not checked yet');
        expect($(el, 'fieldset').className).toBe('kv-fieldset kv-box fields fields_guessed');
        // The "?" line is the frame's first line, its header (U8).
        expect($(el, 'fieldset .guess')).toBe($(el, 'fieldset legend').nextElementSibling);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css.match(/\.fields_guessed \{[^}]*\}/)[0]).not.toMatch(/dashed/);
        // U23: a grey line on the sunken well, never the blue outline that means chosen (D73), and no inner divider.
        expect(css.match(/\.fields_guessed \{([^}]*)\}/)[1].replace(/\s+/g, ' ').trim()).toBe('border-color: var(--kv-line); background: var(--kv-well);');
        expect(css).not.toMatch(/\.fields_guessed > \.guess/);
        expect($(el, '[data-field="startDate"]').value).toBe('2026-12-09');
        expect($(el, '[data-field="start"]').value).toBe('13:00');
        expect($(el, 'input[data-field="wholeDay"]').checked).toBe(false);
    });

    test('D85 Accept is the check: the mark stays until Accept (or Save changes) is answered yes, with no separate "These are right"; a checked request stays unmarked after a reload', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        expect([$(el, '[data-action="confirm"]'), el.shadowRoot.textContent.includes('These are right')]).toEqual([null, false]);
        expect(text($(el, '[data-note="accept-checks"]'))).toBe('Accepting also marks what was read from the message as checked.');
        // Accept saves the check with the request; until its yes, and after a refusal, the mark stays.
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.at(-1)).toMatchObject({ type: 'saveRecord', kind: 'request', record: { id: 'rq-1', status: 'accepted', checked: true } });
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
        await answer(el, sent()[0], false, 'No.');
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[1]);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        const before = sent().length;
        await choose(el, 'rq-5');
        // A change saves itself (SHOW-134), and counts as the check, as Save changes did.
        await setField(panel(el, 'request'), '[data-field="startDate"]', '2026-12-11');
        expect(sent()[before].record).toMatchObject({ id: 'rq-5', checked: true });
        await answer(el, sent()[before]);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        // A fresh screen (a reload, another tab) reads the check from the record.
        const again = render({ ...data, requests: data.requests.map((r) => (r.id === 'rq-2' ? { ...r, checked: true } : r)) });
        await choose(again, 'rq-2');
        expect($(again, '[data-note="unchecked"]')).toBeNull();
        await choose(again, 'rq-1');
        expect($(again, '[data-note="unchecked"]')).not.toBeNull();
    });

    test('SHOW-134 changing a field hides the mark until it saves; a change that can\'t be saved, put back, brings it back; saved, it stays away', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        // An end before the start can't be saved: nothing is sent, and the mark is hidden while it is held.
        await setField(panel(el, 'request'), '[data-field="end"]', '12:00');
        expect(sent()).toEqual([]);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        expect($(el, 'fieldset').className).toBe('kv-fieldset kv-box fields');
        expect(held(el)).toEqual(['Cancel', 'Not saved yet']);
        // Cancel puts back what is saved: nothing was checked, so the mark comes back.
        await click(el, '[data-action="cancel-changes"]');
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
        expect($(el, '[data-field="end"]').value).toBe('17:00');
        expect($(el, '[data-note="held"]')).toBeNull();
        // A change saved, and answered yes, takes the mark away for good.
        await setField(panel(el, 'request'), '[data-field="end"]', '16:00');
        expect(sent()).toHaveLength(1);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        await answer(el, sent()[0]);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        await choose(el, 'rq-2');
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
        await choose(el, 'rq-1');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
    });

    test('a teacher form request was typed by the teacher, so it isn\'t marked; an accepted one is settled', async () => {
        const el = render();
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-3');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        await click(el, '[data-filter="status"][data-key="accepted"]');
        await choose(el, 'rq-4');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        expect($(el, 'fieldset')).toBeNull();
        expect($(el, '[data-action="accept"]')).toBeNull();
        expect(text($(el, '[data-note="accepted"]'))).toBe('Accepted: Mon, Dec 14 to Tue, Dec 15, whole day. Its days are in the absence records.');
    });
});

describe('LEAVE-13 Add a request: paste it or choose its file', () => {
    test('LEAVE-13 U20 the panel is "New request", its one button "Read the message", and Close puts it away, with no Cancel', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        const add = panel(el, 'add');
        expect([text(add.querySelector('h2')), text(add.querySelector('[data-action="save-request"]')), add.querySelector('[data-action="close-panel"]').getAttribute('aria-label'), add.querySelector('[data-action="cancel"]')])
            .toEqual(['New request', 'Read the message', 'Close New request', null]);
        expect($$(el, 'button').filter((b) => text(b) === 'Add request').length).toBe(1);
    });

    test('pasted text is saved as a new request with what was read from it', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        await setField(panel(el, 'add'), 'textarea', 'From: Ben <BEN@center.test>\n\nSick tomorrow', 'input');
        await click(el, '[data-action="save-request"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: {
            source: 'paste', status: 'new', text: 'From: Ben <BEN@center.test>\n\nSick tomorrow',
            from: 'BEN@center.test', teacherId: 't-ben', startDate: '2026-12-08', endDate: null, start: null, end: null, reason: 'Sick'
        }, token: expect.stringMatching(/^leave-\d+$/) }]);
        expect(panel(el, 'add')).toBeNull();
        // SHOW-135: refused, it says why and opens Add request again with the message as pasted.
        await answer(el, sent()[0], false, 'Insufficient access.');
        expect(text($(el, '.note span'))).toBe("The request wasn't added: Insufficient access. What you pasted is still here.");
        expect($(el, '[data-panel="add"] textarea').value).toBe('From: Ben <BEN@center.test>\n\nSick tomorrow');
        await click(el, '[data-action="save-request"]');
        // Once saved, it arrives with its id and opens to be checked.
        el.data = { ...data, requests: [...data.requests, { ...sent()[1].record, id: 'rq-new' }] };
        await flush();
        await answer(el, sent()[1]);
        expect(rows(el).find((r) => r.dataset.id === 'rq-new').getAttribute('aria-pressed')).toBe('true');
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
    });

    test('LEAVE-2 R34 "next week" runs over the center\'s own open days, pasted or read from an email', async () => {
        const data = center();
        data.center = { ...data.center, openWeekdays: [1, 2, 3, 4, 5, '6'] };
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        await setField(panel(el, 'add'), 'textarea', 'From: ana@center.test\n\nI am out all next week', 'input');
        await click(el, '[data-action="save-request"]');
        expect(sent()[0].record).toMatchObject({ teacherId: 't-ana', startDate: '2026-12-14', endDate: '2026-12-19' });
        // An email not yet read is read the same way when it is shown.
        const mailed = render(center({ center: data.center, requests: [{ id: 'rq-m', source: 'email', status: 'new', text: 'From: ana@center.test\n\nI am out all next week' }] }));
        await choose(mailed, 'rq-m');
        expect([$(mailed, '[data-field="startDate"]').value, $(mailed, '[data-field="endDate"]').value]).toEqual(['2026-12-14', '2026-12-19']);
    });

    test('LEAVE-1 only an active teacher is matched to the sender', async () => {
        const data = center();
        data.teachers = [...data.teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t)), { id: 't-new', name: 'Ana Again', active: true, email: 'shared@center.test' }, { id: 't-gone', name: 'Old Ana', active: false, email: 'SHARED@center.test' }];
        const el = render(data);
        const sent = saves(el);
        const add = async (message) => {
            await click(el, '[data-action="add"]');
            await setField(panel(el, 'add'), 'textarea', message, 'input');
            await click(el, '[data-action="save-request"]');
            return sent().at(-1).record;
        };
        expect(await add('From: Ben <BEN@center.test>\n\nSick tomorrow')).toMatchObject({ from: 'BEN@center.test', teacherId: null });
        // An active and an inactive teacher sharing an address: the active one is matched.
        expect(await add('From: shared@center.test\n\nSick tomorrow')).toMatchObject({ teacherId: 't-new' });
    });

    test('LEAVE-3 "out Thursday afternoon from 1 to close" ends at the center\'s usual closing time', async () => {
        const add = async (data) => {
            const el = render(data);
            const sent = saves(el);
            await click(el, '[data-action="add"]');
            await setField(panel(el, 'add'), 'textarea', 'From: Ben <ben@center.test>\n\nout Thursday afternoon from 1 to close', 'input');
            await click(el, '[data-action="save-request"]');
            document.body.removeChild(el);
            return sent()[0].record;
        };
        const data = center();
        expect(await add({ ...data, center: { ...data.center, closeTime: '17:30' } })).toMatchObject({ teacherId: 't-ben', startDate: '2026-12-10', endDate: null, start: '13:00', end: '17:30' });
        // With no closing time known, no times are guessed.
        expect(await add({ ...data, center: { ...data.center, closeTime: undefined } })).toMatchObject({ startDate: '2026-12-10', start: null, end: null });
    });

    test('nothing pasted, or too much, is refused in words; Close closes it', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        await click(el, '[data-action="save-request"]');
        expect(problems(el, '[data-panel="add"]')).toEqual(['Paste the message, or choose its file.']);
        await setField(panel(el, 'add'), 'textarea', 'x'.repeat(32001), 'input');
        expect(problems(el, '[data-panel="add"]')).toEqual([]);
        await click(el, '[data-action="save-request"]');
        expect(problems(el, '[data-panel="add"]')).toEqual(['The message is longer than 32,000 characters. Paste only the part about the time off.']);
        expect(sent()).toEqual([]);
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect(panel(el, 'add')).toBeNull();
    });

    function chooseFile(el, file) {
        const input = $(el, 'input[type="file"]');
        Object.defineProperty(input, 'files', { value: file ? [file] : [], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
    }
    // FileReader answers later; wait (up to a second) until the box shows something.
    async function settle(el) {
        for (let i = 0; i < 100 && !$(el, 'textarea').value; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    }

    test('an .eml file is read in the browser: its readable part fills the box, saved as an upload', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        const eml = 'From: Dov <dov@center.test>\r\nTo: office@center.test\r\nSubject: Trip\r\nDate: Fri, 4 Dec 2026 09:00:00 -0500\r\n\r\nAway Dec 21-23.\r\n';
        chooseFile(el, new File([eml], 'Away.EML', { type: 'message/rfc822' }));
        await settle(el);
        expect($(el, 'textarea').value).toBe('From: Dov <dov@center.test>\nDate: Fri, 4 Dec 2026 09:00:00 -0500\nSubject: Trip\n\nAway Dec 21-23.');
        expect(text($(el, '[data-panel="add"] p.kv-label'))).toBe('Read from Away.EML. You can change the text before adding it.');
        await click(el, '[data-action="save-request"]');
        expect(sent()[0].record).toMatchObject({ source: 'upload', teacherId: 't-dov', reason: 'Planned leave', startDate: '2026-12-21', endDate: '2026-12-23' });
    });

    test('a .txt file; another kind of file, a file over 1 MB, an unreadable file and no file are handled in words', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        chooseFile(el, new File(['Out tomorrow'], 'note.txt', { type: 'text/plain' }));
        await settle(el);
        expect($(el, 'textarea').value).toBe('Out tomorrow');
        chooseFile(el, new File(['x'], 'photo.png', { type: 'image/png' }));
        await flush();
        expect(problems(el, '[data-panel="add"]')).toEqual(['Choose a .txt or .eml file.']);
        const big = new File(['x'], 'big.txt');
        Object.defineProperty(big, 'size', { value: 2 * 1024 * 1024 });
        chooseFile(el, big);
        await flush();
        expect(problems(el, '[data-panel="add"]')).toEqual(['That file is larger than 1 MB. Paste the message instead.']);
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function fail() {
            this.onerror();
        });
        chooseFile(el, new File(['x'], 'broken.txt'));
        await new Promise((resolve) => setTimeout(resolve, 0)); // the read's answer comes a few steps later
        expect(problems(el, '[data-panel="add"]')).toEqual(["That file couldn't be read. Paste the message instead."]);
        chooseFile(el, null);
        await flush();
        expect($(el, 'textarea').value).toBe('Out tomorrow');
    });

    test('a .txt saved by Notepad as UTF-16 ("Unicode"), as UTF-8 with a byte-order mark, or as Windows-1252 ("ANSI") reads as written', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        const message = 'Out Dec 9 \u2013 caf\u00e9 trip, \u201cback\u201d Dec 10';
        const utf16 = Uint8Array.from([0xff, 0xfe, ...Array.from(message).flatMap((ch) => [ch.charCodeAt(0) & 255, ch.charCodeAt(0) >> 8])]);
        chooseFile(el, new File([utf16], 'unicode.txt'));
        await settle(el);
        expect($(el, 'textarea').value).toBe(message);
        await setField(panel(el, 'add'), 'textarea', '', 'input');
        // The byte-order mark isn't part of the message, so an email file starting with one still reads as an email.
        const eml = 'From: Dov <dov@center.test>\r\nSubject: Trip\r\nDate: Fri, 4 Dec 2026 09:00:00 -0500\r\n\r\nAway Dec 21-23.\r\n';
        chooseFile(el, new File([utf8Encode(`\uFEFF${eml}`)], 'bom.eml'));
        await settle(el);
        expect($(el, 'textarea').value).toBe('From: Dov <dov@center.test>\nDate: Fri, 4 Dec 2026 09:00:00 -0500\nSubject: Trip\n\nAway Dec 21-23.');
        await setField(panel(el, 'add'), 'textarea', '', 'input');
        const cp1252 = Uint8Array.from(Array.from(message, (ch) => ({ '\u2013': 0x96, '\u201c': 0x93, '\u201d': 0x94 })[ch] ?? ch.charCodeAt(0)));
        chooseFile(el, new File([cp1252], 'ansi.txt'));
        await settle(el);
        expect($(el, 'textarea').value).toBe(message);
    });

    test('a file reader that gives nothing leaves the box empty, not "null"', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function nothing() {
            Object.defineProperty(this, 'result', { value: null });
            this.onload();
        });
        chooseFile(el, new File([''], 'empty.txt'));
        await flush();
        expect($(el, 'textarea').value).toBe('');
    });
});

describe('LEAVE-53 the note says what is true: forwarding isn\'t set up and the teacher form isn\'t turned on yet (D100, D101)', () => {
    test('LEAVE-53 where requests are chosen and where one is added', async () => {
        const el = render();
        expect(text($(el, '[data-panel="pick"] [data-note="not-built"]'))).toBe("Forwarding emails to Kvell isn't set up yet, and the teacher form isn't turned on yet. For now, paste a message or add its file in Add request.");
        await click(el, '[data-action="add"]');
        expect(text($(el, '[data-panel="add"] [data-note="not-built"]'))).toBe("Forwarding emails to Kvell isn't set up yet, and the teacher form isn't turned on yet. For now, paste a message or add its file here.");
    });
});

describe('LEAVE-13 only the latest file read fills the box', () => {
    function chooseFile(el, file) {
        const input = $(el, 'input[type="file"]');
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
    }
    /** File reads that finish only when released, in any order; null fails the read. */
    function manualReader() {
        const readers = [];
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function hold() {
            readers.push(this);
        });
        return async (i, result) => {
            const r = readers[i];
            if (result === null) r.onerror();
            else {
                Object.defineProperty(r, 'result', { value: utf8Encode(result).buffer });
                r.onload();
            }
            await flush();
        };
    }

    test('LEAVE-13 a file read that finishes after Close does not replace what was pasted next', async () => {
        const release = manualReader();
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        chooseFile(el, new File(['x'], 'old.eml'));
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        await click(el, '[data-action="add"]');
        await setField(panel(el, 'add'), 'textarea', 'From: ana@center.test\n\nSick Dec 9', 'input');
        await release(0, 'From: ben@center.test\n\nVacation Dec 21-23');
        await click(el, '[data-action="save-request"]');
        expect(sent()[0].record).toMatchObject({ source: 'paste', text: 'From: ana@center.test\n\nSick Dec 9' });
    });

    test('LEAVE-13 of two files chosen quickly, the second is shown even if the first finishes last; a late failure says nothing', async () => {
        const release = manualReader();
        const el = render();
        await click(el, '[data-action="add"]');
        chooseFile(el, new File(['x'], 'first.txt'));
        chooseFile(el, new File(['x'], 'second.txt'));
        await release(1, 'Second file: out Dec 10');
        await release(0, 'First file: out Dec 9');
        expect($(el, 'textarea').value).toBe('Second file: out Dec 10');
        expect(text($(el, '[data-panel="add"] p.kv-label'))).toBe('Read from second.txt. You can change the text before adding it.');
        chooseFile(el, new File(['x'], 'third.txt'));
        await setField(panel(el, 'add'), 'textarea', 'Typed instead', 'input');
        await release(2, null);
        expect(problems(el, '[data-panel="add"]')).toEqual([]);
        expect($(el, 'textarea').value).toBe('Typed instead');
    });
});

describe('LEAVE-13 while Add a request is open, no request shows as chosen (U18)', () => {
    test('the chosen row loses its shade and pressed state when Add opens, and gets them back on Close', async () => {
        const el = render();
        await choose(el, 'rq-1');
        const pressed = () => rows(el).filter((r) => r.getAttribute('aria-pressed') === 'true' || r.classList.contains('kv-selected')).map((r) => r.dataset.id);
        expect(pressed()).toEqual(['rq-1']);
        await click(el, '[data-action="add"]');
        expect([pressed(), Boolean(panel(el, 'add'))]).toEqual([[], true]);
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect([pressed(), Boolean(panel(el, 'request'))]).toEqual([['rq-1'], true]);
        // Choosing it again while adding also brings it back.
        await click(el, '[data-action="add"]');
        await choose(el, 'rq-1');
        expect([pressed(), Boolean(panel(el, 'add'))]).toEqual([['rq-1'], false]);
    });

    test('Add request is an outlined button at the right of the list\'s head; solid blue stays for Save and Accept (U7, U22)', () => {
        const el = render();
        const add = $(el, '[data-action="add"]');
        expect([add.className, add.parentElement.className, text(add)]).toEqual(['kv-button kv-button_secondary kv-focus', 'kv-list-head', 'Add request']);
    });
});

describe('LEAVE-9 the request\'s days, with the last day\'s hint under it (U8)', () => {
    test('"Last day" is labelled in a few words, "If more than one" a hint under its box that describes it', async () => {
        const el = render();
        await choose(el, 'rq-1');
        const end = $(el, '[data-field="endDate"]').shadowRoot;
        expect(text(end.querySelector('label'))).toBe('Last day');
        const hint = end.querySelector('.kv-label');
        expect([text(hint), end.querySelector('input').getAttribute('aria-describedby').split(' ')[0]]).toEqual(['If more than one', hint.id]);
    });

    test('U16 U23 SETUP-77 each date shows in its box as Kvell writes it, with the year only when it differs; the first day is marked required', async () => {
        const data = center();
        data.requests[1] = { ...data.requests[1], endDate: '2027-01-04' };
        const el = render(data);
        await choose(el, 'rq-2');
        const shown = (field) => shownText($(el, `[data-field="${field}"]`));
        expect([shown('startDate'), shown('endDate')]).toEqual(['Mon, Dec 21', 'Mon, Jan 4, 2027']);
        const start = $(el, '[data-field="startDate"]');
        expect([labelOf(start), markedRequired(start)]).toEqual(['First day (required)', true]);
        await choose(el, 'rq-5');
        expect([shown('startDate'), shown('endDate')]).toEqual(['', '']);
    });
});

describe('LEAVE-13 the file chooser is a button like every other, its file named beside it (U16)', () => {
    test('Choose a file opens the hidden chooser; the name of the file read shows beside it', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        const input = $(el, 'input[data-field="file"]');
        expect([input.className, input.getAttribute('tabindex'), input.getAttribute('aria-hidden'), text($(el, '[data-action="choose-file"]')), text($(el, '.file-row .kv-label'))]).toEqual(['sr', '-1', 'true', 'Choose a file', 'No file chosen']);
        const opened = jest.spyOn(input, 'click').mockImplementation(() => {});
        await click(el, '[data-action="choose-file"]');
        expect(opened).toHaveBeenCalled();
        const reads = [];
        jest.spyOn(window, 'FileReader').mockImplementation(function reader() {
            this.readAsArrayBuffer = () => reads.push(this);
        });
        Object.defineProperty(input, 'files', { value: [new File(['Out Dec 9'], 'note.txt')], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
        reads[0].result = utf8Encode('Out Dec 9').buffer;
        reads[0].onload();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(text($(el, '.file-row .kv-label'))).toBe('note.txt');
    });
});

describe('LEAVE-52 a forwarded email is read on the screen, as pasted text is when added, and stays unchecked', () => {
    // As Kvell's email address keeps it (LEAVE-50): the subject, then the body with the forwarded lines.
    const FORWARD = 'Subject: Fwd: Out tomorrow\n\nCan you add this?\n\n---------- Forwarded message ---------\nFrom: Ana Example <ana@center.test>\nTo: office@center.test\nSubject: Out tomorrow\n\nI am sick, out tomorrow from 1 to 5pm.';
    const forwarded = (overrides = {}) => ({
        id: 'rq-mail', teacherId: null, source: 'email', kind: null, status: 'new', text: FORWARD, from: 'office.admin@center.test',
        startDate: null, endDate: null, start: null, end: null, checked: false, added: '2026-12-07T15:00:00.000Z', ...overrides
    });
    const withMail = (requests, centerOverrides = {}) => {
        const data = center();
        return { ...data, center: { ...data.center, ...centerOverrides }, requests: [...data.requests, ...requests] };
    };
    const when = (el, id) => text($(el, `.kv-row[data-id="${id}"] .kv-row-what span`));

    test('the teacher, days, times and kind are read from the text, counting from the day it arrived, marked unchecked, and Accept saves them', async () => {
        // Shown two days after it arrived: "tomorrow" is still the day after it arrived.
        const el = render(withMail([forwarded()]), '2026-12-09');
        const sent = saves(el);
        const row = $(el, '.kv-row[data-id="rq-mail"]');
        expect(text(row.querySelector('b'))).toBe('Ana Example');
        expect([...row.querySelectorAll('.kv-row-what span')].map(text)).toEqual(['Tue, Dec 8, 1:00 PM to 5:00 PM', 'Forwarded by email']);
        expect(text(row.querySelector('.kv-tag'))).toBe('Sick');
        await choose(el, 'rq-mail');
        const form = panel(el, 'request');
        expect(chosenTeacher(form)).toBe('t-ana');
        expect(form.querySelector('[data-field="startDate"]').value).toBe('2026-12-08');
        expect(form.querySelector('[data-field="start"]').value).toBe('13:00');
        expect(form.querySelector('[data-field="end"]').value).toBe('17:00');
        expect(text($(el, '[data-note="unchecked"]'))).toBe('?Read from the message, not checked yet');
        expect(text(form.querySelector('.kv-panel-head + .kv-label'))).toBe('Forwarded by email · From ana@center.test');
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.at(-1)).toMatchObject({
            type: 'saveRecord',
            kind: 'request',
            record: { id: 'rq-mail', teacherId: 't-ana', reason: 'Sick', startDate: '2026-12-08', start: '13:00', end: '17:00', status: 'accepted', checked: true }
        });
    });

    test("the sender is the teacher's own From line, never the admin who forwarded it", async () => {
        const stranger = forwarded({ id: 'rq-m2', text: 'Subject: Fwd: Off\n\n---------- Forwarded message ---------\nFrom: Someone <someone@else.test>\n\nOff Dec 9.' });
        const bare = forwarded({ id: 'rq-m3', text: 'Out Dec 10, sick.' });
        const el = render(withMail([stranger, bare]));
        expect(text($(el, '.kv-row[data-id="rq-m2"] b'))).toBe('someone@else.test (no teacher matched)');
        expect(text($(el, '.kv-row[data-id="rq-m3"] b'))).toBe('No teacher matched');
        await choose(el, 'rq-m2');
        expect(text(panel(el, 'request'))).toContain('No active teacher has the address someone@else.test.');
        expect(text(panel(el, 'request'))).not.toContain('office.admin@center.test');
    });

    test("the day it arrived is the center's day, and a date alone, a time it can't read or a time zone it can't read still give an answer", () => {
        // 03:00 on Dec 8 in UTC is still Dec 7 in New York: "tomorrow" is Dec 8.
        const late = forwarded({ added: '2026-12-08T03:00:00.000Z' });
        expect(when(render(withMail([late], { timeZone: 'America/New_York' })), 'rq-mail')).toBe('Tue, Dec 8, 1:00 PM to 5:00 PM');
        expect(when(render(withMail([late], { timeZone: 'Not/A_Zone' })), 'rq-mail')).toBe('Wed, Dec 9, 1:00 PM to 5:00 PM');
        expect(when(render(withMail([forwarded({ added: '2026-12-10' })])), 'rq-mail')).toBe('Fri, Dec 11, 1:00 PM to 5:00 PM');
        expect(when(render(withMail([forwarded({ added: 'soon' })]), '2026-12-08'), 'rq-mail')).toBe('Wed, Dec 9, 1:00 PM to 5:00 PM');
        expect(when(render(withMail([forwarded({ added: null })]), '2026-12-08'), 'rq-mail')).toBe('Wed, Dec 9, 1:00 PM to 5:00 PM');
    });

    test('once anything on it is saved, or it is checked, the saved request speaks for it', async () => {
        const saved = forwarded({ id: 'rq-m4', teacherId: 't-ben', startDate: '2026-12-15', checked: true, reason: 'Other' });
        const checkedEmpty = forwarded({ id: 'rq-m5', checked: true });
        const el = render(withMail([saved, checkedEmpty]));
        expect(text($(el, '.kv-row[data-id="rq-m4"] b'))).toBe('Ben Sample');
        expect(when(el, 'rq-m4')).toBe('Tue, Dec 15');
        expect(when(el, 'rq-m5')).toBe('No dates yet');
        await choose(el, 'rq-m4');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
    });

    test('two forwards of the same message are compared by the teacher read from them (LEAVE-25)', async () => {
        const first = forwarded({ id: 'rq-m6', added: '2026-12-07T13:00:00.000Z' });
        const again = forwarded({ id: 'rq-m7', added: '2026-12-07T14:00:00.000Z' });
        const el = render(withMail([first, again]));
        await choose(el, 'rq-m7');
        expect(text($(el, '[data-note="related"]'))).toContain('This looks like the same message as the request added');
    });
});
