import { argv } from 'node:process';
import { runPrSize } from './pr-size.ts';

process.exitCode = runPrSize(argv.slice(2), process.env, process.cwd());
