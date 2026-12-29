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
  ...entriesOf(
    {
      home: 'packages/kernel/test/support/outcomes.ts',
      importPath: 'packages/kernel/test/support/outcomes.ts',
      folders: TOOLING_FOLDERS,
    },
    ['assertOk', 'assertFailure'],
  ),
  ...entriesOf(
    {
      home: 'packages/tools/test-support/src/results.ts',
      importPath: '@better-effect/tools-test-support/results',
      folders: TOOLING_FOLDERS,
    },
    ['messageOf'],
  ),
  ...entriesOf(
    {
      home: 'packages/tools/test-support/src/isolated-git.ts',
      importPath: '@better-effect/tools-test-support/isolated-git',
      folders: TOOLING_FOLDERS,
    },
    ['writeTree'],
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
