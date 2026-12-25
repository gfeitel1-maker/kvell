import { earlyChildhood } from './earlyChildhood';

/**
 * The department sheets (docs/protocol/kinds.md): what one kind of department calls things and which
 * of Kvell's choices it uses, one file a sheet. Screens ask the sheet; none knows a department itself.
 *
 * This file is the contract. It has no place for a rule, a number, a color or who may open what, and a
 * sheet may ask only for what the lists below hold, which is what Kvell already does
 * (scripts/kinds.test.js refuses anything else).
 *
 * Types: written in TypeScript (`npm run types`).
 */

/** The roles Kvell stores. A sheet names those it uses; it can't add one. */
export const ROLES = ['lead', 'assistant', 'float', 'substitute', 'admin'] as const;
/** The ways to say how many staff a place needs. */
export const NEEDS = ['ratio'] as const;
/** What a department may have or not: a nap time, "Qualified as lead", a school year. */
export const PIECES = ['nap', 'lead', 'schoolYear'] as const;
/** The first setup's steps. */
export const STEPS = ['center', 'rooms', 'teachers', 'schedules'] as const;

export type RoleValue = typeof ROLES[number];
export type NeedWay = typeof NEEDS[number];
export type Piece = typeof PIECES[number];
export type Step = typeof STEPS[number];

/** The words a sheet says, by Kvell's own keys (kvellWords); `nap` only where there is one. */
export type SheetWords = {
    center: string, centers: string, room: string, rooms: string, teacher: string, teachers: string, ageGroup: string, ageGroups: string,
    ratio: string, nap?: string, usualSchedule: string, planning: string, program: string, programs: string,
    child: string, children: string, schoolYear: string,
    /** whose calendar file it is: "the school's calendar" */
    school: string
};

export type Role = {
    /** as it is stored */
    value: RoleValue,
    word: string,
    /** left out where it is made from the word by spelling */
    plural?: string,
    /** what a spreadsheet may call it, beside the center's own word */
    names: readonly string[],
    /** called in to cover, so with no usual week */
    calledIn: boolean,
    /** counts toward the need; the rules count everyone, so no sheet may say otherwise yet */
    counts: true
};

export type Sheet = {
    words: SheetWords,
    roles: readonly Role[],
    needs: readonly NeedWay[],
    pieces: readonly Piece[],
    steps: readonly Step[],
    /** made-up names, for the spreadsheet template and the hints */
    examples: { ageGroups: readonly string[], rooms: readonly string[] }
};

/** Every sheet, by its name. */
export const KINDS: Readonly<Record<string, Sheet>> = Object.freeze({ earlyChildhood });

/** The sheet Kvell's own words come from, where a department's sheet has none. */
export const LAST_RESORT: Sheet = earlyChildhood;

/** KIND-9: said of a location, or a file, whose sheet this Kvell doesn't ship. */
export const UNKNOWN_SHEET = 'Kvell doesn\'t know this department sheet, so it can\'t be shown. Please update Kvell.';

/**
 * A location's sheet, from its center record (`sheet`): blank means the first (KIND-8), the only way the first is kept;
 * another is named. One this Kvell doesn't know is refused in words, never taken for the first (KIND-9). `kinds`: the
 * sheets there are.
 */
export function sheetOf(center?: object | null, kinds: Readonly<Record<string, Sheet>> = KINDS): Sheet {
    const name = String((center as { sheet?: unknown } | null | undefined)?.sheet ?? '').trim();
    if (!name) return LAST_RESORT;
    if (!Object.hasOwn(kinds, name) || kinds[name] === LAST_RESORT) throw new Error(UNKNOWN_SHEET);
    return kinds[name];
}

/** Whether a sheet has a piece. */
export function hasPiece(sheet: Sheet, piece: Piece): boolean {
    return sheet.pieces.includes(piece);
}

/** The month the Calendar's year begins (1 to 12): September where the sheet has a school year, else January. */
export function yearFirstMonth(sheet: Sheet): number {
    return hasPiece(sheet, 'schoolYear') ? 9 : 1;
}

/** Every word a sheet says, its roles' among them, by Kvell's keys ("room", "substitutes"). */
export function sheetWords(sheet: Sheet): Record<string, string> {
    const said: Record<string, string> = { ...sheet.words };
    for (const role of sheet.roles) {
        said[role.value] = role.word;
        if (role.plural) said[`${role.value}s`] = role.plural;
    }
    return said;
}
