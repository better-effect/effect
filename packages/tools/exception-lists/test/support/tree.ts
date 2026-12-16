import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { GateConfig } from '../../src/model.ts';

export const SCRIPT = path.resolve(import.meta.dirname, '../../src/main.ts');

export const CONFIG: GateConfig = Object.freeze({
  knownLists: 'gate/known-lists.json',
  knownScripts: 'gate/known-scripts.json',
  scripts: 'tools/scripts',
  settingFactory: 'gate/settings.ts',
  skipped: Object.freeze(['node_modules', 'dist', 'fixtures', 'lint-fixtures']),
});

export const CONFIG_ARGS: readonly string[] = [
  '--known-lists',
  CONFIG.knownLists,
  '--known-scripts',
  CONFIG.knownScripts,
  '--scripts',
  CONFIG.scripts,
  '--setting-factory',
  CONFIG.settingFactory,
  ...CONFIG.skipped.flatMap((name) => ['--skip', name]),
];

const roots: string[] = [];

export function cleanRoots(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}

export function makeTree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'exception-lists-'));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return root;
}
