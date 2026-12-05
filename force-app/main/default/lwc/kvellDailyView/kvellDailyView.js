import { LightningElement, api } from 'lwc';
import { toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';

const PX_PER_MINUTE = 1.2;
const DEFAULT_HOURS = { open: '07:00', close: '18:00' };

/**
 * The daily view (D42): one day, every room. Time runs down the left, rooms across the top (D31).
 * It only shows what the coverage rules worked out (`plan` from coverageRules.planDay); it decides
 * nothing itself and never suggests anyone (D23).
 *
 * Events: `assigncover` { roomId, start, end } when an "under" stretch is chosen;
 *         `openteacher` { teacherId } when a teacher is chosen.
 */
export default class KvellDailyView extends LightningElement {
    @api plan;
    @api rooms = [];
    @api teachers = [];
    @api words;

    get isClosed() {
        return Boolean(this.plan?.closed);
    }

    get closedText() {
        return `${Word('closedDay', this.words)}.`;
    }

    get range() {
        const hours = this.plan?.hours ?? DEFAULT_HOURS;
        const start = Math.floor(toMinutes(hours.open) / 60) * 60;
        const end = Math.ceil(toMinutes(hours.close) / 60) * 60;
        return { start, end };
    }

    get bodyStyle() {
        const { start, end } = this.range;
        return `height:${(end - start) * PX_PER_MINUTE}px`;
    }

    get hourLabels() {
        const { start, end } = this.range;
        const labels = [];
        for (let m = start; m < end; m += 60) {
            labels.push({ key: `h${m}`, label: hourLabel(m), style: `top:${(m - start) * PX_PER_MINUTE}px` });
        }
        return labels;
    }

    get columns() {
        if (!this.plan) return [];
        const byId = new Map((this.rooms ?? []).map((r) => [r.id, r]));
        const teachers = new Map((this.teachers ?? []).map((t) => [t.id, t]));
        return this.plan.rooms
            .map((planned) => ({ planned, room: byId.get(planned.roomId) ?? { id: planned.roomId, name: planned.roomId } }))
            .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || a.room.name.localeCompare(b.room.name))
            .map(({ planned, room }) => ({
                id: room.id,
                name: room.name,
                needs: this.needsLabel(planned),
                blocks: this.blocksFor(room.id, teachers),
                alerts: this.alertsFor(planned, room.name)
            }));
    }

    needsLabel(planned) {
        const needs = [...new Set(planned.required.map((r) => r.need).filter((n) => n !== 0))];
        if (needs.includes(null)) return `${word('ageGroup', this.words)}?`;
        if (needs.length === 0) return 'needs 0';
        const min = Math.min(...needs);
        const max = Math.max(...needs);
        return min === max ? `needs ${max}` : `needs ${min} to ${max}`;
    }

    blocksFor(roomId, teachers) {
        const segments = [];
        for (const t of this.plan.teachers) {
            for (const s of t.segments) {
                if (s.place === 'room' && s.roomId === roomId) segments.push({ ...s, teacherId: t.teacherId });
            }
        }
        segments.sort((a, b) => toMinutes(a.start) - toMinutes(b.start) || a.teacherId.localeCompare(b.teacherId));
        // Side-by-side lanes so overlapping teachers never hide each other.
        const laneEnds = [];
        for (const s of segments) {
            let lane = laneEnds.findIndex((end) => end <= toMinutes(s.start));
            if (lane === -1) lane = laneEnds.length;
            laneEnds[lane] = toMinutes(s.end);
            s.lane = lane;
        }
        const lanes = Math.max(1, laneEnds.length);
        return segments.map((s) => {
            const teacher = teachers.get(s.teacherId) ?? { name: s.teacherId };
            const isCover = Boolean(s.coverId);
            const lead = teacher.role === 'lead' ? ` (${word('lead', this.words)})` : '';
            return {
                key: `${s.teacherId}-${s.start}-${s.coverId ?? 'usual'}`,
                teacherId: s.teacherId,
                label: `${isCover ? '✓ ' : ''}${teacher.name}`,
                title: `${teacher.name}${lead}, ${s.start} to ${s.end}${isCover ? `, ${word('covering', this.words)}` : ''}`,
                className: `block kv-card kv-focus${isCover ? ' block_cover' : ''}`,
                style: `${this.position(s.start, s.end)};left:${(s.lane * 100) / lanes}%;width:${100 / lanes}%`
            };
        });
    }

    alertsFor(planned, roomName) {
        const under = planned.under.map((u) => ({
            key: `under-${u.start}`,
            kind: 'under',
            start: u.start,
            end: u.end,
            label: `⚠ ${u.short} ${word('under', this.words)}`,
            ariaLabel: `${roomName}: ${u.short} ${word('under', this.words)} from ${u.start} to ${u.end}. Assign ${word('cover', this.words)}.`,
            className: 'alert kv-alert kv-focus',
            style: this.position(u.start, u.end),
            actionable: true
        }));
        const noLead = planned.noLead.map((n) => ({
            key: `nolead-${n.start}`,
            kind: 'noLead',
            start: n.start,
            end: n.end,
            label: '◇',
            ariaLabel: `${roomName}: no ${word('lead', this.words)} from ${n.start} to ${n.end}.`,
            className: 'alert alert_lead kv-alert',
            style: this.position(n.start, n.end),
            actionable: false
        }));
        return [...under, ...noLead];
    }

    position(start, end) {
        const { start: rangeStart, end: rangeEnd } = this.range;
        const from = Math.max(rangeStart, toMinutes(start));
        const to = Math.min(rangeEnd, toMinutes(end));
        return `top:${(from - rangeStart) * PX_PER_MINUTE}px;height:${Math.max(0, to - from) * PX_PER_MINUTE}px`;
    }

    handleAlert(event) {
        const { roomId, start, end } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent('assigncover', { detail: { roomId, start, end } }));
    }

    handleTeacher(event) {
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }
}

function hourLabel(minutes) {
    const h = Math.floor(minutes / 60);
    const suffix = h < 12 || h === 24 ? 'AM' : 'PM';
    const twelve = h % 12 === 0 ? 12 : h % 12;
    return `${twelve} ${suffix}`;
}
