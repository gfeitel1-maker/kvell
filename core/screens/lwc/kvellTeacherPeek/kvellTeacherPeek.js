// @ts-check
/** @import { Records, Id, DateText, UsualBlock } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { weekDays, spoken } from 'c/kvellGrid';
import { blockWhat, currentBlocks } from 'c/kvellUsualSchedule';
import { CHANNEL_NAMES } from 'c/kvellMessages';
import { repeatOf } from 'c/kvellRules';
import { roleWord } from 'c/kvellPlacing';
import { word } from 'c/kvellWords';
import { NO_NAME } from 'c/coveragePlaces';

const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * A teacher's card in place, as the usual-rooms board opens it (D210, ROOMS-710): their week first, day by
 * day (each room with its hours, their breaks and their planning time), then their role and how they are
 * reached, with "Open in Teachers" to change any of it there. Read only.
 *
 * This is the one seam for the teacher's card (D211): the board draws only this element, with `data`,
 * `today` and `teacher-id`, and listens for `navigate` { screen: 'teachers', teacherId } and `close`.
 * The rebuilt card takes its place by keeping those, so the board doesn't change with it.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellTeacherPeek extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {DateText | undefined} */
    @api today;
    /** @type {Id | undefined} */
    @api teacherId;

    get teacher() {
        return (this.data?.teachers ?? []).find((t) => t.id === this.teacherId);
    }

    get name() {
        return this.teacher?.name?.trim() || NO_NAME;
    }

    get role() {
        return roleWord(this.teacher?.role, this.data?.words);
    }

    /** The week, one line a day the center opens: "Mon · Infants 1, 7:30 AM to 5:30 PM · Break, 12:00 PM to 12:30 PM". */
    get days() {
        const today = this.today ?? '';
        /** @type {UsualBlock[]} */
        const mine = currentBlocks(this.data, this.teacherId, today).filter((b) => repeatOf(b) === 'weekly' && (!b.effectiveFrom || b.effectiveFrom <= today));
        return weekDays(this.data?.center).map((d) => {
            const blocks = mine.filter((b) => Number(b.weekday) === d).sort((a, b) => a.start.localeCompare(b.start));
            const parts = blocks.map((b) => `${blockWhat(b, this.data)}, ${spoken(b.start, b.end)}`);
            return { key: `d${d}`, day: DAY_SHORT[d], what: parts.length ? parts.join(' · ') : 'Not in' };
        });
    }

    get contact() {
        const t = this.teacher;
        const channel = t?.preferredChannel ? /** @type {Record<string, string>} */ (CHANNEL_NAMES)[t.preferredChannel] ?? t.preferredChannel : '';
        return [
            { key: 'email', label: 'Email', value: t?.email?.trim() || 'None' },
            { key: 'mobile', label: 'Mobile', value: t?.mobile?.trim() || 'None' },
            { key: 'channel', label: `How ${word('messages', this.data?.words)} go`, value: channel || "The center's usual way" }
        ];
    }

    get openLabel() {
        return `Open ${this.name} in Teachers`;
    }

    open() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers', teacherId: this.teacherId } }));
    }

    get closeLabel() {
        return `Close ${this.name}'s card`;
    }

    close() {
        this.dispatchEvent(new CustomEvent('close'));
    }

    /** @param {KeyboardEvent} event Escape closes it, as Close does. */
    key(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.close();
    }
}
