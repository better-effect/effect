import { argv, stderr, stdout } from 'node:process';
import { EXIT_PASS, run } from './dependencies-migration.ts';

function report(args: readonly string[]): number {
  const outcome = run(args);
  const stream = outcome.code === EXIT_PASS ? stdout : stderr;
  stream.write(`${outcome.lines.join('\n')}\n`);
  return outcome.code;
}

process.exitCode = report(argv.slice(2));
