import { argv } from 'node:process';
import { main } from './behaviour-coverage.ts';

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
