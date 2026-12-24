/**
 * Kvell's MCP server over standard input and output (JSON-RPC, one message a line), plain Node with
 * no packages. Its instructions are the golden rules (API-17); its tools are the command line's
 * (API-18). When Kvell asks first, the server asks the person on their own screen (MCP's question to
 * the person, "elicitation"), naming which Salesforce it acts in; the assistant never sees or sends
 * the code, and only the person's Accept sends it back (API-15).
 */
import { createInterface } from 'node:readline';
import { setTimeout as later, clearTimeout } from 'node:timers';
import { GOLDEN_RULES } from './rules.ts';
import { TOOLS, callTool, inputSchema } from './tools.ts';
import type { Result } from './tools.ts';
import type { KvellSession } from './session.ts';

/** A JSON-RPC message in, as far as the server reads it: a request, a notification, or the person's answer to Kvell's question. */
interface Incoming {
    id?: string | number | null;
    method?: string;
    params?: { capabilities?: Client; protocolVersion?: string; name?: string; arguments?: Record<string, unknown> };
    result?: { action?: string };
}

/** What the assistant's app says it can do. */
interface Client {
    elicitation?: unknown;
}

export const VERSION = '0.1.0';
/** How long the person has to answer Kvell's question. */
export const ASK_MS = 120000;

/**
 * Serves `input` (lines in) and `output` (a stream with write) for one session. `where()` names the
 * Salesforce for the person's question. Returns { done } (a promise that settles when input ends).
 */
export function serve({ session, input, output, where = async () => 'Salesforce', askMs = ASK_MS }: { session: KvellSession; input: unknown; output: { write(text: string): unknown }; where?: () => Promise<string>; askMs?: number }) {
    let client: Client = {};
    let asked = 0;
    const waiting = new Map<string, (reply: Incoming) => void>();
    const send = (message: Record<string, unknown>) => output.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

    /** Asks the person through their app; resolves 'yes', 'no' or 'no answer'. */
    function askPerson(message: string) {
        const id = `kvell-ask-${++asked}`;
        return new Promise<string>((resolve) => {
            const timer = later(() => {
                waiting.delete(id);
                resolve('no answer');
            }, askMs);
            waiting.set(id, (reply: Incoming) => {
                clearTimeout(timer);
                resolve(reply?.result?.action === 'accept' ? 'yes' : 'no');
            });
            send({ id, method: 'elicitation/create', params: { message, requestedSchema: { type: 'object', properties: {} } } });
        });
    }

    /** A tool's answer; when Kvell asks first, the person is asked here and only their yes goes on. */
    async function runTool(name: unknown, args: Record<string, unknown>): Promise<Result> {
        const first = await callTool(session, name, args);
        if (!first.ask) return first;
        const would = (first.ask.would ?? []).map((l) => `- ${l}`).join('\n');
        if (!client.elicitation) {
            const cli = `npm run -s kvell -- ${name}${Object.entries(args ?? {}).map(([k, v]) => ` --${k.replace(/_/g, '-')} "${String(v).replace(/"/g, '')}"`).join('')}`;
            return {
                text: `${first.ask.message}\n${would}\n\nKvell asks the person first, and this app can't show them Kvell's question, so nothing was done. Tell the person what Kvell would do, and that to go ahead they run this in their terminal, in Kvell's folder, where Kvell shows them a code to confirm:\n${cli}`,
                error: true
            };
        }
        const said = `${first.ask.message}\n${would}\n\nIn Salesforce: ${await where()}.\nAccept to go ahead; Decline to leave it as it is.`;
        const answer = await askPerson(said);
        if (answer !== 'yes') return { text: `The person ${answer === 'no' ? 'said no' : 'didn\'t answer within 2 minutes'} on their own screen, so nothing was done.`, error: true };
        const done = await callTool(session, name, args, { confirm: first.ask.confirm });
        if (done.ask) return { text: `The person said yes, but by then something had changed, so nothing was done:\n${done.ask.message}\nRead again and ask once more if the person still wants it.`, error: true };
        return { ...done, text: `The person said yes on their own screen.\n${done.text}` };
    }

    async function handle(message: Incoming) {
        if (message.method === undefined && message.id !== undefined) {
            waiting.get(message.id as string)?.(message); // a cast: the ids Kvell sent are text, and only those are waited for
            waiting.delete(message.id as string);
            return;
        }
        const { id, method, params } = message;
        if (id === undefined) return; // a notification: nothing to answer
        try {
            if (method === 'initialize') {
                client = params?.capabilities ?? {};
                send({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kvell', version: VERSION }, instructions: GOLDEN_RULES } });
            } else if (method === 'ping') {
                send({ id, result: {} });
            } else if (method === 'tools/list') {
                send({ id, result: { tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: inputSchema(t) })) } });
            } else if (method === 'tools/call') {
                const result = await runTool(params?.name, params?.arguments ?? {});
                send({ id, result: { content: [{ type: 'text', text: result.text }], isError: Boolean(result.error) } });
            } else {
                send({ id, error: { code: -32601, message: `Kvell doesn't answer ${method}.` } });
            }
        } catch (e) {
            send({ id, error: { code: -32603, message: `The connector met a problem it can't explain: ${(e as { message?: string } | null)?.message ?? e}` } });
        }
    }

    const lines = createInterface({ input });
    const running = new Set<Promise<void>>();
    lines.on('line', (line) => {
        if (!line.trim()) return;
        let message: Incoming;
        try {
            message = JSON.parse(line) as Incoming; // a cast: whatever the assistant sent; each part is read with ?. and checked where it counts
        } catch {
            send({ id: null, error: { code: -32700, message: 'Kvell couldn\'t read that message.' } });
            return;
        }
        const job: Promise<void> = handle(message).finally(() => running.delete(job));
        running.add(job);
    });
    const done = new Promise((resolve) => lines.on('close', () => void Promise.all(running).then(resolve)));
    return { done };
}
