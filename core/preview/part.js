/**
 * Kvell's words for the preview and the trial site built from it (SHOW-800), given to the shared screens
 * as `c/kvellPart` (core/preview/rollup.config.mjs, cloudflare/trial/rollup.config.mjs). Same keys as
 * Salesforce's (salesforce/force-app/main/default/lwc/kvellPart/kvellPart.ts, which says what each is).
 */
import { PART as SALESFORCE } from '../../salesforce/force-app/main/default/lwc/kvellPart/kvellPart.ts';
import { PART as CLOUDFLARE } from '../../cloudflare/part.ts';

export const PART = Object.freeze({
    // D276: the preview and the trial imitate Kvell where it does the most (Salesforce, the Full part): Email and
    // Copy, a message by Email marked sent in the page (MSG-12), nothing sent.
    channels: Object.freeze(['email', 'copy']),
    // As Salesforce: its examples hold requests forwarded by email.
    emailIn: true,
    // D228: the preview says nothing of what it is, and sends nothing (MSG-12 marks a message sent in the page).
    emailHow: '',
    // Never shown here: only Salesforce answers that someone opens a location another way.
    otherAccess: 'Through other settings',
    // TEACH-669: the preview keeps nothing, so there is no copy of it.
    hostCopies: 'copies of this page kept on this computer',
    // Never shown here: the preview makes its own form links (FORM-30).
    /** @param {string} center */
    formNotOnline: (center) => `The form's page isn't online yet, so there is no link to give out. Putting it online is your ${center}'s own step, done by whoever looks after your Kvell.`,
    // The preview says nothing of what it is (D228).
    people: Object.freeze({
        fromAccount: 'Done by whoever runs the account Kvell is kept in',
        outside: () => ["Whoever runs the account Kvell is kept in can see your records. Kvell can't stop them."],
        removing: () => [],
        /** @param {string} first */
        stays: (first) => [`${first}'s own sign-in is still there. Whoever runs the account Kvell is kept in closes it.`],
        nameOut: ['Forgets the name and email Kvell remembered from their sign-in.'],
        nameStays: [],
        left: () => [],
        notListed: "Someone who isn't listed has to sign in to Kvell once first.",
        late: ''
    }),
    /**
     * The preview's made-up moves play a part's own, so the words are that part's, by what the page itself holds. The trial opens none.
     * @param {{ salesforce?: unknown }} [page]
     */
    move: (page) => (page?.salesforce ? SALESFORCE : CLOUDFLARE).move()
});
