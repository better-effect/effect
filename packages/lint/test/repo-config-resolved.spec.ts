import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const BASELINE_FILE = path.resolve(import.meta.dirname, 'fixtures/root-config-baseline.json');

describe('[repo-config-resolved][DL-361] the root configs are checked against the generator', () => {
  it('[RC-28] the fixed baseline file does not exist (invalid)', () => {
    expect(existsSync(BASELINE_FILE)).toBe(false);
  });
});
