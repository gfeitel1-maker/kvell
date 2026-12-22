/**
 * Kvell's words that are true of Kvell on one computer alone (SHOW-800), given to the shared screens as
 * `c/kvellPart` (windows/rollup.config.mjs, core/build/screens.mjs). Same keys as Salesforce's
 * (salesforce/force-app/main/default/lwc/kvellPart/kvellPart.js, which says what each is).
 */
export const PART = Object.freeze({
    // D276: Copy only; no email from one computer (DESK-5).
    channels: Object.freeze(['copy']),
    // D276: no email comes in to one computer.
    emailIn: false,
    // Nothing to say of how Email goes: it isn't available here, which the ways to send say (D276).
    emailHow: '',
    // Never shown here: only Salesforce answers that someone opens a location another way.
    otherAccess: 'Through other settings',
    // TEACH-669, DESK-8: what erasing a person can't reach on one computer.
    hostCopies: 'copies of Kvell\'s file already made, and backups of this computer',
    // Never shown here: there is no form on one computer (FORM-28, its own words from the host).
    /** @param {string} center */
    formNotOnline: (center) => `The form's page isn't online yet, so there is no link to give out. Putting it online is your ${center}'s own step, done by whoever looks after your Kvell.`
});
