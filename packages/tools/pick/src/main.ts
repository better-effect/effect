import { argv } from 'node:process';
import { main } from './pick.ts';

process.exitCode = main(argv.slice(2));
