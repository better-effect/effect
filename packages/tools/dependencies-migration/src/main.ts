import { argv } from 'node:process';
import { notImplemented } from '@better-effect/kernel';

const report: (args: readonly string[]) => number = notImplemented;

process.exitCode = report(argv.slice(2));
