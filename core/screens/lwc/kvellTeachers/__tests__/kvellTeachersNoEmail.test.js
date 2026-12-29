// MSG-800, MSG-801 (D276): a teacher's way to get messages on a part that can't send email (Kvell on one
// computer's own words, windows/part.ts): only Copy offered, the default named as it goes (Copy), and Email kept
// from before shown as it is, marked not available now.
import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, withCard, watchBar } from 'kvell-test/testSupport';

jest.mock('c/kvellPart', () => require('../../../../../windows/part.ts'));

function render(data) {
    const el = watchBar(createElement('c-kvell-teachers', { is: KvellTeachers }));
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

afterEach(() => resetPage());

test('MSG-800 MSG-801 TEACH-25 only Copy is offered; the default says Copy; Email kept from before is marked not available now; no email hint', async () => {
    const data = smallCenter();
    data.center = { ...data.center, channels: ['email', 'copy'], defaultChannel: 'email' };
    data.teachers = data.teachers.map((t) => (t.id === 't-ana' ? { ...t, email: '', preferredChannel: 'email' } : t));
    const el = render(data);
    const options = () => [...withCard(el).$('[data-field="preferredChannel"]').options].map((o) => [o.value, o.textContent]);
    withCard(el).$('.kv-row[data-id="t-ana"]').click();
    await flush();
    el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
    await flush();
    expect(options()).toEqual([['', "The center's default (Copy)"], ['copy', 'Copy'], ['email', 'Email (not available now)']]);
    expect(withCard(el).$('[data-field="preferredChannel"]').value).toBe('email');
    expect(withCard(el).$('[id^="channel-hint"]').textContent).toBe('');
});
