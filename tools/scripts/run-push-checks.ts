import path from 'node:path';
import process from 'node:process';
import { readStandardInput } from './airlocks/hook-io.ts';
import { defaultTools, main } from './push-checks.ts';

const root = path.resolve(import.meta.dirname, '../..');
const input = await readStandardInput();
const stdin = input.kind === 'ok' ? input.value : '';
process.exitCode = await main(process.argv.slice(2), root, defaultTools(), process.env, stdin);
