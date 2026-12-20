/**
 * The teacher form in the preview and the trial site (D269, FORM-30): Setup's switch, the location's link
 * and Make a new link work as they do on Salesforce and Cloudflare, with nothing leaving the page. Each
 * location's key is made with the browser's crypto and held only in the page (never in its storage, so
 * a reload forgets it, CLOUD-581). The link is the preview's own page with `#form=<key>`: opened in the
 * same tab, the page shows only the form (app.js), and a request sent lands in Time off's New list, matched
 * by the teacher's email as on Cloudflare (FORM-3 to FORM-10, FORM-22 to FORM-24), saved through the door
 * as made by the teacher form, never by an admin.
 *
 * previewForm(door, { today, base, now }) -> { link(location, make), opens(key), send(key, request) }
 */
import { checkForm } from 'c/kvellTimeOffForm';
import { requestChecks } from 'c/kvellRules';
import { toCenterData } from 'c/kvellRecords';

/** Who a form request is from in the preview's history, never an admin. */
export const FORM_BY = 'preview-form';
/** How History names it, as on Cloudflare. */
export const FORM_NAME = 'the teacher form';
const KEY_SHAPE = /^[A-Za-z0-9_-]{32,}$/;
const PER_EMAIL_PER_DAY = 3;
const PER_CENTER_PER_DAY = 50;
const OFFICE = 'Please contact the office.';

/** `#form=<key>` in a page address: the key, or null. */
export function keyIn(hash) {
    const m = /^#form=([^&]*)$/.exec(hash ?? '');
    return m && KEY_SHAPE.test(m[1]) ? m[1] : null;
}

/** A new key, 32 random bytes written URL-safe (43 characters), as KvellFormLink makes one. */
export function newKey() {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function previewForm(door, { today, base, now = () => new Date() }) {
    const keys = new Map(); // location id -> key, in this page only
    const taken = []; // the form requests saved while the page is open: { location, address }, counted for the day's limits
    const answer = (outcome, errors = {}, message = null) => ({ outcome, errors, message });

    /** FORM-25: the location whose key this is, when exactly one has it. */
    function opens(key) {
        if (!KEY_SHAPE.test(key ?? '')) return null;
        const found = [...keys].filter(([, k]) => k === key).map(([location]) => location);
        return found.length === 1 ? found[0] : null;
    }

    return {
        /** FORM-26, FORM-27: the location's link as readLink answers it; made new ('new'), or made only where there is none ('ifNone'). */
        link(location, make = null) {
            if (make === 'new' || (make === 'ifNone' && !keys.has(location))) keys.set(location, newKey());
            const key = keys.get(location);
            return { location, state: key ? 'set' : 'none', link: key ? `${base()}#form=${key}` : null, message: null };
        },
        opens,
        /** One request from the form, answered { outcome, errors, message } as KvellTimeOffForm.send answers it. */
        send(key, request) {
            const r = request ?? {};
            // FORM-7, FORM-8: a bot is thanked and saved nowhere.
            if ((typeof r.extra === 'string' && r.extra !== '') || typeof r.elapsedMs !== 'number' || !(r.elapsedMs >= 3000)) return answer('sent');
            // FORM-4: every field, as the page checks it (the same words).
            const errors = checkForm({ email: r.email ?? '', kind: r.kind ?? '', firstDay: r.firstDay ?? '', lastDay: r.lastDay ?? '', wholeDay: r.wholeDay === true, start: r.startTime ?? '', end: r.endTime ?? '', note: r.note ?? '', extra: '' }, today);
            if (Object.keys(errors).length) return answer('check', errors);
            // FORM-22, FORM-24, FORM-25: a key no location has, or a location whose form is off, answers the same.
            const location = opens(key);
            const loaded = location ? door.load(null, null, location) : null;
            const center = loaded?.records.centers.find((c) => c.Id === location);
            if (!center || center.Form_Off__c === true) return answer('closed');
            const data = toCenterData(loaded.records);
            const address = r.email.trim().toLowerCase();
            const sick = r.kind === 'sick';
            // FORM-23 (R47): refused only on facts about the dates.
            const clock = now();
            const time = `${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`;
            const asked = { startDate: r.firstDay, endDate: r.lastDay || r.firstDay, start: r.wholeDay ? null : r.startTime, end: r.wholeDay ? null : r.endTime, sick };
            const refusing = requestChecks(data, asked, { date: today, time }).find((c) => c.refuses);
            const words = (center.Form_Words__c ?? '').trim() || OFFICE;
            if (refusing?.check === 'closed') return answer('refused', {}, "We're closed that day.");
            if (refusing?.check === 'noNewTimeOff') return answer('refused', {}, `We're not taking new time-off requests for that day. ${words}`);
            if (refusing) return answer('refused', {}, `That's less notice than we need. ${words}`);
            // FORM-9, FORM-10: today's form requests at this location, and from this address (the page lives a day at most).
            const todays = taken.filter((t) => t.location === location);
            if (todays.length >= PER_CENTER_PER_DAY) return answer('full');
            if (todays.filter((t) => t.address === address).length >= PER_EMAIL_PER_DAY) return answer('tooMany');
            // FORM-6: linked only to the location's one active teacher with this address.
            const matched = (loaded.records.teachers ?? []).filter((t) => t.Active__c === true && !(t.Inactive_From__c && t.Inactive_From__c <= today) && (t.Email__c ?? '').trim().toLowerCase() === address);
            const fields = { Source__c: 'Form', Status__c: 'New', From__c: address, Kind__c: r.kind === 'sick' ? 'Sick' : r.kind === 'vacation' ? 'Vacation' : 'Other', Start_Date__c: r.firstDay };
            if (r.lastDay) fields.End_Date__c = r.lastDay;
            if (!r.wholeDay) Object.assign(fields, { Start_Time__c: r.startTime, End_Time__c: r.endTime });
            if (r.note?.trim()) fields.Text__c = r.note.trim();
            if (matched.length === 1) fields.Teacher__c = matched[0].Id;
            // FORM-3: one request, New, source Form, through the door as the teacher form's change.
            const saved = door.apply({ label: 'Added a request from the teacher form', area: 'Requests', action: 'Added', seen: door.now(), location, words: {}, steps: [{ op: 'create', o: 'Kvell_Request__c', name: 'Time-off request', fields }] }, { by: FORM_BY });
            if (!saved.ok) return answer('closed');
            taken.push({ location, address });
            return answer('sent');
        }
    };
}
