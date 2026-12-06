import process from 'node:process';
import { main } from './unused-disables-report.ts';

process.exitCode = await main(process.argv.slice(2));
