import { describe, expect, it } from '@rstest/core';
import {
  isInsideFolder,
  isSupportedPageName,
  pageFileName,
  pageURLPath,
} from '../../../../tools/scripts/doc-pages-render.ts';

describe('tools/doc-pages-render', () => {
  it('[DP-06] the file name is the export name in lower case with dashes', () => {
    const expected: readonly (readonly [string, string])[] = [
      ['fakeClock', 'fake-clock.md'],
      ['MAX_SIZE', 'max-size.md'],
      ['HTTPServer', 'http-server.md'],
      ['toJSON', 'to-json.md'],
      ['base64URL', 'base64-url.md'],
      ['DEFAULT_MEMO_CAPACITY', 'default-memo-capacity.md'],
      ['_internal', 'internal.md'],
      ['op', 'op.md'],
      ['$op', '$op.md'],
    ];
    for (const [name, file] of expected) {
      expect(pageFileName(name), name).toBe(file);
    }
  });

  it('[DP-14] the URL path uses the package name without its scope and the export name as it is', () => {
    expect(pageURLPath('@better-effect/core', 'run')).toBe('/api/core/run');
    expect(pageURLPath('@better-effect/core', 'Op')).toBe('/api/core/Op');
    expect(pageURLPath('alpha', 'run')).toBe('/api/alpha/run');
  });

  it('[DP-20] a name that is not a plain identifier or is a reserved file name has no page', () => {
    const rejected = [
      'status/ready',
      '..',
      'a b',
      'a.b',
      'a\\b',
      '',
      'a\u0000b',
      'á',
      '1a',
      'con',
      'CON',
      'Aux',
      'prn',
      'nul',
      'com1',
      'lpt9',
      '_',
      '__',
      '_con',
      'Con_',
    ];
    for (const name of rejected) {
      expect(isSupportedPageName(name), JSON.stringify(name)).toBe(false);
      expect(pageFileName(name), JSON.stringify(name)).toBeUndefined();
    }
  });

  it('[DP-20] identifiers that only look like a reserved name have a page', () => {
    for (const name of ['$', '$a', 'a1', '_1', 'com0', 'com10', 'lpt0', 'conf', 'nullable']) {
      expect(isSupportedPageName(name), name).toBe(true);
      expect(typeof pageFileName(name), name).toBe('string');
    }
  });

  it('[DP-20] only one file directly inside the folder counts as inside it', () => {
    expect(isInsideFolder('/r/docs', '/r/docs/op.md')).toBe(true);
    expect(isInsideFolder('/r/docs', '/r/docs/sub/op.md')).toBe(false);
    expect(isInsideFolder('/r/docs', '/r/op.md')).toBe(false);
    expect(isInsideFolder('/r/docs', '/r/docs/../op.md')).toBe(false);
  });
});
