import { LightningElement, api } from 'lwc';

/**
 * Center settings, words and special days. Placeholder until it is built (D77).
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`.
 * Events (every screen): `save` { change } with a change the app passes on (kvellApp), `navigate`
 * { screen, roomId?, teacherId? }, `openday` { date, roomId?, start?, end? }.
 */
export default class KvellSetup extends LightningElement {
    @api data;
    @api today;
}
