import path from 'node:path';
import process from 'node:process';
import { causeOf, defaultSources, EXIT_UNREADABLE, main } from './queue-verdict.ts';

const root = path.resolve(import.meta.dirname, '../..');
const sources = await defaultSources(root, process.env);

if (sources.kind === 'ok') {
  process.exitCode = await main(process.env, sources.value, console.log);
} else {
  console.error(`queue-verdict: ${causeOf(sources)}`);
  process.exitCode = EXIT_UNREADABLE;
}
