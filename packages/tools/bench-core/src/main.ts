import { argv } from 'node:process';
import { op, run } from '@better-effect/core';
import { main, measureCore } from './index.ts';

process.exitCode = await main(argv.slice(2), { measure: measureCore({ core: { op, run } }) });
