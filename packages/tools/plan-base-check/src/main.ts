import { argv, stderr, stdout } from 'node:process';
import { EXIT_PASS, run } from './plan-base-check.ts';

const outcome = run(argv.slice(2));
(outcome.code === EXIT_PASS ? stdout : stderr).write(`${outcome.lines.join('\n')}\n`);
process.exitCode = outcome.code;
