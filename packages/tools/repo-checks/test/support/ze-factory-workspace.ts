import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const created: string[] = [];

export function workspaceWith(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'zf-meta-'));
  created.push(root);
  for (const [relative, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    writeFileSync(path.join(root, relative), text);
  }
  return root;
}

export function removeWorkspaces(): void {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export function packageText(name: string, dependencies?: readonly string[]): string {
  const listed: Record<string, string> = {};
  for (const dependency of dependencies ?? [])
    listed[`@better-effect/zf-${dependency}`] = 'workspace:*';
  return JSON.stringify({
    name: `@better-effect/zf-${name}`,
    ...(dependencies === undefined ? {} : { dependencies: listed }),
  });
}
