import type { AssignmentProfile } from './department.ts';
import { staffRows } from './staffRows.ts';

type Scope = Readonly<{ actor: string; installation: string; department: string; source: 'file' | 'api' }>;
export type IntakeHost = Scope & Readonly<{
    profile: Pick<AssignmentProfile, 'imports' | 'words'>;
    roles: readonly string[];
    groups: readonly string[];
    grant: (Scope & { operation: 'previewStaff' }) | null;
    verifiedMatches?: readonly number[];
}>;

export type StaffBatch = Readonly<{
    version: 1;
    staff: readonly Readonly<{ name: string; role: string; group?: string }>[];
}>;

export type IntakeResult =
    | { status: 'denied' | 'invalid' }
    | { status: 'check'; row: number; field: 'row' | 'name' | 'role' | 'group' }
    | { status: 'review'; batch: StaffBatch; pendingHumanConfirmation: number[] };

function only(value: unknown, fields: string[]): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype &&
        Object.keys(value).every(key => fields.includes(key));
}

function label(value: unknown): value is string {
    return typeof value === 'string' && value.length <= 256 && value.trim() !== '' &&
        !/[\p{Cc}\p{Cs}]/u.test(value) && new TextEncoder().encode(value).length <= 256;
}

function unique(choices: readonly string[], value: unknown): value is string {
    return label(value) && choices.includes(value) && choices.indexOf(value) === choices.lastIndexOf(value);
}

export function previewStaff(host: IntakeHost, input: unknown): IntakeResult {
    const { grant, installation, department, source } = host;
    if (!grant || grant.operation !== 'previewStaff' || !label(host.actor) || grant.actor !== host.actor ||
        !label(installation) || !label(department) || (source !== 'file' && source !== 'api') ||
        grant.installation !== installation || grant.department !== department ||
        grant.source !== source || host.profile.imports !== 'allowed') return { status: 'denied' };

    let rows: readonly unknown[];
    if (source === 'file') {
        if (typeof input !== 'string') return { status: 'invalid' };
        try {
            rows = staffRows(input, {
                room: host.profile.words.room, roles: host.roles, groups: ['Unassigned', ...host.groups],
            });
        } catch {
            return { status: 'invalid' };
        }
    } else {
        if (!only(input, ['version', 'staff']) || input['version'] !== 1) return { status: 'invalid' };
        const staff = input['staff'];
        if (!Array.isArray(staff) || staff.length < 1 || staff.length > 500) return { status: 'invalid' };
        rows = staff;
    }

    const staff: StaffBatch['staff'][number][] = [];
    for (const value of rows) {
        const row = staff.length + 1;
        if (!only(value, ['name', 'role', 'group'])) return { status: 'check', row, field: 'row' };
        const { name, role } = value;
        let group = value['group'];
        if (!label(name) || name.length > 75) return { status: 'check', row, field: 'name' };
        if (!unique(host.roles, role)) return { status: 'check', row, field: 'role' };
        if (source === 'file') {
            if (host.roles.filter(choice => choice.toLowerCase() === role.toLowerCase()).length !== 1)
                return { status: 'check', row, field: 'role' };
            if (typeof group !== 'number' || group < 0 || group > host.groups.length)
                return { status: 'check', row, field: 'group' };
            group = group === 0 ? undefined : host.groups[group - 1];
        }
        if (group == null || group === '') staff.push({ name, role });
        else if (unique(host.groups, group)) staff.push({ name, role, group });
        else return { status: 'check', row, field: 'group' };
    }
    const pendingHumanConfirmation = [...new Set(host.verifiedMatches)];
    if (pendingHumanConfirmation.some(row => !Number.isInteger(row) || row < 1 || row > staff.length))
        return { status: 'invalid' };
    return { status: 'review', batch: { version: 1, staff }, pendingHumanConfirmation };
}
