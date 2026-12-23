/**
 * What Kvell uses of Node, for the TypeScript checker only (`npm run types`): the parts of `node:http`,
 * `node:fs`, `node:sqlite` and the rest that windows/ and salesforce/connect/ call, written from Node's
 * documentation. Node's own type package is not used: its global declarations would change how the screens
 * (written for a browser) are checked. Nothing here is built or run.
 */

declare module 'node:http' {
    export interface IncomingMessage {
        method?: string;
        url?: string;
        headers: { host?: string; [name: string]: string | string[] | undefined };
        on(event: 'data', listener: (chunk: Buffer) => void): this;
        on(event: 'end', listener: () => void): this;
    }
    export interface ServerResponse {
        writeHead(status: number, headers?: Record<string, string>): this;
        end(body?: string | Uint8Array): void;
    }
    export interface Server {
        address(): { port: number } | string | null;
        once(event: 'error', listener: (error: Error) => void): this;
        listen(port: number, host: string, listening: () => void): this;
        close(done?: () => void): this;
        closeAllConnections(): void;
    }
    export function createServer(handler: (request: IncomingMessage, response: ServerResponse) => void): Server;
    const http: { createServer: typeof createServer };
    export default http;
}

declare module 'node:fs' {
    export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
    export function existsSync(path: string): boolean;
    export function readFileSync(path: string): Buffer;
    export function readFileSync(path: string, encoding: 'utf8'): string;
    export function writeFileSync(path: string, data: string, options?: { mode?: number }): void;
    export function rmSync(path: string, options?: { force?: boolean }): void;
    const fs: {
        mkdirSync: typeof mkdirSync;
        existsSync: typeof existsSync;
        readFileSync: typeof readFileSync;
        writeFileSync: typeof writeFileSync;
        rmSync: typeof rmSync;
    };
    export default fs;
}

declare module 'node:os' {
    const os: { homedir(): string; userInfo(): { username: string } };
    export default os;
}

declare module 'node:path' {
    const path: {
        join(...parts: string[]): string;
        resolve(...parts: string[]): string;
        dirname(path: string): string;
    };
    export default path;
}

declare module 'node:crypto' {
    const crypto: {
        randomBytes(size: number): { toString(encoding: 'hex'): string };
        timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
    };
    export default crypto;
}

declare module 'node:url' {
    export function fileURLToPath(url: string | URL): string;
    export const URL: typeof globalThis.URL;
    export const URLSearchParams: typeof globalThis.URLSearchParams;
}

declare module 'node:child_process' {
    export interface ChildProcess {
        // null unless the stream was asked for with stdio 'pipe' (as Kvell does), so a caller says it knows.
        stdin: { end(input?: string): void } | null;
        stdout: { on(event: 'data', listener: (chunk: Buffer) => void): void } | null;
        stderr: { on(event: 'data', listener: (chunk: Buffer) => void): void } | null;
        on(event: 'error', listener: (error: Error & { code?: string }) => void): this;
        on(event: 'close', listener: (code: number | null) => void): this;
        kill(): boolean;
        unref(): void;
    }
    export function spawn(command: string, args: string[], options?: { stdio?: string | string[]; detached?: boolean }): ChildProcess;
}

declare module 'node:timers' {
    export interface Timeout {
        unref(): this;
    }
    export function setTimeout(callback: () => void, ms?: number): Timeout;
    export function clearTimeout(timer: Timeout | undefined): void;
}

declare module 'node:async_hooks' {
    export class AsyncLocalStorage<T> {
        getStore(): T | undefined;
        run<R>(store: T, callback: () => R): R;
    }
}

declare module 'node:readline' {
    export interface Interface {
        on(event: 'line', listener: (line: string) => void): this;
        on(event: 'close', listener: () => void): this;
    }
    export function createInterface(options: { input: unknown }): Interface;
}

declare module 'node:sqlite' {
    export interface StatementSync {
        all(...values: unknown[]): Record<string, unknown>[];
        get(...values: unknown[]): { busy?: number; [column: string]: unknown } | undefined;
        run(...values: unknown[]): unknown;
    }
    export class DatabaseSync {
        constructor(file: string);
        exec(sql: string): void;
        prepare(sql: string): StatementSync;
        close(): void;
        readonly isTransaction: boolean;
    }
}

declare module 'node:process' {
    const process: NodeProcess;
    export default process;
}

/** The parts of Node's `process` Kvell reads. */
interface NodeProcess {
    env: { KVELL_DATA?: string; KVELL_NO_BROWSER?: string; KVELL_ORG?: string; LOCALAPPDATA?: string; XDG_DATA_HOME?: string; [name: string]: string | undefined };
    platform: string;
    argv: string[];
    pid: number;
    exitCode?: number;
    stdin: { isTTY?: boolean; once(event: 'data', listener: () => void): void };
    stdout: { write(text: string): boolean };
    exit(code?: number): never;
    on(signal: string, listener: () => void): void;
}
declare const process: NodeProcess;

/** Node's bytes, as windows/server.ts reads and writes them. */
interface Buffer extends Uint8Array {
    toString(encoding?: 'utf8' | 'hex'): string;
}
declare const Buffer: {
    from(value: string | ArrayLike<number> | ArrayBuffer | Uint8Array): Buffer;
    concat(parts: Uint8Array[]): Buffer;
};

/** Node's CommonJS `require`, where the one-file program has it (windows/server.ts asks first). */
declare function require(id: string): unknown;
