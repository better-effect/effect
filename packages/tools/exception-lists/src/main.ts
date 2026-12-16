import { argv } from 'node:process';
import { run } from './run.ts';

process.exitCode = run(argv.slice(2), process.cwd());
