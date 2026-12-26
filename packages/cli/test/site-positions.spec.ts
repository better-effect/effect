import { describe, expect, it } from '@rstest/core';
import { followSites } from '../src/site-positions.ts';
import type { SiteDraft } from '../src/types.ts';

const FILE = 'src/a.ts';

const siteAt = (line: number, column: number): SiteDraft => ({
  rule: 'migrate-run',
  messageID: 'autoRun',
  file: FILE,
  line,
  column,
  key: 'Effect.runSync',
  message: 'see `run`',
});

function follow(before: string, after: string, line: number, column: number): readonly number[] {
  const sites = followSites(
    [siteAt(line, column)],
    new Map([[FILE, before]]),
    new Map([[FILE, after]]),
  );
  return sites.flatMap((site) => [site.line, site.column]);
}

describe('followSites', () => {
  it('[SLN-01] a site below added lines moves down with its text', () => {
    expect(follow('a;\nsite();\n', '// x\na;\nsite();\n', 2, 1)).toStrictEqual([3, 1]);
  });

  it('[SLN-02] a rewritten site points at the text that replaced it', () => {
    const before = 'const go = Effect.runSync(main);\n';
    const after = '// x\nconst go = unwrap(await run(main));\n';
    expect(follow(before, after, 1, 12)).toStrictEqual([2, 12]);
  });

  it('[SLN-03] a reformatted call keeps the position of the site token', () => {
    const before = 'call(first, site(second));\n';
    const after = 'call(\n  first,\n  site(second),\n);\n';
    expect(follow(before, after, 1, 13)).toStrictEqual([3, 3]);
  });

  it('[SLN-04] a deleted site points at the text that follows its place', () => {
    expect(follow('first;\nsite();\nlast;\n', 'first;\nlast;\n', 2, 1)).toStrictEqual([2, 1]);
    expect(follow('first;\nsite();\n', 'first;\n', 2, 1)).toStrictEqual([1, 1]);
  });

  it('[SLN-05] a site keeps its position when the text is the same or is gone', () => {
    expect(follow('site();\n', 'site();\n', 1, 1)).toStrictEqual([1, 1]);
    expect(follow('a;\nsite();\n', '', 2, 1)).toStrictEqual([2, 1]);
  });
});
