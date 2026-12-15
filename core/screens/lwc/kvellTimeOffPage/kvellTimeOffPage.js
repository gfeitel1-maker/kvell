// @ts-check
import { LightningElement, api } from 'lwc';
import sendForm from '@salesforce/apex/KvellTimeOffForm.send';

/**
 * The teacher's time-off form on its public page (KvellTimeOff.page, through kvellTimeOffFormApp):
 * the form itself, with Kvell's Apex as the way it sends. Nothing is loaded (FORM-2).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellTimeOffPage extends LightningElement {
    /** @type {string | undefined} which location's form this is, from the link; Kvell's Apex checks it (FORM-22) */
    @api location;
    /** @type {(request: object) => Promise<unknown>} */
    sendRequest = (request) => sendForm({ ...request, location: this.location || undefined });
}
