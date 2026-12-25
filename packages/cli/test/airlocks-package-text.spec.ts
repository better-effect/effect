import { describe, expect, it } from '@rstest/core';
import { readPackageText } from '../src/airlocks/package-text.ts';

describe('package text airlock', () => {
  it('[PTX-01] reads a file shipped with an installed package', () => {
    expect(readPackageText('@example/pkg', 'src/index.ts', import.meta.url)).toMatchObject({
      kind: 'ok',
    });
  });
  it('[PTX-02] reports a missing package and its requested path', () => {
    const result = readPackageText('@missing/pkg', 'src/index.ts', import.meta.url);
    expect(result.kind).toBe('failure');
    if (result.kind === 'failure')
      expect(result.error).toMatchObject({
        name: 'PackageTextMissing',
        packageName: '@missing/pkg',
        path: 'src/index.ts',
      });
  });
});
