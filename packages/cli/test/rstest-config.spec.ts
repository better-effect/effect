import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { PACKAGES_DIR } from './support/project.ts';

const CONFIG_PATH = join(PACKAGES_DIR, 'cli', 'rstest.config.ts');

describe('[rstest-config] the cli rstest config', () => {
  it('[CFG-1] the cli rstest config sets no global test timeout and holds no workaround note', async () => {
    const text = await readFile(CONFIG_PATH, 'utf8');

    expect(text).not.toContain('testTimeout');
    expect(text).not.toContain('workaround: #2080');
  });

  it('[CFG-2] [regression] the cli rstest config keeps its include pattern, node environment, passWithNoTests and resolver conditions', async () => {
    const text = await readFile(CONFIG_PATH, 'utf8');

    expect(text).toContain("include: ['test/**/*.spec.ts']");
    expect(text).toContain("testEnvironment: 'node'");
    expect(text).toContain('passWithNoTests: true');
    expect(text).toContain("conditionNames: ['@better-effect/source', 'import', 'default']");
  });
});
