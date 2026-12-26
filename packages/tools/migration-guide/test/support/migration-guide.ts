import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '../../../../..');
export const guidePath = path.join(root, 'docs/migration/effect-to-better-effect.md');

export const GUIDE_ARGS: readonly string[] = Object.freeze([
  '--mapping',
  'packages/lint/src/mapping.ts',
  '--catalogue',
  'packages/lint/src/catalogue.ts',
  '--deviations',
  'docs/architecture/arc42/effect-deviations.md',
  '--guide',
  'docs/migration/effect-to-better-effect.md',
  '--llms',
  'docs/agent-guide/llms-migration.txt',
]);

export function readOrEmpty(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}
