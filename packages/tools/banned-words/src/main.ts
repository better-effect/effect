import { argv } from 'node:process';
import { main } from './banned-words.ts';

process.exitCode = main(argv.slice(2), process.cwd());
