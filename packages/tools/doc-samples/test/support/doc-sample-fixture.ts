import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from '@rstest/core';
import type { DocSampleSettings } from '../../src/settings.ts';

export const WORKSPACE = path.resolve(import.meta.dirname, '../../../../..');

export const SETTINGS: DocSampleSettings = {
  check: {
    pages: ['docs/**/*.md', 'packages/*/README.md', 'packages/*/docs/*.md'],
    sources: ['docs/**/*.ts', 'docs/**/*.tsx'],
  },
  run: {
    pages: [
      'packages/*/docs/*.md',
      'docs/recipes/**/*.md',
      'docs/agent-guide/*.md',
      'docs/migration/exports/effect/schema/Model.md',
    ],
    packagesFolder: 'packages',
    baseConfig: 'tsconfig.base.json',
    dependencies: ['zod', 'drizzle-orm', 'drizzle-zod'],
    dependencyHost: 'packages/schema',
  },
};

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

export function pageRootWith(pages: Readonly<Record<string, readonly string[]>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'doc-samples-'));
  roots.push(root);
  for (const [file, lines] of Object.entries(pages)) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, `${lines.join('\n')}\n`);
  }
  return root;
}

export function settingsFile(): string {
  const root = pageRootWith({ 'settings.json': [JSON.stringify(SETTINGS)] });
  return path.join(root, 'settings.json');
}

export const fenced = (info: string, lines: readonly string[]): readonly string[] => [
  `\`\`\`${info}`,
  ...lines,
  '```',
];
