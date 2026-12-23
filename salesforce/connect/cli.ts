/**
 * Kvell's command line: the MCP server's tools under the same names, with the same inputs written
 * as --teacher "Ana Example" (API-18). When Kvell asks first, the answer says what it would do and
 * gives the code, and exits with 3, never 0; the person runs the same command again with
 * --confirm CODE only if they say yes (API-15).
 */
import { TOOLS, callTool } from './tools.ts';
import type { KvellSession } from './session.ts';

export const EXIT = { done: 0, refused: 1, asked: 3, usage: 2 };

/** ['read_day', '--date', 'today'] as { name, args, confirm } or { problem }. */
export function parseArgs(argv: string[]): { problem: string; name?: undefined; args?: undefined; confirm?: undefined } | { problem?: undefined; name: string; args: Record<string, string>; confirm: string | null } {
    const [name, ...rest] = argv;
    const args: Record<string, string> = {};
    let confirm: string | null = null;
    for (let i = 0; i < rest.length; i++) {
        const flag = /^--([a-z][a-z-]*)$/.exec(rest[i]);
        if (!flag || i + 1 >= rest.length) return { problem: `"${rest[i]}" isn't an input Kvell can read. Write inputs as --teacher "Ana Example".` };
        const key = flag[1].replace(/-/g, '_');
        if (key === 'confirm') confirm = rest[++i];
        else args[key] = rest[++i];
    }
    return { name, args, confirm };
}

export function usage() {
    const lines = ['Kvell from the command line, as the Salesforce CLI login "kvell".', '', 'npm run -s kvell -- <what> [--input "value" ...]', ''];
    for (const t of TOOLS) {
        const inputs = Object.keys(t.params).map((k) => (t.required.includes(k) ? `--${k.replace(/_/g, '-')} …` : `[--${k.replace(/_/g, '-')} …]`)).join(' ');
        lines.push(`${t.name} ${inputs}`, `    ${t.description}`, '');
    }
    return lines.join('\n');
}

/** Runs one command; returns { out, code } (what to print, and the exit code). */
export async function runCli(session: KvellSession, argv: string[]) {
    if (!argv.length || ['help', '--help', '-h'].includes(argv[0])) return { out: usage(), code: EXIT.done };
    const parsed = parseArgs(argv);
    if (parsed.problem) return { out: parsed.problem, code: EXIT.usage };
    const result = await callTool(session, parsed.name, parsed.args, parsed.confirm ? { confirm: parsed.confirm } : {});
    if (result.ask) {
        const would = (result.ask.would ?? []).map((l) => `- ${l}`);
        return {
            out: [result.ask.message, ...would, '', `Nothing was done yet. If you want it, run the same command again adding:  --confirm ${result.ask.confirm}`, `(good once, for ${result.ask.minutes ?? 5} minutes)`].join('\n'),
            code: EXIT.asked
        };
    }
    return { out: result.text, code: result.error ? EXIT.refused : EXIT.done };
}
