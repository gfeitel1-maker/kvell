#!/usr/bin/env node
/** Kvell's MCP server (stdio): add it to an assistant as `node <Kvell's folder>/salesforce/connect/kvell-mcp.mjs`. */
import { registerHooks } from 'node:module';
import { resolve, load } from './hooks.mjs';
import process from 'node:process';

registerHooks({ resolve, load });
const { salesforce } = await import('./salesforce.js');
const { KvellSession } = await import('./session.js');
const { serve } = await import('./mcp.js');

const api = salesforce({ alias: process.env.KVELL_ORG || 'kvell' });
await serve({ session: new KvellSession(api), input: process.stdin, output: process.stdout, where: api.where }).done;
