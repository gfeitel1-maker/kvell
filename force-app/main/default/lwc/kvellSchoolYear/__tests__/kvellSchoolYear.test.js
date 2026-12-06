import { createElement } from 'lwc';
import KvellSchoolYear from 'c/kvellSchoolYear';

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('school year placeholder', () => {
    test('names the screen until the school year setup replaces it', () => {
        const el = createElement('c-kvell-school-year', { is: KvellSchoolYear });
        Object.assign(el, { data: {}, today: '2026-12-07', words: {} });
        document.body.appendChild(el);
        expect([el.shadowRoot.querySelector('.year').textContent, el.today, el.data, el.words]).toEqual(['The school year calendar', '2026-12-07', {}, {}]);
    });
});
