import { LightningElement, api } from 'lwc';

/**
 * Placeholder for the Calendar screen (D91): where the school year is set up. The real screen is
 * built separately and replaces this file; until then it only names itself. Same inputs and events
 * as the other screens: `data`, `today`, `words`; `save`, `navigate`, `needdata`.
 */
export default class KvellSchoolYear extends LightningElement {
    @api data;
    @api today;
    @api words;
}
