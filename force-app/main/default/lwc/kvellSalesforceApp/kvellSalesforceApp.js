import { LightningElement } from 'lwc';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import addCover from '@salesforce/apex/KvellController.addCover';
import { toCenterData } from 'c/kvellRecords';
import { addDays, todayIn } from 'c/coverageRules';

const BEFORE = 7; // days loaded before the chosen date
const AFTER = 35; // and after it

/**
 * Kvell in Salesforce: loads the center's records, turns them into the rules input, and hands
 * them to kvellApp, answering its events. Everything else lives in kvellApp so it also runs in
 * the preview with no Salesforce.
 */
export default class KvellSalesforceApp extends LightningElement {
    data;
    today;
    error;
    loaded = { from: null, to: null };

    connectedCallback() {
        // The browser's date is close enough to pick what to load; today is then the center's own.
        this.load(todayIn(undefined, Date.now()), true);
    }

    async load(date, setToday = false) {
        const from = addDays(date, -BEFORE);
        const to = addDays(date, AFTER);
        try {
            this.data = toCenterData(await loadCenter({ fromDate: from, toDate: to }));
            this.loaded = { from, to };
            this.error = undefined;
            if (setToday) this.today = todayIn(this.data.center.timeZone, Date.now());
        } catch (e) {
            this.error = messageOf(e);
        }
    }

    handleNeedData(event) {
        const { date } = event.detail;
        if (date < this.loaded.from || date > this.loaded.to) this.load(date);
    }

    async handleSave(event) {
        const { change } = event.detail;
        try {
            if (change.type === 'addCover') {
                const { teacherId, roomId, date, start, end } = change.cover;
                await addCover({ teacherId, roomId, coverDate: date, startTime: start, endTime: end });
                await this.load(date);
            }
        } catch (e) {
            this.error = messageOf(e);
        }
    }
}

function messageOf(error) {
    return error?.body?.message ?? error?.message ?? 'Something went wrong. Please try again.';
}
