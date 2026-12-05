import process from 'node:process';
import { main } from './rslint-report.ts';

process.exitCode = await main(process.argv.slice(2));
