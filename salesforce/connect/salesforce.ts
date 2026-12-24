/**
 * How the connector reaches Kvell's REST door (KvellApi): every call goes through the Salesforce
 * CLI's own stored login for one alias (`sf api request rest --target-org kvell`), so the connector
 * never sees, keeps or sends a token, and nothing goes in a file or a web address (API-1). Bodies
 * go by standard input, never on the command line.
 */
import { spawn } from 'node:child_process';
import { setTimeout as later, clearTimeout } from 'node:timers';
import { URL, URLSearchParams } from 'node:url';

/** What `sf` said: its exit code and what it wrote. */
export interface RunResult {
    code: number | null;
    stdout: string;
    stderr: string;
}

/** Runs `sf` for the connector (a test gives another). */
export type Run = (args: string[], input?: string, timeoutMs?: number, command?: string) => Promise<RunResult>;

/** What Kvell's REST door answers (API-1): its own { ok, kind, message } map, with the parts of it a tool reads. */
export interface Answer {
    ok?: boolean;
    kind?: string;
    message?: string;
    said?: string;
    code?: string;
    now?: string;
    me?: string;
    location?: string;
    more?: boolean;
    records?: Record<string, unknown>;
    entries?: { id?: string; at?: string; byId?: string; by?: string; label?: string; undone?: boolean }[];
    [field: string]: unknown;
}

/** The connector's link to one org (see `salesforce`). */
export interface Api {
    alias: string;
    get(resource: string, params?: Record<string, unknown>): Promise<Answer>;
    post(resource: string, body: unknown): Promise<Answer>;
    where(): Promise<string>;
}

/** How long Salesforce has to answer one call (API-12). */
export const TIMEOUT_MS = 60000;
const PATH = '/services/apexrest/kvell/v1/';

/** Salesforce didn't answer in time: whether a change was done can't be told. */
export class NoAnswer extends Error {}

/** Runs `sf` (or `command`) with arguments (never a shell), writing `input` to it; resolves { code, stdout, stderr }. */
export function runSf(args: string[], input = '', timeoutMs = TIMEOUT_MS, command = 'sf'): Promise<RunResult> {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        // Joined before reading, so a letter split between two pieces stays whole.
        const text = (pieces: Buffer[]) => Buffer.concat(pieces).toString('utf8');
        const timer = later(() => {
            child.kill();
            reject(new NoAnswer('timeout'));
        }, timeoutMs);
        // All three streams are pipes (stdio above), so none is null.
        child.stdout!.on('data', (d) => stdout.push(d));
        child.stderr!.on('data', (d) => stderr.push(d));
        child.on('error', (e) => {
            clearTimeout(timer);
            reject(e);
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({ code, stdout: text(stdout), stderr: text(stderr) });
        });
        child.stdin!.end(input);
    });
}

/**
 * The connector's link to one org: get(resource, params) and post(resource, body) answer Kvell's
 * own { ok, kind, message } maps; where() says which Salesforce it is (never a token).
 */
export function salesforce({ alias = 'kvell', run = runSf }: { alias?: string; run?: Run } = {}): Api {
    const notReached = (detail: string) =>
        `Kvell couldn't reach Salesforce through the Salesforce CLI's login "${alias}"${detail ? ` (${detail})` : ''}. Nothing was done. Sign in again with: sf org login web --alias ${alias}`;

    async function call(args: string[], input?: string): Promise<Answer> {
        let out;
        try {
            out = await run(args, input);
        } catch (e) {
            if (e instanceof NoAnswer) throw e;
            return { ok: false, kind: 'refused', message: notReached((e as { code?: string }).code === 'ENOENT' ? 'the Salesforce CLI, sf, isn\'t installed here' : '') };
        }
        let body;
        try {
            body = JSON.parse(out.stdout);
        } catch {
            body = null; // not JSON: said below
        }
        if (body && typeof body === 'object' && !Array.isArray(body) && 'ok' in body) return body;
        // Salesforce's own error list: Kvell's door not installed there, or a sign-in that ran out.
        const sfError = Array.isArray(body) ? body.find((e) => e?.errorCode) : null;
        if (sfError?.errorCode === 'NOT_FOUND') {
            return { ok: false, kind: 'refused', message: `Kvell's connector isn't installed in the Salesforce behind the CLI login "${alias}" (Salesforce answered: ${sfError.message}). Nothing was done.` };
        }
        if (sfError && sfError.errorCode !== 'INVALID_SESSION_ID') {
            return { ok: false, kind: 'refused', message: `Salesforce answered: ${sfError.message} Nothing was done.` };
        }
        const first = `${out.stderr}\n${out.stdout}`.split('\n').map((l) => l.trim()).find((l) => l && !/update available/i.test(l));
        return { ok: false, kind: 'refused', message: notReached(first ? first.slice(0, 200) : '') };
    }

    return {
        alias,
        get(resource, params = {}) {
            const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null) as string[][]).toString(); // a cast: the values are text or numbers, which it writes as text
            return call(['api', 'request', 'rest', `${PATH}${resource}${query ? `?${query}` : ''}`, '--target-org', alias, '--method', 'GET']);
        },
        post(resource, body) {
            return call(['api', 'request', 'rest', `${PATH}${resource}`, '--target-org', alias, '--method', 'POST', '--header', 'Content-Type:application/json', '--body', '-'], JSON.stringify(body));
        },
        /** Which Salesforce this is, for the person's own question: its address and sign-in, never a token. */
        async where() {
            try {
                const out = await run(['org', 'display', '--target-org', alias, '--json']);
                const r = JSON.parse(out.stdout).result ?? {};
                return r.instanceUrl ? `${new URL(r.instanceUrl).host}${r.username ? `, signed in as ${r.username}` : ''}` : `the Salesforce CLI login "${alias}"`;
            } catch {
                return `the Salesforce CLI login "${alias}"`;
            }
        }
    };
}
