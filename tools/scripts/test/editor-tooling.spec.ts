import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isArray, propertyOf } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');

const PAGE = 'docs/migration/editor-tooling.md';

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

const NATIVE_HEADING = 'Platform-native preferences';

const NATIVE_ITEMS: readonly string[] = Object.freeze(
  [
    'abortControllerInEffect',
    'asyncFunction',
    'cryptoRandomUUID',
    'cryptoRandomUUIDInEffect',
    'extendsNativeError',
    'globalConsole',
    'globalConsoleInEffect',
    'globalDate',
    'globalDateInEffect',
    'globalFetch',
    'globalFetchInEffect',
    'globalJson',
    'globalJsonInEffect',
    'globalRandom',
    'globalRandomInEffect',
    'globalTimers',
    'globalTimersInEffect',
    'instanceOfSchema',
    'newPromise',
    'nodeBuiltinImport',
    'preferEffectArray',
    'preferEffectRecord',
    'preferEffectString',
    'preferSchemaOverJson',
    'processEnv',
    'processEnvInEffect',
    'promiseAllInEffect',
    'promiseRaceInEffect',
    'schemaSync',
  ].map((id) => `\`${id}\``),
);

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

const STYLE_HEADING = 'Style and simplification';

const RENAMED_CLASS_ITEM = '`misc: renaming a class renames its identifier (LS)`';

const REFACTOR_ITEMS: readonly string[] = Object.freeze([
  '`asyncAwaitToGen`',
  '`asyncAwaitToGenTryPromise`',
  '`asyncAwaitToFn`',
  '`asyncAwaitToFnTryPromise`',
  '`debugPerformance`',
  '`effectGenToFn`',
  '`functionToArrow`',
  '`layerMagic`',
  '`makeSchemaOpaque`',
  '`makeSchemaOpaqueWithNs`',
  '`pipeableToDatafirst`',
  '`removeUnnecessaryEffectGen`',
  '`structuralTypeToSchema`',
  '`toggleLazyConst`',
  '`togglePipeStyle`',
  '`toggleReturnTypeAnnotation`',
  '`toggleTypeAnnotation`',
  '`typeToEffectSchema`',
  '`typeToEffectSchemaClass`',
  '`wrapWithEffectGen`',
  '`wrapWithPipe`',
  '`writeTagClassAccessors`',
  '`function calls to pipe (LS list)`',
  '`service class to tag with static layer (LS list)`',
  '`codegen: annotate exported constants (LS)`',
  '`codegen: service accessors (LS)`',
  '`codegen: type to schema (LS)`',
  RENAMED_CLASS_ITEM,
]);

const REFACTOR_HEADING = 'Refactors and code generators';

const BORROWED_RULE_IDS: readonly string[] = Object.freeze([
  'no-empty',
  'strict-boolean-expressions',
]);

const RULE_ID = /^[a-z]+(?:-[a-z]+)+$/u;

const DISPOSITIONS: readonly string[] = Object.freeze(['covered by', 'not needed', 'open']);

const CELL_BREAK = /(?<!\\)\|/u;

interface Row {
  readonly item: string;
  readonly disposition: string;
  readonly reason: string;
  readonly followUp: string;
}

function read(relative: string): string {
  return readFileSync(path.join(ROOT, relative), 'utf8');
}

function sectionOf(markdown: string, heading: string): string {
  const start = markdown.indexOf(`## ${heading}\n`);
  if (start === -1) return '';
  const rest = markdown.slice(start + heading.length + 4);
  const next = rest.indexOf('\n## ');
  return next === -1 ? rest : rest.slice(0, next);
}

function rowsOf(markdown: string, heading: string): readonly Row[] {
  return sectionOf(markdown, heading)
    .split('\n')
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

function reasonProblemsOf(rows: readonly Row[]): readonly string[] {
  return rows.filter((row) => row.reason === '').map((row) => `${row.item}: no reason`);
}

function nativeProblemsOf(rows: readonly Row[]): readonly string[] {
  return [...problemsOf(NATIVE_ITEMS, rows), ...reasonProblemsOf(rows)];
}

function ruleProblems(rows: readonly Row[], hasRule: (id: string) => boolean): readonly string[] {
  return rows
    .filter((row) => row.disposition === 'covered by')
    .flatMap((row) => {
      const ids = [...row.reason.matchAll(/`([^`]+)`/gu)]
        .map(([, id = '']) => id)
        .filter((id) => RULE_ID.test(id));
      if (ids.length === 0) return [`${row.item}: names no rule`];
      return ids.filter((id) => !hasRule(id)).map((id) => `${row.item}: ${id} has no rule file`);
    });
}

const GOOD_ROWS: readonly Row[] = UPSTREAM_ITEMS.map((item) => ({
  item,
  disposition: 'not needed',
  reason: '',
  followUp: '',
}));

const GOOD_STYLE_ROWS: readonly Row[] = STYLE_ITEMS.map((item) => ({
  item,
  disposition: 'not needed',
  reason: 'a reason',
  followUp: '',
}));

const GOOD_REFACTOR_ROWS: readonly Row[] = REFACTOR_ITEMS.map((item) => ({
  item,
  disposition: 'not needed',
  reason: 'a reason',
  followUp: '',
}));

const ruleFileExists = (id: string): boolean =>
  existsSync(path.join(ROOT, 'packages/lint/src/rules', `${id}.ts`));

describe('[editor-tooling] the mapping of the Effect editor tooling and the editor setup', () => {
  it('[ET-01] [regression] the repository recommends the ESLint and oxlint extensions and no others', () => {
    const parsed: unknown = JSON.parse(read('.vscode/extensions.json'));
    const recommendations = propertyOf(parsed, 'recommendations', isArray);
    expect(recommendations).toEqual(['dbaeumer.vscode-eslint', 'oxc.oxc-vscode']);
  });

  it('[ET-02] the page maps every upstream item exactly once and nothing else', () => {
    expect(problemsOf(UPSTREAM_ITEMS, rowsOf(read(PAGE), 'Mapping'))).toEqual([]);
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

  it('[ET-06] the platform-native table maps each of the 29 upstream items exactly once with a known disposition and a reason', () => {
    const rows = rowsOf(read(PAGE), NATIVE_HEADING);
    expect(NATIVE_ITEMS).toHaveLength(29);
    expect(nativeProblemsOf(rows)).toEqual([]);
  });

  it('[ET-07] every covered row of the platform-native table names rules that have a rule file', () => {
    const rows = rowsOf(read(PAGE), NATIVE_HEADING);
    expect(rows.filter((row) => row.disposition === 'covered by').length).toBeGreaterThan(0);
    expect(ruleProblems(rows, ruleFileExists)).toEqual([]);
  });

  it('[ET-08] [regression] each heading reads only the table under it', () => {
    const sample = [
      '# Page',
      '',
      '## Mapping',
      '',
      '| Upstream item | Disposition | Our mechanism or reason | Follow-up |',
      '| --- | --- | --- | --- |',
      '| CLI `codegen` | open | not built | #493 |',
      '',
      `## ${NATIVE_HEADING}`,
      '',
      '| Upstream item | Disposition | Our rule or reason | Follow-up |',
      '| --- | --- | --- | --- |',
      '| `globalDateInEffect` | covered by | `no-ambient-clock` | |',
      '',
    ].join('\n');
    expect(rowsOf(sample, 'Mapping').map((row) => row.item)).toEqual(['CLI `codegen`']);
    expect(rowsOf(sample, NATIVE_HEADING).map((row) => row.item)).toEqual(['`globalDateInEffect`']);
    expect(rowsOf(sample, 'Absent heading')).toEqual([]);
  });

  it('[ET-09] [regression] a covered row with no rule, or with a rule that has no file, is reported', () => {
    const covered = (reason: string): Row => ({
      item: '`globalDateInEffect`',
      disposition: 'covered by',
      reason,
      followUp: '',
    });
    const has = (id: string): boolean => id === 'no-ambient-clock';
    expect(ruleProblems([covered('`no-ambient-clock` (`ambientClock`)')], has)).toEqual([]);
    expect(ruleProblems([covered('`ambientClock`, `cloneDeep`')], has)).toEqual([
      '`globalDateInEffect`: names no rule',
    ]);
    expect(ruleProblems([covered('`no-such-rule`')], has)).toEqual([
      '`globalDateInEffect`: no-such-rule has no rule file',
    ]);
  });

  it('[ET-10] the "Style and simplification" table maps each of the 79 items exactly once, with a known disposition and an issue for each open row', () => {
    expect(STYLE_ITEMS).toHaveLength(79);
    expect(problemsOf(STYLE_ITEMS, rowsOf(read(PAGE), STYLE_HEADING))).toEqual([]);
  });

  it('[ET-11] every "covered by" row of the style table names a backticked id, and each of its rule ids has its rule file (the borrowed rules excepted)', () => {
    const covered = rowsOf(read(PAGE), STYLE_HEADING).filter(
      (row) => row.disposition === 'covered by',
    );
    expect(covered).toHaveLength(5);
    expect(
      ruleProblems(covered, (id) => BORROWED_RULE_IDS.includes(id) || ruleFileExists(id)),
    ).toEqual([]);
  });

  it('[ET-12] [regression] a style table with a missing, doubled, unknown, unsettled or issue-less row is reported, and rowsOf reads only its own section', () => {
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
      '## Mapping',
      '',
      '| Upstream item | Disposition | Our rule or reason | Follow-up |',
      '| --- | --- | --- | --- |',
      '| `alpha` | not needed | a reason | |',
      '',
      `## ${STYLE_HEADING}`,
      '',
      '| Upstream item | Disposition | Our rule or reason | Follow-up |',
      '| --- | --- | --- | --- |',
      '| `beta` | not needed | a reason | |',
    ].join('\n');
    expect(rowsOf(sample, STYLE_HEADING).map((row) => row.item)).toEqual(['`beta`']);
    expect(rowsOf(sample, 'Mapping').map((row) => row.item)).toEqual(['`alpha`']);
  });

  it('[ET-13] the overview and layerinfo row is not needed, with the reason of #2342', () => {
    const row = rowsOf(read(PAGE), 'Mapping').find(
      (candidate) => candidate.item === 'CLI `overview` / `layerinfo`',
    );
    expect(row).toMatchObject({ disposition: 'not needed', followUp: '#2342' });
    expect(row?.reason).toMatch(/^(?:(?!\. ).)+[^.]$/u);
    expect(row?.reason).toBe(
      'the source text and compiler errors already give the `wire` graph, so a command would print a second copy',
    );
  });

  it('[ET-14] the "Refactors and code generators" table maps each of the 28 items exactly once, with a known disposition and an issue for each open row', () => {
    expect(REFACTOR_ITEMS).toHaveLength(28);
    const rows = rowsOf(read(PAGE), REFACTOR_HEADING);
    expect(problemsOf(REFACTOR_ITEMS, rows)).toEqual([]);
    expect(reasonProblemsOf(rows)).toEqual([]);
  });

  it('[ET-15] the refactor table has one "covered by" row, and each rule id that it names has its rule file', () => {
    const covered = rowsOf(read(PAGE), REFACTOR_HEADING).filter(
      (row) => row.disposition === 'covered by',
    );
    expect(covered.map((row) => row.item)).toEqual([RENAMED_CLASS_ITEM]);
    expect(covered[0]?.reason).toContain('`no-name-class-mismatch`');
    expect(ruleProblems(covered, ruleFileExists)).toEqual([]);
  });

  it('[ET-16] [regression] a refactor table with a missing, doubled, unknown, unsettled or issue-less row is reported, and rowsOf reads only its own section', () => {
    const [first] = GOOD_REFACTOR_ROWS;
    const target = first?.item ?? '';
    const others = GOOD_REFACTOR_ROWS.slice(1);
    const changed = (change: Partial<Row>): readonly Row[] =>
      GOOD_REFACTOR_ROWS.map((row) => (row.item === target ? { ...row, ...change } : row));
    const strange = GOOD_REFACTOR_ROWS.slice(0, 1).map((row) => ({ ...row, item: 'other' }));
    const problems = (rows: readonly Row[]): readonly string[] => problemsOf(REFACTOR_ITEMS, rows);
    expect(problems(GOOD_REFACTOR_ROWS)).toEqual([]);
    expect(problems(others)).toEqual([`${target}: not exactly once`]);
    expect(problems([...GOOD_REFACTOR_ROWS, ...changed({}).slice(0, 1)])).toEqual([
      `${target}: not exactly once`,
    ]);
    expect(problems([...GOOD_REFACTOR_ROWS, ...strange])).toEqual(['other: not an upstream item']);
    expect(problems(changed({ disposition: 'later' }))).toEqual([`${target}: disposition later`]);
    expect(problems(changed({ disposition: 'open' }))).toEqual([
      `${target}: open without an issue`,
    ]);
    const table = (heading: string, item: string): string =>
      `## ${heading}\n\n| Upstream item | Disposition |\n| --- | --- |\n| ${item} | open | | #1 |\n`;
    const sample = `${table(STYLE_HEADING, '`alpha`')}\n${table(REFACTOR_HEADING, '`beta`')}`;
    expect(rowsOf(sample, REFACTOR_HEADING).map((row) => row.item)).toEqual(['`beta`']);
    expect(rowsOf(sample, STYLE_HEADING).map((row) => row.item)).toEqual(['`alpha`']);
  });

  it('[ET-17] a platform-native row with a blank reason is reported with its item', () => {
    const [target = ''] = NATIVE_ITEMS;
    const table = (reason: string): string =>
      [
        `## ${NATIVE_HEADING}`,
        '',
        '| Upstream item | Disposition | Our rule or reason | Follow-up |',
        '| --- | --- | --- | --- |',
        ...NATIVE_ITEMS.map(
          (item) => `| ${item} | not needed | ${item === target ? reason : 'a reason'} | |`,
        ),
      ].join('\n');
    const problems = (reason: string): readonly string[] =>
      nativeProblemsOf(rowsOf(table(reason), NATIVE_HEADING));
    expect(problems('a reason')).toEqual([]);
    expect(problems('')).toEqual([`${target}: no reason`]);
    expect(problems('   ')).toEqual([`${target}: no reason`]);
  });

  it('[ET-18] the three type-to-schema rows are not needed, with the reason of #4471', () => {
    const items = [
      '`structuralTypeToSchema`',
      '`typeToEffectSchema`',
      '`codegen: type to schema (LS)`',
    ];
    const rows = rowsOf(read(PAGE), REFACTOR_HEADING).filter((row) => items.includes(row.item));
    expect(rows).toEqual([
      {
        item: '`structuralTypeToSchema`',
        disposition: 'not needed',
        reason:
          'the schema is the source and the type comes from it with `z.infer`; writing a schema for an existing type is a one-time step, so we ship no generator (#4471)',
        followUp: '',
      },
      {
        item: '`typeToEffectSchema`',
        disposition: 'not needed',
        reason: 'same reason as `structuralTypeToSchema`',
        followUp: '',
      },
      {
        item: '`codegen: type to schema (LS)`',
        disposition: 'not needed',
        reason: 'same reason as `structuralTypeToSchema`',
        followUp: '',
      },
    ]);
  });

  it('[ET-19] the strictBooleanExpressions row is covered by strict-boolean-expressions and names no issue', () => {
    const row = rowsOf(read(PAGE), STYLE_HEADING).find(
      (candidate) => candidate.item === '`strictBooleanExpressions`',
    );
    expect(row).toMatchObject({ disposition: 'covered by', followUp: '' });
    expect(row?.reason).toMatch(/^`strict-boolean-expressions` /u);
  });

  it('[ET-20] the text above the style table gives the number of its covered and open rows', () => {
    const rows = rowsOf(read(PAGE), STYLE_HEADING);
    expect(rows.filter((row) => row.disposition === 'open')).toHaveLength(1);
    expect(sectionOf(read(PAGE), STYLE_HEADING)).toContain(
      'Five rows are covered by a rule, and one open row names the follow-up issue',
    );
  });

  it('[ET-21] the raceFirstWithSleepToTimeout row is covered by no-race-with-sleep and names no issue', () => {
    const row = rowsOf(read(PAGE), STYLE_HEADING).find(
      (candidate) => candidate.item === '`raceFirstWithSleepToTimeout`',
    );
    expect(row).toMatchObject({ disposition: 'covered by', followUp: '' });
    expect(row?.reason).toMatch(/^`no-race-with-sleep` /u);
  });
});
