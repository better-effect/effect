import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const EXIT_SETUP = 2;

if (existsSync(path.join(process.cwd(), 'node_modules'))) {
  createRequire(import.meta.url)('./staged-run.ts');
} else {
  console.error('staged-checks: node_modules is missing (run: pnpm install)');
  process.exitCode = EXIT_SETUP;
}
