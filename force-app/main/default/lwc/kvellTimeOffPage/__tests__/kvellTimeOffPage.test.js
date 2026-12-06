import { createElement } from 'lwc';
import KvellTimeOffPage from 'c/kvellTimeOffPage';
import sendForm from '@salesforce/apex/KvellTimeOffForm.send';

jest.mock('@salesforce/apex/KvellTimeOffForm.send', () => ({ default: jest.fn() }), { virtual: true });

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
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
