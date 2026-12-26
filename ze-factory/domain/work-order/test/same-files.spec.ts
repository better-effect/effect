import { op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import type { OpenPlan } from '../src/order-tuning.ts';
import { generatedPatternsOf, sameFilesInput, sameFilesText } from '../src/same-files.ts';

const planOf = (number: number, ...files: readonly string[]): OpenPlan => ({
  number,
  title: `title ${String(number)}`,
  body: `## How\n${files.map((file) => `### ${file}`).join('\n')}\n`,
});
const OWN = { issue: 12, body: planOf(12, 'src/a.ts', 'docs/b.md', 'etc/x.api.md').body };
const ATTRIBUTES = '*.api.md linguist-generated=true generator=x\n/src/* text\n';

async function inputFor(
  plans: readonly OpenPlan[] | undefined,
  isOn = true,
  texts: Readonly<Record<string, string>> = { '/tree/.gitattributes': ATTRIBUTES },
) {
  const context = {
    files: memoryFolder(texts),
    ...(isOn ? { samePlanFiles: true } : {}),
    openPlans: () => op('plans')(async () => Promise.resolve(plans)),
  };
  return run(sameFilesInput(context, '/tree', OWN));
}

describe('open issues that change the same file: unit tests generated from this BDD description: Given the plan of an issue and the plans of the open issues, When the order is prepared, Then each other issue that names a file of the plan has one line and the duty stands above it (SPF-01), the own issue, another file and a generated file give no line (SPF-02), the key off or no board port gives no file (SPF-03), and a board or an attributes file that cannot be read stops nothing (SPF-04)', () => {
  it('[SPF-01] each issue with a shared file has one line, in the order of the numbers (valid)', () => {
    const text = sameFilesText(
      OWN,
      [planOf(30, 'docs/b.md', 'src/a.ts'), planOf(7, 'src/a.ts')],
      [],
    );
    expect(text.split('\n').slice(2)).toStrictEqual([
      '- #7 title 7: `src/a.ts`',
      '- #30 title 30: `docs/b.md`, `src/a.ts`',
      '',
    ]);
    expect(text).toContain('add a dependency, fold one issue into the other');
  });

  it('[SPF-02] the own issue, another file and a generated file give no line (invalid)', async () => {
    const plans = [planOf(12, 'src/a.ts'), planOf(8, 'src/c.ts'), planOf(9, 'etc/x.api.md')];
    const [file] = valueOf(await inputFor(plans));
    expect(file?.text).toBe('No other open issue has a plan that names a file of this plan.\n');
    expect(
      generatedPatternsOf('a -linguist-generated\n\n/b/** linguist-generated\n'),
    ).toStrictEqual(['/b/**']);
    for (const pattern of ['/src/**', '**/a.ts', 'src/*.ts', 'a.ts']) {
      expect(sameFilesText(OWN, [planOf(9, 'src/a.ts')], [pattern]), pattern).toContain('No other');
    }
    for (const pattern of ['/sr/**', 'src/a_ts', '*/b.ts']) {
      expect(sameFilesText(OWN, [planOf(9, 'src/a.ts')], [pattern]), pattern).toContain('- #9');
    }
  });

  it('[SPF-03] the key off or no board port gives no file (invalid)', async () => {
    expect(valueOf(await inputFor([planOf(7, 'src/a.ts')], false))).toStrictEqual([]);
    const bare = { files: memoryFolder(), samePlanFiles: true };
    expect(valueOf(await run(sameFilesInput(bare, '/tree', OWN)))).toStrictEqual([]);
  });

  it('[SPF-04] an unread board says so, and no attributes file leaves no file out (exceptional)', async () => {
    const [file] = valueOf(await inputFor(undefined));
    expect(file?.text).toContain('not compared: the board cannot be read');
    const [bare] = valueOf(await inputFor([planOf(9, 'etc/x.api.md')], true, {}));
    expect(bare?.text).toContain('- #9 title 9: `etc/x.api.md`');
  });
});
