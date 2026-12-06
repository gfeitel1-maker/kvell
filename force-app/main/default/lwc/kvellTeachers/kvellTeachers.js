import { LightningElement, api } from 'lwc';

/**
 * Teachers and their usual schedules. Placeholder until it is built (D77).
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`.
 * Events (every screen): `save` { change } with a change the app passes on (kvellApp), `navigate`
 * { screen, roomId?, teacherId? }, `openday` { date, roomId?, start?, end? }.
 */
export default class KvellTeachers extends LightningElement {
    @api data;
    @api today;
}
