import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from '@rstest/core';

export const WORKSPACE = path.resolve(import.meta.dirname, '../../../..');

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

export const fenced = (info: string, lines: readonly string[]): readonly string[] => [
  `\`\`\`${info}`,
  ...lines,
  '```',
];
