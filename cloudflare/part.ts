/**
 * Kvell's words that are true of Kvell on Cloudflare alone (SHOW-800), given to the shared screens as
 * `c/kvellPart` (cloudflare/rollup.config.mjs, core/build/screens.mjs). Same keys as Salesforce's
 * (salesforce/force-app/main/default/lwc/kvellPart/kvellPart.ts, which says what each is).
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
    // TEACH-669, CLOUD-583: what erasing a person can't reach in the cloud.
    hostCopies: "Cloudflare's own copies of what Kvell keeps, which it holds for about 30 days",
    // Never shown here: Kvell on Cloudflare serves the form itself (CLOUD-550).
    formNotOnline: (center: string) => `The form's page isn't online yet, so there is no link to give out. Putting it online is your ${center}'s own step, done by whoever looks after your Kvell.`,
    // People and access, as Cloudflare lets people in: by its own sign-in, which Kvell never changes.
    people: Object.freeze({
        outside: () => ["Whoever runs your Cloudflare account can see your records. Kvell can't stop them."],
        removing: () => [],
        stays: (first: string) => [`${first}'s Cloudflare sign-in is still there. Whoever runs your Cloudflare account closes it.`],
        nameOut: ['Forgets the name and email Kvell remembered from their sign-in. If they sign in again, it remembers them again.'],
        nameStays: ["Cloudflare's own copies of your records, for up to 30 days.", "Their email in Cloudflare's settings, if it is there. Whoever runs your Cloudflare account can take it out."],
        left: () => [],
        notListed: "Someone who isn't listed has to sign in to Kvell once first.",
        late: ''
    })
});
