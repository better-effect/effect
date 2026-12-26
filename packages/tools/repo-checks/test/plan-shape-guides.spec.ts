import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { flagValue, nxRunArgs, REPOSITORY_ROOT } from '../src/index.ts';

describe('the guides of plan-shape', () => {
  it('[PSH-21] [regression] the run target names two different guide files that exist', () => {
    const args = nxRunArgs('packages/tools/plan-shape');
    const guide = flagValue(args, '--guide');
    const blockGuide = flagValue(args, '--block-guide');
    expect(guide).not.toBe(blockGuide);
    expect(existsSync(path.join(REPOSITORY_ROOT, guide))).toBe(true);
    expect(existsSync(path.join(REPOSITORY_ROOT, blockGuide))).toBe(true);
  });
});
