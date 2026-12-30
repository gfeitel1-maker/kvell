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

function deniedScope(host: IntakeHost) {
    const { grant, installation, department, source } = host;
    return !grant || grant.operation !== 'previewStaff' || !label(host.actor) || grant.actor !== host.actor ||
        !label(installation) || !label(department) || (source !== 'file' && source !== 'api') ||
        grant.installation !== installation || grant.department !== department ||
        grant.source !== source || host.profile.imports !== 'allowed';
}

export function previewStaff(host: IntakeHost, input: unknown): IntakeResult {
    const { source } = host;
    if (deniedScope(host)) return { status: 'denied' };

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
    const { verifiedMatches = [] } = host;
    if (!Array.isArray(verifiedMatches)) return { status: 'invalid' };
    const pendingHumanConfirmation = [...new Set(verifiedMatches)];
    if (pendingHumanConfirmation.some(row => !Number.isInteger(row) || row < 1 || row > staff.length))
        return { status: 'invalid' };
    return { status: 'review', batch: { version: 1, staff }, pendingHumanConfirmation };
}

type ApiHost = Omit<IntakeHost, 'verifiedMatches' | 'source'> & {
    source: 'api';
    matches: (batch: StaffBatch) => Promise<readonly number[]>;
};

function reply(status: number, result: IntakeResult = { status: 'invalid' }) {
    return Response.json(result, {
        status,
        headers: { 'Cache-Control': 'no-store', ...(status === 405 ? { Allow: 'POST' } : {}) },
    });
}

async function readBatch(request: Request): Promise<string | null> {
    const limit = 1024 * 1024;
    const size = request.headers.get('Content-Length');
    if (size !== null && (!/^\d+$/.test(size) || Number(size) > limit)) return null;
    if (!request.body) return '';
    const reader = request.body.getReader();
    const bytes = new Uint8Array(limit);
    let length = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value.byteLength > limit - length) {
                void reader.cancel().catch(() => undefined);
                return null;
            }
            bytes.set(value, length);
            length += value.byteLength;
        }
    } finally {
        reader.releaseLock();
    }
    if (size !== null && Number(size) !== length) return '';
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
}

function parseBatch(text: string): unknown {
    const body: unknown = JSON.parse(text);
    const objects: Set<string>[] = [];
    for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
        if (token === '{') objects.push(new Set());
        else if (token === '}') objects.pop();
        else if (token.endsWith(':')) {
            const key: string = JSON.parse(token.slice(0, -1));
            const keys = objects.at(-1);
            if (!keys || keys.has(key)) return null;
            keys.add(key);
        }
    }
    return body;
}

export async function previewStaffRequest(
    request: Request,
    authenticate: (headers: Headers) => Promise<ApiHost | null>,
): Promise<Response> {
    if (request.method !== 'POST') return reply(405);
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('Content-Type') ?? '') ||
        request.headers.has('Content-Encoding')) return reply(415);
    const denied = () => reply(403, { status: 'denied' });
    try {
        const host = await authenticate(request.headers);
        if (!host || host.source !== 'api') return denied();
        const target = { ...host, verifiedMatches: undefined };
        if (deniedScope(target)) return denied();
        let body: unknown;
        try {
            const text = await readBatch(request);
            if (text === null) return reply(413);
            body = parseBatch(text);
        } catch {
            return reply(400);
        }
        const result = previewStaff(target, body);
        if (result.status === 'denied') return denied();
        if (result.status !== 'review') return reply(400, result);
        const verifiedMatches = await host.matches(result.batch);
        if (!Array.isArray(verifiedMatches)) return denied();
        const review = previewStaff({ ...target, verifiedMatches }, body);
        return review.status === 'review' ? reply(200, review) : denied();
    } catch {
        return denied();
    }
}
