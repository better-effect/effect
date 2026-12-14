import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');

const PAGE = 'docs/migration/editor-tooling.md';

const MAPPING_HEADING = '## Mapping';
const STYLE_HEADING = '## Style and simplification';

const UPSTREAM_ITEMS: readonly string[] = Object.freeze([
  'TS language-service plugin (editor)',
  '`patch` (puts diagnostics into tsc)',
  'CLI `diagnostics`',
  'CLI `quickfixes`',
  'CLI `codegen`',
  'CLI `overview` / `layerinfo`',
  'CLI `setup` / `config`',
  'patched TS 7 compiler (`tsc` mode)',
  'patched `tsrs`',
  'Oxlint type-aware rules',
  'vite-plus integration',
  'LSP-based linter',
  'exit-code options per severity',
  'comment directives to silence a rule',
]);

const STYLE_ITEMS: readonly string[] = Object.freeze([
  '`catchAllTagDispatchToCatchTag`',
  '`catchAllToMapError`',
  '`catchChainToFirstSuccessOf`',
  '`catchConditionalRefailToCatchIf`',
  '`catchDieToOrDie`',
  '`catchIfTagToCatchTag`',
  '`catchRefailToTapError`',
  '`catchTagToCatchReason`',
  '`catchToIgnore`',
  '`catchToOrElseSucceed`',
  '`effectMapFlatten`',
  '`effectMapVoid`',
  '`effectSucceedWithUndefined`',
  '`effectSucceedWithVoid`',
  '`failCauseToConstructor`',
  '`flatMapConditionalToFilterOrFail`',
  '`flatMapIdentityToFlatten`',
  '`flatMapIgnoredParamToAndThen`',
  '`flatMapMapToZipWith`',
  '`flatMapProvideServiceToProvideServiceEffect`',
  '`flatMapToMap`',
  '`flatMapToTap`',
  '`mapConstToAs`',
  '`mapMapErrorToMapBoth`',
  '`mapSomeCatchNoSuchElement`',
  '`mapSomeToAsSome`',
  '`matchBooleanToIsSuccess`',
  '`matchEffectToMapBoth`',
  '`matchEffectToMatch`',
  '`matchToResultOrOption`',
  '`onExitFailureToOnError`',
  '`optionMatchToFromOption`',
  '`preferSucceedSomeOrNone`',
  '`redundantMapError`',
  '`redundantOrDie`',
  '`resultMatchToFromResult`',
  '`runOfExitToRunExit`',
  '`suspendFailToFailSync`',
  '`syncToSucceed`',
  '`timeoutCatchTagToTimeoutOrElse`',
  '`manualMetricTapToTrack`',
  '`allOfMapToForEach`',
  '`multipleCatchTag`',
  '`provideLayerSucceedToProvideService`',
  '`provideMergeAllToArray`',
  '`acquireReleaseDisposable`',
  '`deterministicKeys`',
  '`effectDoNotation`',
  '`effectFnOpportunity`',
  '`effectSleepZeroToYieldNow`',
  '`forLoopPushToForEach`',
  '`importFromBarrel`',
  '`missedPipeableOpportunity`',
  '`missingConcurrencyOption`',
  '`missingEffectServiceDependency`',
  '`missingPipeableSignature`',
  '`nestedEffectGenYield`',
  '`newSchemaClass`',
  '`preferBarrelImport`',
  '`preferNamespaceImport`',
  '`preferSchemaTaggedError`',
  '`preferSchemaTypeProperty`',
  '`preferTypedSchemaDecoder`',
  '`raceFirstWithSleepToTimeout`',
  '`redundantSchemaTagIdentifier`',
  '`schemaNumber`',
  '`schemaStructWithTag`',
  '`schemaUnionOfLiterals`',
  '`serviceNotAsClass`',
  '`sqlTaggedRowTypeToSqlSchema`',
  '`strictBooleanExpressions`',
  '`typeUnionToSchemaUnion`',
  '`unnecessaryArrowBlock`',
  '`unnecessaryEffectGen`',
  '`unnecessaryFailYieldableError`',
  '`unnecessaryPipe`',
  '`unnecessaryPipeChain`',
  '`unnecessaryTypeofType`',
  '`yieldInCallArgument`',
]);

const DISPOSITIONS: readonly string[] = Object.freeze(['covered by', 'not needed', 'open']);

const BORROWED_RULE_IDS: readonly string[] = Object.freeze(['no-empty']);

const CELL_BREAK = /(?<!\\)\|/u;
const RULE_ID = /^[a-z]+(?:-[a-z]+)+$/u;

interface Row {
  readonly item: string;
  readonly disposition: string;
  readonly reason: string;
  readonly followUp: string;
}

function read(relative: string): string {
  return readFileSync(path.join(ROOT, relative), 'utf8');
}

function sectionOf(markdown: string, heading: string): readonly string[] {
  const lines = markdown.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) return [];
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return lines.slice(start + 1, end === -1 ? undefined : end);
}

function rowsOf(markdown: string, heading: string): readonly Row[] {
  return sectionOf(markdown, heading)
    .filter(
      (line) => line.startsWith('| ') && !line.startsWith('| Upstream') && !line.includes('---'),
    )
    .map((line) => line.split(CELL_BREAK).map((cell) => cell.trim()))
    .map(([, item = '', disposition = '', reason = '', followUp = '']) => ({
      item,
      disposition,
      reason,
      followUp,
    }));
}

function problemsOf(items: readonly string[], rows: readonly Row[]): readonly string[] {
  const missing = items.filter((item) => rows.filter((row) => row.item === item).length !== 1);
  const unknown = rows.filter((row) => !items.includes(row.item));
  const badKind = rows.filter((row) => !DISPOSITIONS.includes(row.disposition));
  const noIssue = rows.filter(
    (row) => row.disposition === 'open' && !/^#[1-9]\d*$/u.test(row.followUp),
  );
  return [
    ...missing.map((item) => `${item}: not exactly once`),
    ...unknown.map((row) => `${row.item}: not an upstream item`),
    ...badKind.map((row) => `${row.item}: disposition ${row.disposition}`),
    ...noIssue.map((row) => `${row.item}: open without an issue`),
  ];
}

function backtickIdsOf(reason: string): readonly string[] {
  return [...reason.matchAll(/`([^`]+)`/gu)].map((match) => match[1] ?? '');
}

function ruleIdsOf(reason: string): readonly string[] {
  return backtickIdsOf(reason).filter(
    (name) => RULE_ID.test(name) && !BORROWED_RULE_IDS.includes(name),
  );
}

const GOOD_ROWS: readonly Row[] = UPSTREAM_ITEMS.map((item) => ({
  item,
  disposition: 'not needed',
  reason: 'a reason',
  followUp: '',
}));

const GOOD_STYLE_ROWS: readonly Row[] = STYLE_ITEMS.map((item) => ({
  item,
  disposition: 'not needed',
  reason: 'a reason',
  followUp: '',
}));

describe('[editor-tooling] the mapping of the Effect editor tooling and the editor setup', () => {
  it('[ET-01] the repository recommends the ESLint and oxlint extensions and no others', () => {
    const parsed: unknown = JSON.parse(read('.vscode/extensions.json'));
    const recommendations: unknown =
      typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'recommendations') : [];
    expect(recommendations).toEqual(['dbaeumer.vscode-eslint', 'oxc.oxc-vscode']);
  });

  it('[ET-02] the page maps every upstream item exactly once and nothing else', () => {
    expect(problemsOf(UPSTREAM_ITEMS, rowsOf(read(PAGE), MAPPING_HEADING))).toEqual([]);
  });

  it('[ET-03] [regression] a table with a missing, doubled, unknown or unsettled row is reported', () => {
    const target = 'CLI `codegen`';
    const changed = (change: Partial<Row>): readonly Row[] =>
      GOOD_ROWS.map((row) => (row.item === target ? { ...row, ...change } : row));
    const without = GOOD_ROWS.filter((row) => row.item !== target);
    const twice = [...GOOD_ROWS, ...GOOD_ROWS.filter((row) => row.item === target)];
    const extra = [
      ...GOOD_ROWS,
      { item: 'something else', disposition: 'not needed', reason: '', followUp: '' },
    ];
    expect(problemsOf(UPSTREAM_ITEMS, without)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(UPSTREAM_ITEMS, twice)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(UPSTREAM_ITEMS, extra)).toEqual(['something else: not an upstream item']);
    expect(problemsOf(UPSTREAM_ITEMS, changed({ disposition: 'later' }))).toEqual([
      `${target}: disposition later`,
    ]);
    expect(problemsOf(UPSTREAM_ITEMS, changed({ disposition: 'open' }))).toEqual([
      `${target}: open without an issue`,
    ]);
    expect(problemsOf(UPSTREAM_ITEMS, [])).toEqual(
      UPSTREAM_ITEMS.map((item) => `${item}: not exactly once`),
    );
  });

  it('[ET-04] the setup text names the TypeScript versions of the catalogue', () => {
    const catalogue = read('pnpm-workspace.yaml');
    const typed = /^ {2}typescript: (\S+)$/mu.exec(catalogue)?.[1] ?? '';
    const compiler = /^ {2}typescript-7: npm:typescript@(\S+)$/mu.exec(catalogue)?.[1] ?? '';
    expect(typed).not.toBe('');
    expect(compiler).not.toBe('');
    expect(read(PAGE)).toContain(`TypeScript ${typed}`);
    expect(read(PAGE)).toContain(`TypeScript ${compiler}`);
  });

  it('[ET-05] the commands that the page says cover a row exist in the CLI', () => {
    const page = read(PAGE);
    const check = read('packages/cli/src/check.ts');
    expect(page).toContain('`better-effect check --format=text\\|json\\|agent`');
    expect(check).toContain('--format=text|json|agent');
    expect(page).toContain('`better-effect check --fix`');
    expect(check).toContain('[--fix');
  });

  it('[ET-09] the "Style and simplification" table maps each of the 79 items exactly once, with a known disposition and an issue for each open row', () => {
    expect(STYLE_ITEMS).toHaveLength(79);
    expect(problemsOf(STYLE_ITEMS, rowsOf(read(PAGE), STYLE_HEADING))).toEqual([]);
  });

  it('[ET-10] every "covered by" row of the style table names a backticked id, and each of its own rule ids has its rule file', () => {
    const covered = rowsOf(read(PAGE), STYLE_HEADING).filter(
      (row) => row.disposition === 'covered by',
    );
    expect(covered).toHaveLength(3);
    for (const row of covered) {
      expect(backtickIdsOf(row.reason), row.item).not.toStrictEqual([]);
      for (const id of ruleIdsOf(row.reason)) {
        expect(existsSync(path.join(ROOT, 'packages/lint/src/rules', `${id}.ts`)), id).toBe(true);
      }
    }
  });

  it('[ET-11] [regression] a style table with a missing, doubled, unknown, unsettled or issue-less row is reported, and rowsOf reads only its own section', () => {
    const target = STYLE_ITEMS[0] ?? '';
    const changed = (change: Partial<Row>): readonly Row[] =>
      GOOD_STYLE_ROWS.map((row) => (row.item === target ? { ...row, ...change } : row));
    const without = GOOD_STYLE_ROWS.filter((row) => row.item !== target);
    const twice = [...GOOD_STYLE_ROWS, ...GOOD_STYLE_ROWS.filter((row) => row.item === target)];
    const extra = [
      ...GOOD_STYLE_ROWS,
      { item: 'something else', disposition: 'not needed', reason: '', followUp: '' },
    ];
    expect(problemsOf(STYLE_ITEMS, without)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(STYLE_ITEMS, twice)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(STYLE_ITEMS, extra)).toEqual(['something else: not an upstream item']);
    expect(problemsOf(STYLE_ITEMS, changed({ disposition: 'later' }))).toEqual([
      `${target}: disposition later`,
    ]);
    expect(problemsOf(STYLE_ITEMS, changed({ disposition: 'open', followUp: '' }))).toEqual([
      `${target}: open without an issue`,
    ]);
    const sample = [
      MAPPING_HEADING,
      '',
      '| Upstream item | Disposition | Our mechanism or reason | Follow-up |',
      '| --- | --- | --- | --- |',
      '| `alpha` | not needed | a reason | |',
      '',
      STYLE_HEADING,
      '',
      '| Upstream item | Disposition | Our mechanism or reason | Follow-up |',
      '| --- | --- | --- | --- |',
      '| `beta` | not needed | a reason | |',
    ].join('\n');
    expect(rowsOf(sample, STYLE_HEADING).map((row) => row.item)).toEqual(['`beta`']);
    expect(rowsOf(sample, MAPPING_HEADING).map((row) => row.item)).toEqual(['`alpha`']);
  });
});
