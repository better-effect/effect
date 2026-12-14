import { argv, env } from 'node:process';
import { main } from './otel-report.ts';

process.exitCode = main(argv.slice(2), env, Date.now());
