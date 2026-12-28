import { word, Word } from 'c/kvellWords';
import type { Records, Id } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';

/** the center's renamed words */
export type Words = Record<string, string> | undefined;
/** the navigation fields a screen was given */
export type Target = { roomId?: Id | null, teacherId?: Id | null, [field: string]: unknown };
export type TitleFrom = { data?: Records | null, target: Target, words: Words };
export type Screen = { key: string, label?: string | ((words: Words) => string), group?: number, within?: string, component?: string, takes: string[], editor?: string, title?: (from: TitleFrom) => string };

/**
 * Kvell's screens, described once. Each: `key` (what `navigate` names), `label` (its name in the
 * list of screens and its title; a function of the center's words where they name it), `group`
 * (where it sits in the list of screens, a line between groups; none for a screen reached only
 * from elsewhere, which may mark `within` as current), `component` (the screen's component, given the
 * navigation fields), `takes` (the navigation fields it is given: a field another screen sends
 * that its screen doesn't take is dropped), `editor` (the component that can hold an import still
 * saving, the one thing leaving asks about, SHOW-35) and `title` (when the title isn't the label).
 *
 * The template still needs one `lwc:if` per screen, each attribute reading `target`.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
/**
 * The start page's name (D214, SHOW-645; "Today" before it): in the list of screens, its heading and
 * what a screen reader is told. Written once, here, so another word is one change.
 */
export const START_PAGE = 'This week';

/** People and access's key: the one screen not everyone is offered. */
export const PEOPLE = 'people';

/** The move to People and access (docs/engineering/access-move.md): there only while the door's load says a move is open, and only for whoever runs it. */
export const MOVE = 'move';

export const SCREENS: Screen[] = [
    // D208: daily work first (the start page, Coverage, Calendar, Time off, To send), then the center's own setup under GROUP_LABELS[2].
    { key: 'home', label: START_PAGE, group: 1, component: 'c-kvell-home', takes: [] },
    { key: 'day', label: 'Coverage', group: 1, takes: [] },
    { key: 'calendar', label: 'Calendar', group: 1, component: 'c-kvell-school-year', takes: [] },
    // Today's "Record an absence" sends recordAbsence (SHOW-92), a teacher's week teacherId (LEAVE-23), This week's Time off count startTab (D237).
    { key: 'leave', label: 'Time off', group: 1, component: 'c-kvell-leave', takes: ['teacherId', 'requestId', 'recordAbsence', 'startTab'] },
    // Today's failed message asks To send to open it (MSG-14, U3).
    { key: 'tosend', label: 'To send', group: 1, component: 'c-kvell-to-send', takes: ['messageId', 'write'] },
    { key: 'rooms', label: (words) => Word('rooms', words), group: 2, component: 'c-kvell-rooms', takes: ['roomId', 'ageGroupId'] },
    { key: 'teachers', label: (words) => Word('teachers', words), group: 2, component: 'c-kvell-teachers', takes: ['teacherId'] },
    // Another screen may open one of its sections, as the first setup's "Open a Kvell file" opens History, holding Back up or move (FILE-9, D262);
    // anything asking for History opens Setup's History section (D151).
    { key: 'setup', label: 'Setup', group: 2, component: 'c-kvell-setup', editor: 'c-kvell-setup', takes: ['startSection'] },
    // Who may open what, only where the door says the center uses it and whoever is signed in may (kvellApp `opensPeople`).
    { key: PEOPLE, label: 'People and access', group: 2, component: 'c-kvell-people', takes: [] },
    // Reached from Setup, and in no list of screens (kvellApp `opensMove`).
    { key: MOVE, label: 'Move to People and access', within: 'setup', component: 'c-kvell-move', takes: [] },
    // Reached from the list of locations (SHOW-140), so it isn't in the list of screens.
    { key: 'locations', label: (words) => `All ${word('locations', words)}`, takes: [] },
    {
        key: 'room',
        within: 'rooms',
        component: 'c-kvell-room-week',
        takes: ['roomId'],
        title: ({ data, target, words }) => data?.rooms?.find((r) => r.id === target.roomId)?.name?.trim() || Word('room', words)
    },
    {
        key: 'teacher',
        within: 'teachers',
        component: 'c-kvell-teacher-week',
        // weekOf: a day of the week to open on (SHOW-826); else today's.
        takes: ['teacherId', 'weekOf'],
        title: ({ data, target, words }) => data?.teachers?.find((t) => t.id === target.teacherId)?.name?.trim() || Word('teacher', words)
    }
];

/**
 * The small label over a group in the list of screens (D208), by its number; a group with none has only a line.
 * Never "Setup", which names a screen in that group (SHOW-601). In the center's own word for itself (D265).
 */
export const GROUP_LABELS: Record<number, (words: CenterWords) => string> = { 2: (words) => Word('center', words) };

/** The screen with that key, or undefined. */
export function screenOf(key: string): Screen | undefined {
    return SCREENS.find((s) => s.key === key);
}

/** A screen's name in the center's words. */
export function labelOf(screen: Screen, words: Words): string | undefined {
    return typeof screen.label === 'function' ? screen.label(words) : screen.label;
}

/** The navigation fields `screen` takes from `detail`, each null when not sent. */
export function targetOf(screen: Screen, detail: Record<string, unknown> = {}): Target {
    return Object.fromEntries(screen.takes.map((field) => [field, detail[field] ?? null]));
}
