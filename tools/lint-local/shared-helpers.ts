export interface SharedHelperEntry {
  readonly home: string;
  readonly name: string;
  readonly importPath: string;
  readonly folders: readonly string[];
}

type HomeOfHelpers = Omit<SharedHelperEntry, 'name'>;

const TOOLING_FOLDERS: readonly string[] = Object.freeze(['packages/tools/', 'tools/']);
const TESTKIT_FOLDERS: readonly string[] = Object.freeze([
  'ze-factory/adapters/',
  'ze-factory/apps/',
  'ze-factory/domain/',
  'ze-factory/harnesses/',
  'ze-factory/support/testkit/',
]);

function entriesOf(home: HomeOfHelpers, names: readonly string[]): readonly SharedHelperEntry[] {
  return names.map((name) => Object.freeze({ ...home, name }));
}

type ToolingRow = readonly [home: string, importPath: string, names: readonly string[]];

const TOOLING_ROWS: readonly ToolingRow[] = [
  [
    'packages/kernel/test/support/outcomes.ts',
    'packages/kernel/test/support/outcomes.ts',
    ['assertOk', 'assertFailure'],
  ],
  [
    'packages/tools/test-support/src/results.ts',
    '@better-effect/tools-test-support/results',
    ['messageOf'],
  ],
  [
    'packages/tools/test-support/src/isolated-git.ts',
    '@better-effect/tools-test-support/isolated-git',
    ['writeTree'],
  ],
  [
    'packages/tools/io/src/typescript-source.ts',
    '@better-effect/tools-io/typescript-source',
    ['unaliasedSymbol', 'isObjectType', 'isTypeReference'],
  ],
];

export const SHARED_HELPERS: readonly SharedHelperEntry[] = Object.freeze([
  ...entriesOf(
    {
      home: 'packages/kernel/src/guards.ts',
      importPath: '@better-effect/kernel/guards',
      folders: Object.freeze(['packages/', 'tools/', 'ze-factory/']),
    },
    [
      'isRecord',
      'isNonNegativeInteger',
      'isNonNegativeSafeInteger',
      'isPositiveSafeInteger',
      'isNonNegativeFinite',
      'propertyOf',
      'errorMessage',
      'errorCode',
      'outcomeMessage',
    ],
  ),
  ...TOOLING_ROWS.flatMap(([home, importPath, names]) =>
    entriesOf({ home, importPath, folders: TOOLING_FOLDERS }, names),
  ),
  ...entriesOf(
    {
      home: 'ze-factory/support/testkit/src/results.ts',
      importPath: '@better-effect/zf-testkit',
      folders: TESTKIT_FOLDERS,
    },
    ['valueOf'],
  ),
  ...entriesOf(
    {
      home: 'ze-factory/contracts/model/src/try-op.ts',
      importPath: '@better-effect/zf-model',
      folders: Object.freeze([...TESTKIT_FOLDERS, 'ze-factory/contracts/']),
    },
    ['valueOp'],
  ),
  ...entriesOf(
    {
      home: 'packages/lint/src/kit/ast.ts',
      importPath: 'packages/lint/src/kit/ast.ts',
      folders: Object.freeze(['packages/lint/']),
    },
    ['identifierName', 'isNode', 'nodesOf'],
  ),
]);
