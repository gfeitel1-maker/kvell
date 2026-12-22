// @ts-check
/**
 * Kvell's words that are true of one part alone (SHOW-800), here Salesforce's. The shared screens
 * (core/screens/lwc) read them from `c/kvellPart` and name no part themselves. Salesforce takes this file
 * as the component c/kvellPart; every other part's build gives the same name its own file
 * (core/build/screens.mjs: windows/part.js, cloudflare/part.js, core/preview/part.js), with the same
 * keys (scripts/partWords.test.js holds them to that).
 *
 * channels: the ways to send Kvell can send by here (D276); every other way is "not available now" (kvellMessages).
 * emailIn: whether Kvell takes email in here (forwarded and emailed time-off requests, its own address; D276).
 * emailHow: how Email goes, said once under Setup's ways to send ('' says nothing).
 * otherAccess: the note by someone who opens a location through the part's own settings (KvellAccess's 'other').
 * hostCopies: the copies the part's host keeps that erasing a person can't reach, said after "Kvell also can't reach" (TEACH-669).
 * formNotOnline(center): where the time-off form's page isn't online, in the center's own word (FORM-29).
 */
export const PART = Object.freeze({
    channels: Object.freeze(['email', 'copy']),
    emailIn: true,
    emailHow: 'Email is sent through Salesforce, which has a daily limit.',
    otherAccess: 'Through Salesforce',
    hostCopies: "Salesforce's own backups of your org, or anything Kvell deleted that is still in Salesforce's recycle bin, which keeps it for about 15 days",
    /** @param {string} center */
    formNotOnline: (center) =>
        `The form's page isn't online yet, so there is no link to give out. Putting it online is your ${center}'s own step: `
        + `a Salesforce Site, whose terms your ${center} accepts. Whoever looks after your Kvell does it by the deploy-to-org skill, step 7, "Turn on the teacher's time-off form".`
});
