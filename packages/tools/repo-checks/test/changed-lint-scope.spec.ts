import { describe, expect, it } from '@rstest/core';
import { inScope } from '@better-effect/tools-changed-files/changed-files';
import { CHANGED_LINT_SCOPE } from '../../../../tools/config/changed-lint/scope.ts';

const scoped = (file: string): boolean => inScope(file, CHANGED_LINT_SCOPE);

describe('[changed-lint-files] the files a change touches', () => {
  it('[CLF-1] sources, tests, test helpers and tool scripts are in scope', () => {
    const files = [
      'packages/a/src/x.ts',
      'packages/a/test/x.spec.ts',
      'packages/a/test/support/y.ts',
      'tools/scripts/z.ts',
      'tools/scripts/test/z.spec.ts',
    ];
    expect(files.filter(scoped)).toStrictEqual(files);
  });

  it('[CLF-2] config files, other tool folders, other file kinds and fixture data are out of scope', () => {
    const files = [
      'packages/a/rslib.config.ts',
      'packages/a/README.md',
      'packages/a/src/x.tsx',
      'packages/a/src/x.json',
      'tools/lint-local/x.ts',
      'tools/rstest.config.ts',
      'eslint.config.ts',
      'docs/x.ts',
      'packages/a/src/fixtures/x.ts',
      'packages/a/test/fixtures/deep/y.ts',
      'tools/scripts/test/fixtures/z.ts',
      'apps/website/astro.config.ts',
      'apps/website/.astro/types.d.ts',
    ];
    expect(files.filter(scoped)).toStrictEqual([]);
  });

  it('[CLF-10] sources, tests and test helpers of a tool package are in scope, its config and fixtures are not', () => {
    const inside = [
      'packages/tools/a/src/x.ts',
      'packages/tools/a/src/airlocks/b.ts',
      'packages/tools/a/test/x.spec.ts',
      'packages/tools/a/test/support/y.ts',
    ];
    const outside = [
      'packages/tools/a/rslib.config.ts',
      'packages/tools/a/README.md',
      'packages/tools/a/src/fixtures/x.ts',
    ];
    expect(inside.filter(scoped)).toStrictEqual(inside);
    expect(outside.filter(scoped)).toStrictEqual([]);
  });

  it('[CLF-12] sources and tests of the support packages pick and process-docs under ze-factory/support are in scope, their config is not, and the old place is no longer a source', () => {
    const inside = [
      'ze-factory/support/pick/src/x.ts',
      'ze-factory/support/pick/src/airlocks/b.ts',
      'ze-factory/support/process-docs/test/x.spec.ts',
      'ze-factory/support/pick/test/support/y.ts',
    ];
    const outside = [
      'ze-factory/support/pick/rstest.config.ts',
      'ze-factory/support/pick/project.json',
      'ze-factory/legacy/test/x.spec.ts',
      'packages/ai-sdlc/tools/pick/src/x.ts',
    ];
    expect(inside.filter(scoped)).toStrictEqual(inside);
    expect(outside.filter(scoped)).toStrictEqual([]);
  });

  it('[CLF-13] sources and tests of a ze-factory package are in scope, their config, manifests and a third level are not', () => {
    const inside = [
      'ze-factory/contracts/model/test/x.spec.ts',
      'ze-factory/contracts/model/src/airlocks/b.ts',
    ];
    const outside = [
      'ze-factory/contracts/model/rstest.config.ts',
      'ze-factory/contracts/model/project.json',
      'ze-factory/README.md',
      'ze-factory/a/b/c/src/x.ts',
      'ze-factory/x.ts',
    ];
    expect(inside.filter(scoped)).toStrictEqual(inside);
    expect(outside.filter(scoped)).toStrictEqual([]);
  });

  it('[CLF-11] sources and tests of an app are in scope', () => {
    const files = ['apps/website/src/x.ts', 'apps/website/test/x.spec.ts'];
    expect(files.filter(scoped)).toEqual(files);
  });
});
