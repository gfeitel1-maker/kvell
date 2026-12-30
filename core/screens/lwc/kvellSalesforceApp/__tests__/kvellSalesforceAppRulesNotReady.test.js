const fs = require('fs');
const path = require('path');

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.sendMessages', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFile.readPart', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFile.soFar', () => ({ default: jest.fn() }), { virtual: true });
// The rules as a browser has them (Salesforce, Windows, Cloudflare): an address, fetched as the page
// opens. In Jest they are otherwise ready at once, which is how a blank first page went unseen.
jest.mock('@salesforce/resourceUrl/kvellRules', () => ({ default: '/resource/kvellRules' }));

const BYTES = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'staticresources', 'kvellRules.resource'));
const fetched = () => ({ ok: true, status: 200, arrayBuffer: async () => BYTES.buffer.slice(BYTES.byteOffset, BYTES.byteOffset + BYTES.length) });

/** The next fetch of the rules, held until the test says: `ready()` answers it, `fail()` refuses it (503). */
function rulesLater() {
    let answer;
    const waiting = new Promise((resolve) => {
        answer = resolve;
    });
    global.fetch = jest.fn(() => waiting);
    return { ready: () => answer(fetched()), fail: () => answer({ ok: false, status: 503 }) };
}

// One LWC for every page here, as a browser has one: the custom elements it defines can't be defined twice.
const LWC = require('lwc');

/** A page opened afresh: its own modules, so the rules start (and wait) as they do on a page that opens. */
function freshPage() {
    jest.resetModules();
    jest.doMock('lwc', () => LWC);
    const rules = rulesLater();
    const page = {
        rules,
        createElement: require('lwc').createElement,
        KvellSalesforceApp: require('c/kvellSalesforceApp').default,
        KvellApp: require('c/kvellApp').default,
        loadCenter: require('@salesforce/apex/KvellController.loadCenter').default,
        changesSince: require('@salesforce/apex/KvellController.changesSince').default,
        rulesReady: require('c/kvellRules').rulesReady
    };
    page.changesSince.mockResolvedValue({ now: SEEN, me: 'u1', entries: [] });
    return page;
}

// Made-up records, shaped as the Apex loader returns them.
const RECORDS = {
    centers: [{ Id: 'c1', Name: 'Maple Test Center', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c: 'America/New_York' }],
    rooms: [{ Id: 'r1', Name: 'Toddlers 1', Active__c: true, Child_Count__c: 8 }],
    teachers: [{ Id: 't1', Name: 'Ana Example', Role__c: 'Lead', Active__c: true }],
    // A teacher placed on a usual schedule, so the location is set up (SETUP-180); on a day it is closed.
    usualBlocks: [{ Id: 'u0', Teacher__c: 't1', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Saturday', Start_Time__c: '07:00:00.000Z', End_Time__c: '08:00:00.000Z' }]
};
const NOW = Date.UTC(2026, 11, 8, 15, 0);
const SEEN = '2026-12-08T15:00:00.000Z';
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async () => {
    for (let i = 0; i < 6; i++) await flush();
};
const errors = [];

beforeEach(() => {
    errors.length = 0;
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    jest.spyOn(console, 'error').mockImplementation((...args) => errors.push(args.map(String).join(' ')));
});

afterEach(() => {
    document.body.innerHTML = '';
    jest.restoreAllMocks();
    delete global.fetch;
});

/** Mounts the frame as Salesforce, Windows and Cloudflare do; a throw while drawing is the blank page. */
function openFrame(page) {
    const el = page.createElement('c-kvell-salesforce-app', { is: page.KvellSalesforceApp });
    document.body.appendChild(el);
    return el;
}
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
const loading = (el) => el.shadowRoot.querySelector('[role="status"].loading')?.textContent ?? null;
/** Every word on the frame's screens, through each screen's own shadow. */
const said = (el) => {
    const words = (node) => [...(node.shadowRoot ? node.shadowRoot.childNodes : []), ...node.childNodes].map((n) => (n.nodeType === 3 ? n.textContent : words(n))).join(' ');
    return words(el);
};

describe('ACT-1 the first screen waits for the rules, on every platform the frame serves', () => {
    test('ACT-1 the records arrive before the rules: nothing is drawn from them or throws, and Today draws once the rules are ready', async () => {
        const page = freshPage();
        page.loadCenter.mockResolvedValue({ now: SEEN, me: 'u1', records: RECORDS });
        let el;
        expect(() => {
            el = openFrame(page);
        }).not.toThrow();
        await settle();
        expect(errors).toEqual([]);
        expect(app(el)).toBeNull();
        // Not an empty page meanwhile.
        expect(loading(el)).toBe('Loading…');
        page.rules.ready();
        await page.rulesReady();
        await settle();
        expect(errors).toEqual([]);
        expect(app(el)).not.toBeNull();
        expect(loading(el)).toBeNull();
        expect(said(el)).toContain('Share plan');
        app(el).shadowRoot.querySelector('c-kvell-home').shadowRoot.querySelector('[data-panel="plan"] button[aria-expanded]').click();
        await settle();
        expect(said(el)).toContain("Today's plan");
    });

    test('ACT-1 the rules arrive before the records: the screens draw at once, with nothing held yet, and then with the records', async () => {
        const page = freshPage();
        let answer;
        page.loadCenter.mockReturnValue(
            new Promise((resolve) => {
                answer = resolve;
            })
        );
        const el = openFrame(page);
        await settle();
        expect(app(el)).toBeNull();
        page.rules.ready();
        await page.rulesReady();
        await settle();
        expect(app(el)).not.toBeNull();
        answer({ now: SEEN, me: 'u1', records: RECORDS });
        await settle();
        expect(errors).toEqual([]);
        expect(said(el)).toContain('Share plan');
        app(el).shadowRoot.querySelector('c-kvell-home').shadowRoot.querySelector('[data-panel="plan"] button[aria-expanded]').click();
        await settle();
        expect(said(el)).toContain("Today's plan");
    });

    test('ACT-1 rules that could not be loaded are said, with Try again; tried again, the screens draw', async () => {
        const page = freshPage();
        page.loadCenter.mockResolvedValue({ now: SEEN, me: 'u1', records: RECORDS });
        const el = openFrame(page);
        page.rules.fail();
        await settle();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe("Kvell couldn't load its rules. Check the connection and try again.");
        expect(loading(el)).toBeNull();
        expect(app(el)).toBeNull();
        const second = rulesLater();
        el.shadowRoot.querySelector('.again button').click();
        second.ready();
        await page.rulesReady();
        await settle();
        expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
        expect(said(el)).toContain('Share plan');
        app(el).shadowRoot.querySelector('c-kvell-home').shadowRoot.querySelector('[data-panel="plan"] button[aria-expanded]').click();
        await settle();
        expect(said(el)).toContain("Today's plan");
        expect(errors).toEqual([]);
    });
});

describe('ACT-1 a screen drawn with nothing held yet asks nothing of the rules', () => {
    test('ACT-1 kvellApp with no records draws while the rules are not ready', async () => {
        const page = freshPage();
        const el = page.createElement('c-kvell-app', { is: page.KvellApp });
        expect(() => document.body.appendChild(el)).not.toThrow();
        await settle();
        expect(errors).toEqual([]);
    });
});
