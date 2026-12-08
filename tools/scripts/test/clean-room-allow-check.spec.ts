import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it, rs } from '@rstest/core';
import {
  OWNER_Q1_LINE_DIGESTS,
  checkAllowEntries,
  checkAllowText,
  main,
} from '../clean-room-allow-check.ts';
import {
  DEFAULT_ALLOW_FILE,
  MIN_SHARED_LINE_LENGTH,
  main as scanSharedLines,
  normaliseLine,
} from '../clean-room-check.ts';
import { isPatternLike } from '../clean-room-pattern.ts';

const JS_REASON = 'generic JS idiom; Q137 rule; #1145';
const TS_REASON = 'generic TS-API idiom; Q137 rule; #529';
const DL_REASON = 'generic TS idiom; DL-287; #529';
const EXACT_LINE = 'const pendingInvoiceTotal = sumInvoices(pendingInvoices);';
const OTHER_LINE = 'const sectionHeadingHeight = measureTitle(sectionHeading);';
const Q1_REASON = 'a note; owner decision 2026-12-02 Q1; #661';
const HISTORICAL_DIGEST = 'b7fa96cee7a3d383938ce9933a5087545fed5026826fbbd25d6acfb15cc821df';
const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');
const FIXTURE_DIRECTORY = path.join(import.meta.dirname, 'fixtures/clean-room-allow');
const TOOLS_PROJECT_PATH = path.join(REPOSITORY_ROOT, 'tools/project.json');
const ALLOW_CHECK_SCRIPT = path.join(REPOSITORY_ROOT, 'tools/scripts/clean-room-allow-check.ts');

const digest = (text: string): string => createHash('sha256').update(text).digest('hex');

const oneLine = (text: string, reason: string): { lines: { text: string; reason: string }[] } => ({
  lines: [{ text, reason }],
});

const runScript = (fixture: string) =>
  spawnSync(
    process.execPath,
    [ALLOW_CHECK_SCRIPT, '--allow', path.join(FIXTURE_DIRECTORY, fixture)],
    {
      cwd: REPOSITORY_ROOT,
      encoding: 'utf8',
    },
  );

const spyOnLog = () => rs.spyOn(console, 'log').mockImplementation(() => undefined);
const spyOnError = () => rs.spyOn(console, 'error').mockImplementation(() => undefined);

afterEach(() => {
  rs.restoreAllMocks();
});

it('[CRA-01] exact entries pass with an accepted reason', () => {
  expect(
    checkAllowEntries({
      lines: [
        { text: EXACT_LINE, reason: TS_REASON },
        { text: OTHER_LINE, reason: JS_REASON },
        {
          text: 'const outstandingInvoiceCount = countUnpaidInvoices(invoiceRows);',
          reason: DL_REASON,
        },
      ],
    }),
  ).toEqual([]);
});

it('[CRA-02] an unrecognized issue reference identifies its entry', () => {
  for (const reason of [
    'generic TS-API idiom; Q137 rule',
    'generic TypeScript idiom; owner decision 2026-12-02 Q1',
    'generic TS-API idiom; Q137 rule; #abc',
    'generic TS-API idiom; Q137 rule; #0',
    'generic TS-API idiom; Q137 rule; #012',
    'see #529 for details',
    'generic idiom; Q137 rule; #529',
    `${TS_REASON} `,
    `${TS_REASON}\n`,
    'generic TS-API idiom; #529',
    'generic TS idiom; DL-288; #529',
    'generic TS idiom; DL-287',
    'generic JS idiom; DL-287; #529',
    'generic TS idiom; DL-287; #abc',
    'generic TS idiom; DL-287; #0',
    `${DL_REASON} `,
  ]) {
    const findings = checkAllowEntries({
      lines: [
        { text: OTHER_LINE, reason: JS_REASON },
        { text: EXACT_LINE, reason },
      ],
    });
    expect(findings, JSON.stringify(reason)).toMatchObject([{ entry: 2, rule: 'issue-reference' }]);
  }
});

it('[CRA-03] missing and blank reasons identify their entries', () => {
  const findings = checkAllowEntries({
    lines: [
      { text: EXACT_LINE },
      { text: OTHER_LINE, reason: '' },
      { text: 'const printableTotal = formatInvoiceTotal(overdueInvoices);', reason: '   ' },
      { text: 'const billingReference = deriveBillingReference(invoiceRow);', reason: 529 },
    ],
  });
  expect(findings).toMatchObject([
    { entry: 1, rule: 'reason' },
    { entry: 2, rule: 'reason' },
    { entry: 3, rule: 'reason' },
    { entry: 4, rule: 'reason' },
  ]);
});

it('[CRA-04] patterns and comments cannot be allowed lines', () => {
  for (const text of [
    'checker\\..*\\(',
    '.*getSymbol.*',
    '*',
    '*Symbol',
    '*.ts',
    '^const x = 1$',
    'foo\\d+bar',
    '[a-z]+Symbol',
    '[a-z]*x',
    '[0-9]{3}',
    '[abc]+',
    'src/*.ts',
    'a/**/b.ts',
    '**/foo',
    '(?:abc)def',
    '// invoice reference note',
    '   ',
  ]) {
    expect(isPatternLike(text), text).toBe(true);
    expect(checkAllowEntries(oneLine(text, JS_REASON)), text).toContainEqual(
      expect.objectContaining({ entry: 1, rule: 'pattern' }),
    );
  }
});

it('[CRA-05] code operators and literals are accepted by the pattern rule', () => {
  for (const text of [
    'const area = width * height + margin * 2',
    'const scaledArea = baseWidth*areaHeight + 20;',
    'const adjustedValue = values[index]+additionalOffset;',
    'const adjustedValue = values[index] + additionalOffset;',
    'total = items[0]*count + rows[i]*2;',
    'total = items[0] * count + rows[i] * 2;',
    'const x = grid[row][col]*scale;',
    'const x = grid[row][col] * scale;',
    'const y = fn()[0]+1;',
    'const y = fn()[0] + 1;',
    'items[0]?.x',
    'items[0] ?.x',
    'const sum = a[i]+b;',
    'const sum = a[i] + b;',
    'for (const line of text.split(/\\r?\\n/)) {',
    "signal?.removeEventListener('abort', onAbort)",
    'for (const [key, child] of Object.entries(value)) {',
    "'extends': '../../../tsconfig.base.json'",
    'function* gen() { yield* other(); }',
    '*[Symbol.iterator]() {',
    'const label = `${prefix}-${count * 2}`;',
    'const re = /a*b/.test(text) && count*2;',
  ]) {
    expect(isPatternLike(text), text).toBe(false);
    expect(checkAllowEntries(oneLine(text, JS_REASON)), text).not.toContainEqual(
      expect.objectContaining({ rule: 'pattern' }),
    );
  }
});

it('[CRA-06] malformed files and invalid JSON shapes are reported', async () => {
  for (const json of [
    '{',
    'null',
    '[]',
    '{}',
    '{"lines":{}}',
    '{"lines":[null]}',
    '{"lines":[{}]}',
  ]) {
    const findings = checkAllowText(json);
    expect(findings, json).toMatchObject([{ rule: 'file' }]);
    expect(findings[0]?.message, json).toMatch(/\S/);
  }

  const errors = spyOnError();
  expect(await main(['--allow', TOOLS_PROJECT_PATH], REPOSITORY_ROOT)).toBe(1);
  expect(errors.mock.calls.map((parts) => parts.join(' '))).toContainEqual(
    expect.stringMatching(/project\.json.*\[file\]: \S/),
  );
});

it('[CRA-07] repeat lines are reported after normalization', () => {
  const text = "const reportHeading = formatInvoiceHeading('overdue')";
  for (const repeat of [
    text,
    `  ${text.replace(' = ', '  =\t')}  `,
    text.replaceAll("'", '"'),
    `${text};`,
  ]) {
    const findings = checkAllowEntries({
      lines: [
        { text, reason: JS_REASON },
        { text: repeat, reason: TS_REASON },
      ],
    });
    expect(findings, repeat).toMatchObject([{ entry: 2, rule: 'duplicate' }]);
  }
});

it('[CRA-08] entries cover at least forty normalized characters on one line', () => {
  const text = 'invoice'.padEnd(40, 'x');
  expect(checkAllowEntries(oneLine(`  ${text.slice(1)}; `, TS_REASON))).toMatchObject([
    { entry: 1, rule: 'too-short' },
  ]);
  expect(checkAllowEntries(oneLine(`${text};`, TS_REASON))).toEqual([]);
  for (const ending of ['\n', '\r', '\r\n']) {
    expect(checkAllowEntries(oneLine(`${EXACT_LINE}${ending}`, TS_REASON))).toMatchObject([
      { entry: 1, rule: 'multi-line' },
    ]);
  }
});

it('[CRA-09] only authorized lines can cite Q1 and they still follow the text rules', () => {
  const ownerLines = new Set([digest(normaliseLine(EXACT_LINE))]);
  expect(checkAllowEntries(oneLine(`  ${EXACT_LINE} `, Q1_REASON), ownerLines)).toEqual([]);
  expect(checkAllowEntries(oneLine(OTHER_LINE, Q1_REASON), ownerLines)).toMatchObject([
    { entry: 1, rule: 'issue-reference' },
  ]);
  for (const reason of [
    Q1_REASON.replace('; #661', ''),
    Q1_REASON.replace('#661', '#662'),
    Q1_REASON.replace('2026-12-02', '2026-12-03'),
    Q1_REASON.replace('a note', ''),
  ]) {
    expect(checkAllowEntries(oneLine(EXACT_LINE, reason), ownerLines)).toMatchObject([
      { entry: 1, rule: 'issue-reference' },
    ]);
  }

  const pattern = '.*locateEveryLateInvoiceForTheCurrentBillingPeriod.*';
  const patternDigest = new Set([digest(normaliseLine(pattern))]);
  expect(checkAllowEntries(oneLine(pattern, Q1_REASON), patternDigest)).toMatchObject([
    { entry: 1, rule: 'pattern' },
  ]);
  for (const text of [EXACT_LINE, OTHER_LINE]) {
    expect(checkAllowEntries(oneLine(text, JS_REASON), ownerLines)).toEqual([]);
    expect(checkAllowEntries(oneLine(text, DL_REASON), ownerLines)).toEqual([]);
  }
});

it('[CRA-10] an entry receives one finding per broken rule', () => {
  const findings = checkAllowEntries({
    lines: [
      { text: EXACT_LINE, reason: JS_REASON },
      { text: '.*', reason: 'unverified reason' },
    ],
  });
  expect(
    findings
      .map(({ entry, rule }) => ({ entry, rule }))
      .toSorted((left, right) => left.rule.localeCompare(right.rule)),
  ).toEqual([
    { entry: 2, rule: 'issue-reference' },
    { entry: 2, rule: 'pattern' },
    { entry: 2, rule: 'too-short' },
  ]);
});

it('[CRA-11] the CLI returns exit codes and prints the expected diagnostics', async () => {
  const logs = spyOnLog();
  const errors = spyOnError();
  expect(await main(['--allow', 'valid.json'], FIXTURE_DIRECTORY)).toBe(0);
  expect(logs).toHaveBeenCalledWith('clean-room-allow: 0 problems');
  expect(errors).not.toHaveBeenCalled();
  logs.mockClear();

  expect(await main(['--allow', 'invalid.json'], FIXTURE_DIRECTORY)).toBe(1);
  expect(logs).toHaveBeenCalledWith('clean-room-allow: 5 problems');
  expect(errors).toHaveBeenCalledTimes(5);
  const diagnostics = errors.mock.calls.map((parts) => parts.join(' '));
  for (const finding of [
    'entry 1 [issue-reference]',
    'entry 2 [reason]',
    'entry 3 [pattern]',
    'entry 4 [too-short]',
    'entry 6 [duplicate]',
  ]) {
    expect(diagnostics).toContainEqual(expect.stringContaining(`invalid.json ${finding}: `));
  }

  expect(await main(['--unknown-option'], FIXTURE_DIRECTORY)).toBe(2);
  expect(await main(['--allow', 'missing.json'], FIXTURE_DIRECTORY)).toBe(0);
});

it('[CRA-12] the shipped file passes and the Q1 set matches the historical lines', async () => {
  expect(OWNER_Q1_LINE_DIGESTS.size).toBe(31);
  expect(digest([...OWNER_Q1_LINE_DIGESTS].toSorted().join('\n'))).toBe(HISTORICAL_DIGEST);
  const logs = spyOnLog();
  expect(await main([], REPOSITORY_ROOT)).toBe(0);
  expect(logs).toHaveBeenCalledWith('clean-room-allow: 0 problems');
});

it('[CRA-13] the clean-room target validates the allow file before checking shared lines', () => {
  const project: unknown = JSON.parse(readFileSync(TOOLS_PROJECT_PATH, 'utf8'));
  expect(project).toMatchObject({
    targets: {
      'clean-room': {
        options: {
          commands: [
            'node tools/scripts/clean-room-allow-check.ts',
            'node tools/scripts/clean-room-check.ts',
          ],
          parallel: false,
        },
      },
    },
  });
});

it('[CRA-14] [regression] the shared line check keeps its existing exports', () => {
  expect(scanSharedLines).toBeTypeOf('function');
  expect(normaliseLine).toBeTypeOf('function');
  expect(MIN_SHARED_LINE_LENGTH).toBe(40);
  expect(DEFAULT_ALLOW_FILE).toBe('tools/scripts/clean-room-allow.json');
});

it('[CRA-15] [regression] the script run by Node fails on the invalid fixture', () => {
  const run = runScript('invalid.json');
  expect(run.status).toBe(1);
  expect(run.stdout).toContain('clean-room-allow: 5 problems');
  expect(run.stderr).toContain('entry 1 [issue-reference]');
});

it('[CRA-16] [regression] the script run by Node passes on the valid fixture', () => {
  const run = runScript('valid.json');
  expect(run.status).toBe(0);
  expect(run.stdout).toContain('clean-room-allow: 0 problems');
  expect(run.stderr).toBe('');
});

it('[CRA-17] [regression] dot quantifiers and lookaround openers are patterns', () => {
  for (const text of [
    'const value = foo.+bar',
    'abc.?def',
    'abc(?=def)',
    'abc(?!def)',
    '(?<name>abc)def',
  ]) {
    expect(isPatternLike(text), text).toBe(true);
    const rules = checkAllowEntries(oneLine(text, JS_REASON)).map(({ rule }) => rule);
    expect(rules, text).toContain('pattern');
  }
});

it('[CRA-18] [regression] an --allow option without a value is a usage error', async () => {
  const errors = spyOnError();
  expect(await main(['--allow'], FIXTURE_DIRECTORY)).toBe(2);
  expect(await main(['--allow', 'valid.json', '--allow'], FIXTURE_DIRECTORY)).toBe(2);
  const messages = errors.mock.calls.map((parts) => parts.join(' '));
  expect(messages).toContainEqual(expect.stringContaining('usage:'));
});

it('[CRA-19] [regression] checkAllowText honours the injected Q1 digest set', () => {
  const json = JSON.stringify(oneLine(EXACT_LINE, Q1_REASON));
  expect(checkAllowText(json, new Set([digest(normaliseLine(EXACT_LINE))]))).toEqual([]);
  for (const ownerLines of [new Set([digest(normaliseLine(OTHER_LINE))]), new Set<string>()]) {
    expect(checkAllowText(json, ownerLines)).toMatchObject([{ entry: 1, rule: 'issue-reference' }]);
  }
});
