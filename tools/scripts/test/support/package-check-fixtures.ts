import type { PackageFinding } from '../../../../packages/tools/package-check/src/index.ts';

type Entries = Readonly<Record<string, unknown>>;

export const PACKAGE_NAME = 'demo';

export const VALID_ENTRY = {
  types: './dist/extra.d.ts',
  import: './dist/extra.js',
  default: './dist/extra.js',
};
export const BRANCH_TYPES = './dist/extra.development.d.ts';
export const BRANCH_SCRIPT = './dist/extra.development.js';
export const VALID_BRANCH = { types: BRANCH_TYPES, import: BRANCH_SCRIPT, default: BRANCH_SCRIPT };
export const VALID_EXTRA_WITH_BRANCH = { development: VALID_BRANCH, ...VALID_ENTRY };
export const ENTRY_WITHOUT_TYPES = { import: './dist/extra.js', default: './dist/extra.js' };

export const DEV_ORDER = '@better-effect/source, development, types, import, default';
export const PUB_ORDER = 'development, types, import, default';

export const NO_TYPES = 'has no "types" condition';
export const ADD_TYPES = 'add a "types" condition before "import" and "default"';
export const NOT_A_PATH = 'is not a package path';
export const OUT_OF_ORDER = 'lists its conditions out of order';
export const BAD_BRANCH =
  'must map "types", "import" and "default" to package paths, in this order';
export const OWN_FILES =
  'give the development branch its own "types", "import" and "default" files, "types" first';
export const NO_EXPORTS = 'is missing or is not an object';
export const ADD_EXPORTS = 'add an exports map whose entries put "types" first';
export const ADD_PUBLISH =
  'add publishConfig.exports with the entries of exports, without "@better-effect/source"';

export const MISSING = 'is missing: exports has this subpath';
export const ADD_CONDITIONS =
  'add the subpath here with the allowed conditions of exports in their allowed order, without "@better-effect/source"';
export const ADD_DATA =
  'add the subpath here as a "./..." string that points at a JSON file in the package';
export const NOT_IN_EXPORTS = 'has no entry in exports';
export const ADD_OR_REMOVE = 'add the subpath to exports, or remove it here';
export const SAME_CONDITIONS =
  'give it the conditions of exports, in the same order, without "@better-effect/source"';
export const SINGLE_DATA =
  'replace it with a "./..." string that points at a JSON file in the package';
export const SUBPATH_ORDER = 'is out of the order of exports';

export const ROOT_PUBLISHED = {
  types: './dist/index.d.ts',
  import: './dist/index.js',
  default: './dist/index.js',
};
export const BASE_EXPORTS = {
  '.': { '@better-effect/source': './src/index.ts', ...ROOT_PUBLISHED },
  './package.json': './package.json',
};
export const BASE_PUBLISHED = { '.': ROOT_PUBLISHED, './package.json': './package.json' };

export const manifestRecord = (
  name: string,
  extras: Entries = {},
  published: Entries = extras,
): Entries => ({
  name,
  exports: { ...BASE_EXPORTS, ...extras },
  publishConfig: { exports: { ...BASE_PUBLISHED, ...published } },
});

export const manifest = (
  name: string,
  extras: Entries = {},
  published: Entries = extras,
): unknown => manifestRecord(name, extras, published);

export const manifestWith = (devExtra: unknown, publishExtra: unknown = devExtra): unknown =>
  manifest(PACKAGE_NAME, { './extra': devExtra }, { './extra': publishExtra });

export const finding = (field: string, problem: string, fix: string): PackageFinding => ({
  packageName: PACKAGE_NAME,
  field,
  problem,
  fix,
});

export const inExports = (problem: string, fix: string, suffix: string = ''): PackageFinding =>
  finding(`exports["./extra"]${suffix}`, problem, fix);

export const inPublished = (problem: string, fix: string, suffix: string = ''): PackageFinding =>
  finding(`publishConfig.exports["./extra"]${suffix}`, problem, fix);

export const inBothMaps = (
  problem: string,
  fix: string,
  suffix: string = '',
): readonly PackageFinding[] => [
  inExports(problem, fix, suffix),
  inPublished(problem, fix, suffix),
];

export const outOfOrder = (): readonly PackageFinding[] => [
  inExports(OUT_OF_ORDER, `order them as ${DEV_ORDER}`),
  inPublished(OUT_OF_ORDER, `order them as ${PUB_ORDER}`),
];

export const notAllowed = (condition: string): string =>
  `uses the condition "${condition}", which is not allowed here`;

export const remove = (condition: string, order: string): string =>
  `remove "${condition}"; allowed here, in this order: ${order}`;

export const refused = (condition: string): readonly PackageFinding[] => [
  inExports(notAllowed(condition), remove(condition, DEV_ORDER)),
  inPublished(notAllowed(condition), remove(condition, PUB_ORDER)),
];

export const badTarget = (
  key: 'types' | 'import' | 'default',
  target: unknown,
): { readonly entry: unknown; readonly findings: readonly PackageFinding[] } => ({
  entry: { ...VALID_ENTRY, [key]: target },
  findings: inBothMaps(
    NOT_A_PATH,
    `point "${key}" at a file in the package, as a "./..." string`,
    `.${key}`,
  ),
});

export const badEntry = (
  target: string,
): { readonly entry: unknown; readonly findings: readonly PackageFinding[] } => ({
  entry: target,
  findings: inBothMaps(NOT_A_PATH, 'point the entry at a file in the package, as a "./..." string'),
});

export const { types, import: script, default: fallback } = VALID_ENTRY;

export const publishedAt = (subpath: string, problem: string, fix: string): PackageFinding =>
  finding(`publishConfig.exports["${subpath}"]`, problem, fix);

export const listInOrder = (...subpaths: readonly string[]): string =>
  `list the subpaths in this order: ${subpaths.map((subpath) => `"${subpath}"`).join(', ')}`;

export const DEV_ENTRY = { '@better-effect/source': './src/extra.ts', ...VALID_ENTRY };
export const MISORDERED_DEV_ENTRY = {
  '@better-effect/source': './src/extra.ts',
  types,
  default: fallback,
  import: script,
};
export const DATA_FILE = './data.json';

export const NO_PUBLISHED_MAP = finding('publishConfig.exports', 'is missing', ADD_PUBLISH);
