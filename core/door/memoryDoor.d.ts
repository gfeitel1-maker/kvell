/**
 * What core/door/memoryDoor.js gives the parts that import it (windows/server.ts), for the TypeScript
 * checker only. The door itself stays plain JavaScript until the keeper in Rust replaces it; this says what
 * it takes and answers (docs/engineering/door-contract.md), so the parts that call it are checked against that.
 */
import type { Door, Row, Saved } from 'kvell/door';

export function memoryDoor(
    records?: Record<string, Row[]>,
    options?: {
        start?: number;
        me?: string;
        users?: Record<string, string>;
        overseers?: string[];
        left?: string[];
        clock?: (() => number) | null;
        saved?: Saved | null;
        emails?: Record<string, string>;
    }
): Door;
