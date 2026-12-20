import { createElement } from 'lwc';
import KvellTeacherCard from 'c/kvellTeacherCard';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

// D248: a chosen teacher's card on paper. Invented names only.
function render() {
    const el = createElement('c-kvell-teacher-card', { is: KvellTeacherCard });
    el.data = smallCenter();
    el.today = MONDAY;
    el.focusBack = jest.fn(() => null);
    document.body.appendChild(el);
    return el;
}

const folds = (el) => [...el.shadowRoot.querySelectorAll('[data-panel="details"] .kv-fold')].map((s) => [
    s.querySelector('.kv-fold-title').textContent.trim(),
    s.querySelector('.kv-fold-body').hidden
]);

afterEach(() => {
    resetPage();
});

describe('PRINT-3 a chosen teacher prints every section of their card', () => {
    test('PRINT-3 the browser\'s Print opens Week, Schedule, Contact and Role, and after it they are as they were', async () => {
        const el = render();
        el.open(smallCenter().teachers[0].id);
        await flush();
        const before = folds(el);
        expect(before.map(([, hidden]) => hidden)).toContain(true);

        window.dispatchEvent(new Event('beforeprint'));
        await flush();
        expect(folds(el).map(([, hidden]) => hidden)).toEqual(before.map(() => false));
        // Week's lines are drawn, not only its section opened.
        expect(el.shadowRoot.querySelectorAll('[data-glance-day]').length).toBeGreaterThan(0);

        window.dispatchEvent(new Event('afterprint'));
        await flush();
        expect(folds(el)).toEqual(before);
    });

    test('PRINT-3 with no teacher chosen, Print changes nothing', async () => {
        const el = render();
        await flush();
        window.dispatchEvent(new Event('beforeprint'));
        await flush();
        expect(folds(el)).toEqual([]);
        window.dispatchEvent(new Event('afterprint'));
    });
});
