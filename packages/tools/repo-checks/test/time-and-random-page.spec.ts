import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { samplesOfPage } from '../../doc-samples/test/support/doc-sample-guide.ts';
import type { DocSample } from '../../doc-samples/test/support/doc-sample-guide.ts';
import { CHECK_TIMEOUT_MS, checkedSamples } from './support/checked-samples.ts';
import { parsedText } from './support/source-scan.ts';

const PAGE = path.resolve(import.meta.dirname, '../../../../docs/recipes/time-and-random.md');
const SECTION_START = /^## /mu;

const HEADINGS: readonly string[] = [
  'Points in time',
  'Durations',
  'Temporal is optional',
  'Random numbers',
  'Not for secrets',
];

const EXAMPLES: readonly (readonly [string, string, string])[] = [
  [
    'Durations',
    'fakeClock({ now: start })',
    'assert.equal(assertOk(await reminder), start + REMINDER_DELAY);',
  ],
  ['Random numbers', "fakeRandom({ seed: 'draw' })", 'assert.deepEqual(second, first);'],
  ['Not for secrets', '{ ids: cryptoIds }', 'assert.equal(token.length, 32);'],
];

const REFUSED_IN_SAMPLES: readonly string[] = ['Date.now', 'Math.random', 'seeded', 'Temporal'];

const UNREPAIRED: DocSample = {
  page: 'unrepaired.md',
  line: 1,
  code: `import { op } from '@better-effect/core';

type Delay = { readonly ms: number };

export const wait = op('wait')(async ({ sleep }) => sleep(5));
export const draw = op('draw')(async ({ random }) => [random()]);
export const delay: Delay = { ms: 5 };
`,
  mode: 'run',
  expectedExit: 0,
};

const EXEMPTED: DocSample = {
  page: 'exempted.md',
  line: 1,
  code: `// eslint-disable-next-line no-console -- probe
// oxlint-disable-next-line no-console -- probe
/* eslint no-console: off */
// @ts-expect-error -- probe
// @ts-ignore -- probe
// @ts-nocheck -- probe
export const delay = 5;
`,
  mode: 'run',
  expectedExit: 0,
};

function page(): string {
  if (!readdirSync(path.dirname(PAGE)).includes(path.basename(PAGE))) return '';
  return readFileSync(PAGE, 'utf8').replaceAll('\r\n', '\n');
}

const sections = (): readonly string[] => page().split(SECTION_START).slice(1);

const headingOf = (section: string): string => section.split('\n')[0] ?? '';

const sectionOf = (heading: string): string =>
  sections().find((section) => headingOf(section) === heading) ?? '';

const missingFrom = (text: string, parts: readonly string[]): readonly string[] =>
  parts.filter((part) => !text.includes(part));

describe('the time and random page', () => {
  it('[TAR-01] has these five sections in this order', () => {
    expect(sections().map(headingOf)).toStrictEqual(HEADINGS);
  });

  it('[TAR-02] says that a point in time is epoch milliseconds and a duration is a number of milliseconds', () => {
    const points = ['epoch milliseconds', '`now()`'];
    const durations = ['a number of milliseconds', '`5 * 60_000`'];
    expect(missingFrom(sectionOf('Points in time'), points)).toStrictEqual([]);
    expect(missingFrom(sectionOf('Durations'), durations)).toStrictEqual([]);
  });

  it('[TAR-03] says that Temporal is never needed and shows both conversions with no sample', () => {
    const section = sectionOf('Temporal is optional');
    const parts = [
      'never needs `Temporal`',
      '`Temporal.Instant.fromEpochMilliseconds(now())`',
      "`Temporal.Duration.from({ minutes: 5 }).total('milliseconds')`",
    ];
    expect(missingFrom(section, parts)).toStrictEqual([]);
    const scan = samplesOfPage(PAGE, section);
    expect(scan.problems).toStrictEqual([]);
    expect(scan.samples).toStrictEqual([]);
  });

  it('[TAR-04] says that random numbers are predictable and names the crypto alternatives', () => {
    const parts = [
      '`random()` and `fakeRandom` are predictable',
      '`cryptoIds`',
      '`crypto.getRandomValues`',
      '`crypto.randomUUID`',
    ];
    expect(missingFrom(sectionOf('Not for secrets'), parts)).toStrictEqual([]);
  });

  it('[TAR-05] each example uses its helper and asserts its result', () => {
    for (const [heading, helper, assertion] of EXAMPLES) {
      const scan = samplesOfPage(PAGE, sectionOf(heading));
      expect(scan.problems).toStrictEqual([]);
      expect(scan.samples).toHaveLength(1);
      const [sample] = scan.samples;
      expect(sample?.mode).toBe('run');
      expect(sample?.expectedExit).toBe(0);
      const code = sample?.code ?? '';
      expect(code).toContain(helper);
      const source = parsedText('sample.ts', code);
      const statements = source.statements.map((statement) => statement.getText(source));
      expect(statements).toContain("import { strict as assert } from 'node:assert';");
      expect(statements).toContain(assertion);
    }
  });

  it('[TAR-06] has three runnable samples with no ambient time or random reads', () => {
    const { samples, problems } = samplesOfPage(PAGE, page());
    expect(problems).toStrictEqual([]);
    expect(samples).toHaveLength(EXAMPLES.length);
    for (const sample of samples) {
      expect(sample.mode).toBe('run');
      expect(sample.expectedExit).toBe(0);
      expect(REFUSED_IN_SAMPLES.filter((name) => sample.code.includes(name))).toStrictEqual([]);
    }
  });

  it(
    '[TAR-5530-1] the three samples compile with the built packages and pass both lint hosts of the repository',
    () => {
      const { samples } = samplesOfPage(PAGE, page());
      expect(samples).toHaveLength(EXAMPLES.length);
      expect(checkedSamples(samples)).toStrictEqual({ typeErrors: '', findings: [] });
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TAR-5530-2] [regression] a type literal alias, a dropped signal, an async body with no await and a sleep under 50 ms are reported',
    () => {
      expect(checkedSamples([UNREPAIRED])).toStrictEqual({
        typeErrors: '',
        findings: [
          'sample-0000.ts:3 @typescript-eslint/consistent-type-definitions',
          'sample-0000.ts:5 @better-effect/forward-signal',
          'sample-0000.ts:6 @typescript-eslint/require-await',
          'oxlint @better-effect(no-suspicious-duration)',
        ],
      });
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TAR-5530-3] [regression] each inline exemption in a sample is a finding with its line',
    () => {
      const { findings } = checkedSamples([EXEMPTED]);
      expect(findings.filter((finding) => finding.endsWith(' exemption'))).toStrictEqual(
        [1, 2, 3, 4, 5, 6].map((line) => `sample-0000.ts:${String(line)} exemption`),
      );
    },
    CHECK_TIMEOUT_MS,
  );
});
