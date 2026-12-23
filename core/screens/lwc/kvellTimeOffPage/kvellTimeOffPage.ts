import { LightningElement, api } from 'lwc';
import sendForm from '@salesforce/apex/KvellTimeOffForm.send';

/**
 * The teacher's time-off form on its public page (KvellTimeOff.page, through kvellTimeOffFormApp):
 * the form itself, with Kvell's Apex as the way it sends. Nothing is loaded (FORM-2).
 *
 * Types: written in TypeScript (`npm run types`).
 */
export default class KvellTimeOffPage extends LightningElement {
    /**
     * which location's form this is, from the link; Kvell's Apex checks it (FORM-22)
     */
    @api location: string | undefined;
    sendRequest: (request: object) => Promise<unknown> = (request) => sendForm({ ...request, location: this.location || undefined });
}
