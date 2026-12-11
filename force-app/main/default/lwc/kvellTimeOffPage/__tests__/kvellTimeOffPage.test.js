import { createElement } from 'lwc';
import KvellTimeOffPage from 'c/kvellTimeOffPage';
import sendForm from '@salesforce/apex/KvellTimeOffForm.send';
import { clearPage } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellTimeOffForm.send', () => ({ default: jest.fn() }), { virtual: true });

afterEach(() => {
    clearPage();
});

describe('FORM-2 the public page holds only the form, sending through Kvell\'s Apex', () => {
    test('the form gets a way to send and no data', async () => {
        sendForm.mockResolvedValue({ outcome: 'sent', errors: {} });
        const el = createElement('c-kvell-time-off-page', { is: KvellTimeOffPage });
        document.body.appendChild(el);
        const form = el.shadowRoot.querySelector('c-kvell-time-off-form');
        expect(el.shadowRoot.children).toHaveLength(1);
        expect(form.data).toBeUndefined();
        const request = { email: 'pat@example.invalid' };
        await expect(form.sendRequest(request)).resolves.toEqual({ outcome: 'sent', errors: {} });
        expect(sendForm).toHaveBeenCalledWith(request);
    });
});

describe('FORM-22 the link\'s location goes with the request', () => {
    test('as the link gave it, for Kvell\'s Apex to check; none when the link names none', async () => {
        sendForm.mockResolvedValue({ outcome: 'sent', errors: {} });
        const el = createElement('c-kvell-time-off-page', { is: KvellTimeOffPage });
        el.location = 'c2';
        document.body.appendChild(el);
        const form = el.shadowRoot.querySelector('c-kvell-time-off-form');
        await form.sendRequest({ email: 'pat@example.invalid' });
        expect(sendForm.mock.calls.at(-1)[0]).toEqual({ email: 'pat@example.invalid', location: 'c2' });
        el.location = '';
        await form.sendRequest({ email: 'pat@example.invalid' });
        expect(sendForm.mock.calls.at(-1)[0].location).toBeUndefined();
        expect(el.shadowRoot.children).toHaveLength(1);
    });
});
