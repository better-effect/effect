import { argv, cwd, env } from 'node:process';
import { main } from './worker-report.ts';

process.exitCode = main(argv.slice(2), { env, cwd: cwd(), now: Date.now() });
