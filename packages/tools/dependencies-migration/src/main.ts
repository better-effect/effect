import { argv } from 'node:process';
import { main } from './dependencies-migration.ts';

process.exitCode = main(argv.slice(2));
