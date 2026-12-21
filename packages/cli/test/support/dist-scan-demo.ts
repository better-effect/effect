import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const roots: string[] = [];

export interface Demo {
  readonly sideEffects?: boolean;
  readonly files?: Readonly<Record<string, string>>;
}

export interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export function demoRoot(demo: Demo = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), 'dist-scan-gate-'));
  roots.push(root);
  const manifest = { name: 'demo', type: 'module', sideEffects: demo.sideEffects ?? false };
  const files = { 'package.json': JSON.stringify(manifest), ...demo.files };
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, 'packages/demo', name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return root;
}

export function removeRoots(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}
