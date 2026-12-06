import { LightningElement, api } from 'lwc';

/**
 * One teacher's week. Placeholder until it is built (D77).
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`. `teacherId`.
 * Events (every screen): `save` { change } with a change the app passes on (kvellApp), `navigate`
 * { screen, roomId?, teacherId? }, `openday` { date, roomId?, start?, end? }.
 */
export default class KvellTeacherWeek extends LightningElement {
    @api data;
    @api today;
    @api teacherId;
}
