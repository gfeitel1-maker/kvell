/**
 * A test host for one screen (or the whole app), standing where kvellSalesforceApp stands: it holds a
 * center's records in the in-memory door (previewCenter: memoryDoor, read back through kvellRecords,
 * changed through kvellSave's save sequence), hands the screen what it reads, listens for the
 * screen's `save` events, saves each change through the door, then sets the screen's `data` to the
 * records read again and answers the change's token through `saved` { token, ok, error, said }, as
 * Salesforce's frame does (SHOW-134). So a test never builds "what Salesforce holds after the save"
 * by hand: the door's own ids, refusals and drafted messages come back as they would.
 *
 *   const host = testHost(el, smallCenter(), { today, me, users, late })
 *   host.sent                 every change the screen sent, in order (tokens and all)
 *   host.data()               the records as the screen was last handed them
 *   host.door                 the in-memory door (its records, its history), for a test to look into
 *   host.refuseNext(message)  the next change is refused by the door in those words, nothing saved
 *   await host.answer()       with `late: true`, answers wait until called: this answers the oldest
 *                             (or `answer(n)` that many), so a test can look at the screen meanwhile
 *   await host.settle()       every save sent so far saved and answered (not those held by `late`)
 *
 * A test that needs an odd answer (one to another token, one with no words, one lost) sets
 * `el.saved` itself, as before. Every name in any example is invented.
 */
import { previewCenter } from './previewCenter';
import { MONDAY } from './testCenters';
import { settle } from './testSupport';

const FAILED = "That change wasn't saved.";

export function testHost(el, start, { today = MONDAY, me = 'u1', users = {}, late = false, at = Date.UTC(2026, 11, 7, 14, 0) } = {}) {
    const center = previewCenter(start, { me, users, today, at });
    const { door, saver } = center;
    const sent = [];
    const refusals = [];
    const held = []; // answers waiting for answer(), oldest first, with `late`
    const running = [];

    // A refusal asked for is the door's own answer, so the save sequence reloads and says it as Salesforce's.
    const apply = door.apply.bind(door);
    // Who a call is from (`{ by }`, another admin a test plays) is passed on.
    door.apply = (change, options) => (refusals.length ? { ok: false, kind: 'refused', message: refusals.shift() } : apply(change, options));

    /** What the frame does once a change and its reloads are done (kvellSalesforceApp.saidAfter). */
    function deliver(change, result) {
        if (!result || result.asked) {
            if (change.token) el.saved = { token: change.token, ok: false, error: result?.asked?.message || FAILED, said: null };
            return;
        }
        el.data = center.data();
        if (change.token) el.saved = { token: change.token, ok: result.ok, error: result.ok ? null : result.message || FAILED, said: result.said ?? null };
    }

    el.addEventListener('save', (event) => {
        const { change } = event.detail;
        sent.push(change);
        const done = saver.save(change).then((result) => {
            if (late) held.push(() => deliver(change, result));
            else deliver(change, result);
        });
        running.push(done);
    });
    el.data = center.data();

    return {
        sent,
        door,
        data: () => center.data(),
        refuseNext(message) {
            refusals.push(message);
        },
        async answer(n = 1) {
            await Promise.all(running);
            for (let i = 0; i < n && held.length; i++) held.shift()();
            await settle();
        },
        async settle() {
            // Until nothing new is sent: an answer can lead the screen to send its next change.
            let count;
            do {
                count = running.length;
                await Promise.all(running);
                await settle();
            } while (running.length !== count);
        }
    };
}
