import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '../..');

if (existsSync(path.join(root, 'node_modules'))) {
  const { defaultTools, main } = await import('./staged-checks.ts');
  process.exitCode = await main(process.argv.slice(2), root, defaultTools(root), process.env);
} else {
  console.error('staged-checks: node_modules is missing (run: pnpm install)');
  process.exitCode = 2;
}
