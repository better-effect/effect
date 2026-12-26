import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { nxRunArgs, REPOSITORY_ROOT } from '../src/index.ts';

const DOCS_NAV = 'packages/tools/docs-nav';

const scriptsOf = (): unknown => {
  const manifest: unknown = JSON.parse(
    readFileSync(path.join(REPOSITORY_ROOT, 'package.json'), 'utf8'),
  );
  return isRecord(manifest) ? manifest['scripts'] : undefined;
};

describe('[docs-drift-target] the drift report of the docs pages', () => {
  it('[DND-08] the drift target reads the pin of this repository and the v4 docs folder, and stays out of pnpm check', () => {
    expect(nxRunArgs(DOCS_NAV, 'drift')).toEqual([
      '--site',
      'docs/site',
      '--pages',
      'apps/web/src/content/docs/v4',
    ]);
    const scripts = scriptsOf();
    const check = isRecord(scripts) ? scripts['check'] : undefined;
    expect(check).toMatch(/run-many -t [\w,-]*\btest\b/u);
    expect(check).not.toContain('drift');
  });
});
