import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import {
  publicDutyIn,
  publicDutyRows,
  publicPackagesOf,
  sourcePackagesOf,
} from '../src/public-packages.ts';

const LIST_FILE = 'config/public-entries.ts';
const LIST =
  "const OTHER = ['packages/no/src/index.ts'];\nexport const PUBLIC_ENTRIES: readonly string[] = Object.freeze([\n  'packages/core/src/index.ts',\n  'packages/kernel/src/index.ts',\n  'packages/kernel/src/internal.ts',\n]);\n";
const PLAN =
  '## How\n### packages/core/src/a.ts (edit)\n### packages/cli/src/b.ts (new)\n### packages/core/test/a.spec.ts\n';

describe('the duty of a public entry: unit tests generated from this BDD description: Given the list PUBLIC_ENTRIES and the plan of an issue, When the measurements are written, Then each package once is read from the list and no other list of the file counts (PPUB-01), a source file of a listed package brings the doc block, the API report, the sample and the changeset, and one of another package brings no doc block (PPUB-02), and a list with no entry, a config that names no list, a missing file and a failed read give no row (PPUB-03)', () => {
  it('[PPUB-01] the packages of the list are found once each, and another list of the same file does not count (valid)', () => {
    expect(publicPackagesOf(LIST)).toStrictEqual(['packages/core', 'packages/kernel']);
  });

  it('[PPUB-02] a listed package gets the duty, another one gets the refusal of a doc block, and a test file brings none (valid, invalid)', () => {
    const rows = publicDutyRows({ file: LIST_FILE, text: LIST }, PLAN).join('\n');
    expect(rows).toContain('`packages/core/etc/core.api.md`');
    expect(rows).toContain('`packages/cli` has no entry in the list. Plan no doc block there');
    expect(sourcePackagesOf('## How\n### packages/core/test/a.spec.ts')).toStrictEqual([]);
  });

  it('[PPUB-03] no entry, no configured list, a missing file and a failed read give no row (invalid, exceptional)', async () => {
    expect(publicDutyRows({ file: LIST_FILE, text: '' }, PLAN)).toStrictEqual([]);
    const rowsOf = async (files: ReturnType<typeof memoryFolder>, publicEntries?: string) =>
      valueOf(
        await run(
          publicDutyIn(
            { files, ...(publicEntries === undefined ? {} : { publicEntries }) },
            '/t',
            PLAN,
          ),
        ),
      );
    expect(await rowsOf(memoryFolder(), LIST_FILE)).toStrictEqual([]);
    const files = memoryFolder({ [`/t/${LIST_FILE}`]: LIST });
    expect(await rowsOf(files, LIST_FILE)).not.toStrictEqual([]);
    expect(await rowsOf(files)).toStrictEqual([]);
    files.failNext('readText');
    expect(await rowsOf(files, LIST_FILE)).toStrictEqual([]);
  });
});
