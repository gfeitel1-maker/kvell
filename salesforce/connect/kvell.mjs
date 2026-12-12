#!/usr/bin/env node
/** Kvell's command line: npm run -s kvell -- read_day --date today */
import { registerHooks } from 'node:module';
import { resolve, load } from './hooks.mjs';
import process from 'node:process';

registerHooks({ resolve, load });
const { salesforce } = await import('./salesforce.js');
const { KvellSession } = await import('./session.js');
const { runCli } = await import('./cli.js');

const { out, code } = await runCli(new KvellSession(salesforce({ alias: process.env.KVELL_ORG || 'kvell' })), process.argv.slice(2));
process.stdout.write(`${out}\n`);
process.exitCode = code;
