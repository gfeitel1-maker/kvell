/**
 * Kvell's words that are true of Kvell on Cloudflare alone (SHOW-800), given to the shared screens as
 * `c/kvellPart` (cloudflare/rollup.config.mjs, core/build/screens.mjs). Same keys as Salesforce's
 * (salesforce/force-app/main/default/lwc/kvellPart/kvellPart.js, which says what each is).
 */
export const PART = Object.freeze({
    // D276: Copy only until email is built here (CLOUD-5).
    channels: Object.freeze(['copy']),
    // D276: forwarded requests don't come in here yet.
    emailIn: false,
    // Nothing to say of how Email goes: it isn't available here, which the ways to send say (D276).
    emailHow: '',
    // Never shown here: only Salesforce answers that someone opens a location another way.
    otherAccess: 'Through other settings',
    // Never shown here: Kvell on Cloudflare serves the form itself (CLOUD-550).
    /** @param {string} center */
    formNotOnline: (center) => `The form's page isn't online yet, so there is no link to give out. Putting it online is your ${center}'s own step, done by whoever looks after your Kvell.`
});
