import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { env } from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { bedAt, ENTRY, runSetup, TIMEOUT } from './support/setup-fixture.ts';
import type { Bed } from './support/setup-fixture.ts';

describe('setup-otel-t3: unit tests generated from this BDD description: Given a home with no T3 Code settings file, When setup-otel runs with --check, Then a SKIP line names T3 Code and no FAIL line names it, also when the settings path is a folder', () => {
  let root = '';
  let bed: Bed = { home: '', base: '', bin: '' };

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'setup-otel-t3-'));
    bed = bedAt(root);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[SOT-01] the check prints that the T3 Code settings are not found',
    () => {
      expect(runSetup(bed, ['--check'])).toContain('SKIP T3 Code settings not found');
    },
    TIMEOUT,
  );

  it(
    '[SOT-02] no line of the check starts with FAIL T3',
    () => {
      const lines = runSetup(bed, ['--check']).split('\n');
      expect(lines.filter((line) => line.startsWith('FAIL T3'))).toStrictEqual([]);
    },
    TIMEOUT,
  );

  it(
    '[SOT-03] a settings path that is a folder is skipped too',
    () => {
      const folder = path.join(root, 't3-folder');
      mkdirSync(folder);
      const result = spawnSync(
        process.execPath,
        ['--conditions=@better-effect/source', ENTRY, '--check'],
        {
          encoding: 'utf8',
          env: {
            PATH: `${bed.bin}:${env['PATH'] ?? ''}`,
            HOME: bed.home,
            BE_OTEL_HOME: bed.base,
            T3_SETTINGS: folder,
          },
        },
      );
      const text = `${result.stdout}${result.stderr}`;
      expect(text).toContain('SKIP T3 Code settings not found');
      expect(text).not.toContain('FAIL T3');
    },
    TIMEOUT,
  );
});
