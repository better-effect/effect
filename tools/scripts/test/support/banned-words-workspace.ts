import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from '@rstest/core';
import type { Locations } from '../../../../packages/tools/banned-words/src/index.ts';
import { flagValue, flagValues, nxRunArgs } from './nx-run-args.ts';

export type WorkspaceFiles = Readonly<Record<string, string>>;

export function useBannedWorkspaces(): (files: WorkspaceFiles) => string {
  const created: string[] = [];
  afterEach(() => {
    for (const directory of created.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  return (files) => {
    const root = mkdtempSync(path.join(tmpdir(), 'banned-'));
    created.push(root);
    for (const [relative, content] of Object.entries(files)) {
      const target = path.join(root, relative);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return root;
  };
}

export function field(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') {
    return undefined;
  }
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

export const BANNED_ARGS: readonly string[] = nxRunArgs('packages/tools/banned-words');

export const ALLOW_LIST_FILE = flagValue(BANNED_ARGS, '--allow');

export const BANNED_LOCATIONS: Locations = {
  allowList: ALLOW_LIST_FILE,
  packages: flagValue(BANNED_ARGS, '--packages'),
  mapping: flagValue(BANNED_ARGS, '--mapping'),
  docs: flagValues(BANNED_ARGS, '--docs'),
  generated: flagValues(BANNED_ARGS, '--generated'),
};
