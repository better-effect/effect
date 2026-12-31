import { argv } from 'node:process';
import { mainTrace } from './process-trace.ts';

process.exitCode = mainTrace(argv.slice(2), process.cwd());
