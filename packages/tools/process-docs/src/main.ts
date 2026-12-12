import { argv } from 'node:process';
import { EXIT_PASS, run } from './process-docs.ts';

const outcome = run(argv.slice(2), process.cwd());
const print = outcome.code === EXIT_PASS ? console.log : console.error;
print(outcome.lines.join('\n'));
process.exitCode = outcome.code;
