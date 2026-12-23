import { LightningElement, api } from 'lwc';

/**
 * Kvell's logo (D173): the blue "k" mark beside "kvell", or with `mark` the mark alone. Drawn as paths,
 * so it needs no font or file and looks the same on every part. Named "Kvell" for screen readers.
 * Its height comes from where it is placed; its width follows.
 *
 * Types: written in TypeScript (`npm run types`).
 */
export default class KvellLogo extends LightningElement {
    @api mark = false;
}
