import { argv } from 'node:process';
import { main } from './process-docs.ts';

process.exitCode = main(argv.slice(2), process.cwd());
