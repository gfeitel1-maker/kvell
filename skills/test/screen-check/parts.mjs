// Which pictures a run takes. A whole run takes every screen at each size it is for, then the printed pages.
// GitHub shares them between runs side by side (--part 1/2): each picture belongs to exactly one part.
import { SCREENS, SIZES, PRINTS, PAPER } from './screens.mjs';

/** Every screen at each size, then every printed page, by the name its pictures begin with. */
export const ALL = [
    ...SIZES.flatMap((size) => SCREENS.filter((s) => (!size.only || size.only.includes(s.name)) && (!s.sizes || s.sizes.includes(size.key))).map((s) => `${size.key}-${s.name}`)),
    ...PRINTS.map((p) => `${PAPER.key}-${p.name}`)
];

/** "1/2" as { part: 1, of: 2 }; null for anything else. */
export function readPart(value) {
    const [, part, of] = /^([1-9])\/([1-9])$/.exec(value ?? '') ?? [];
    return part && Number(part) <= Number(of) ? { part: Number(part), of: Number(of) } : null;
}

/** Whether this part takes the screen or page of that name: every second one of two, so long and short screens are shared out. */
export const takes = ({ part, of }, name) => ALL.indexOf(name) % of === part - 1;

/** Whether this part looks after an approved picture: the part that takes its screen; the first, for a screen there no longer is. */
export function looksAfter(share, picture) {
    const name = ALL.includes(picture) ? picture : picture.replace(/-(top|middle|bottom)$/, '');
    return ALL.includes(name) ? takes(share, name) : share.part === 1;
}
