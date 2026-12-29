import { LightningElement, api } from 'lwc';

type Person = {
    id: string;
    name: string;
    role?: string;
    placementFacts?: {
        workingWeeks?: readonly number[];
        preference?: string;
        certifications?: readonly string[];
    };
};

export default class KvellPersonPopup extends LightningElement {
    person: Person | null = null;
    anchor: HTMLElement | null = null;
    group = '';
    schedule = '';
    pending = false;
    tray: Element | null = null;

    @api
    open(anchor: HTMLElement, person: Person, group = '', schedule = '') {
        const same = this.anchor === anchor;
        this.close();
        if (same) return;
        this.anchor = anchor;
        // A tray scroll inside another shadow root never reaches the window.
        this.tray = anchor.closest('.column_out');
        this.tray?.addEventListener('scroll', this.position);
        anchor.setAttribute('aria-expanded', 'true');
        this.group = group;
        this.schedule = schedule;
        this.person = person;
        this.pending = true;
    }

    get rows() {
        const info = this.person?.placementFacts;
        return [
            { label: 'Role', value: this.person?.role || this.person?.name },
            { label: 'Placement', value: this.group },
            { label: 'Schedule', value: info?.workingWeeks ? '' : this.schedule },
            { label: 'Preference', value: info?.preference },
            { label: 'Certifications', value: info?.certifications?.join(' · ') }
        ].filter(row => row.value);
    }

    get weeks() {
        const active = this.person?.placementFacts?.workingWeeks;
        if (!active) return null;
        return Array.from({ length: Math.max(8, ...active) }, (_, i) => ({
            number: i + 1, styleName: active.includes(i + 1) ? 'on' : 'off'
        }));
    }

    get weekLabel() {
        const weeks = this.person?.placementFacts?.workingWeeks;
        return weeks?.length ? 'Working weeks ' + weeks.join(', ') : 'No working weeks';
    }

    get box() {
        return this.template?.querySelector<HTMLElement>('.kv-placement-details');
    }

    renderedCallback() {
        const box = this.box;
        if (!box || !this.pending) return;
        this.pending = false;
        box.showPopover?.();
        window.addEventListener('resize', this.position);
        window.addEventListener('scroll', this.position, true);
        window.addEventListener('pointerdown', this.outside, true);
        window.addEventListener('focusin', this.outside, true);
        this.position();
        box.querySelector('button')?.focus({ preventScroll: true });
    }

    outside = (event: Event) => {
        const path = event.composedPath();
        if (this.anchor && !path.includes(this.anchor) && !path.includes((this.template as ShadowRoot).host)) this.close();
    };

    position = () => {
        const box = this.box;
        const anchor = this.anchor;
        if (!box || !anchor) return;
        const r = anchor.getBoundingClientRect();
        const w = window.innerWidth;
        const h = window.innerHeight;
        const clip = this.tray?.getBoundingClientRect();
        if (clip?.height && (r.bottom <= clip.top || r.top >= clip.bottom)) {
            this.close();
            return;
        }
        if (!anchor.isConnected || r.top > h || r.bottom < 0 || r.right < 0 || r.left > w) {
            this.close();
            return;
        }
        const gap = parseFloat(getComputedStyle(box).getPropertyValue('--kv-space-2')) || 0;
        const maxLeft = w - box.offsetWidth - gap;
        const maxTop = h - box.offsetHeight - gap;
        const side = w > 720 && (r.right + gap <= maxLeft || r.left >= box.offsetWidth + 2 * gap);
        const left = side ? (r.right + gap <= maxLeft ? r.right + gap : r.left - gap - box.offsetWidth) : r.left;
        const top = side ? r.top : (r.bottom + gap <= maxTop ? r.bottom + gap : r.top - gap - box.offsetHeight);
        box.style.left = Math.max(gap, Math.min(maxLeft, left)) + 'px';
        box.style.top = Math.max(gap, Math.min(maxTop, top)) + 'px';
    };

    key(event: KeyboardEvent) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        const anchor = this.anchor;
        this.close();
        anchor?.focus({ preventScroll: true });
    }

    edit(event: Event) {
        const id = this.person?.id;
        const field = (event.currentTarget as HTMLElement).dataset['fact'];
        this.close();
        this.dispatchEvent(new CustomEvent('editperson', { detail: { id, field } }));
    }

    disconnectedCallback() {
        this.close();
    }

    @api
    close() {
        if (!this.anchor) return;
        this.anchor.setAttribute('aria-expanded', 'false');
        this.tray?.removeEventListener('scroll', this.position);
        this.tray = null;
        this.anchor = null;
        this.pending = false;
        window.removeEventListener('resize', this.position);
        window.removeEventListener('scroll', this.position, true);
        window.removeEventListener('pointerdown', this.outside, true);
        window.removeEventListener('focusin', this.outside, true);
        if (this.box?.isConnected) this.box.hidePopover?.();
        this.person = null;
        this.dispatchEvent(new CustomEvent('dismissperson'));
    }
}
