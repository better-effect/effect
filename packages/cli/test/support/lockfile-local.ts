import { PNPM, YARN, berry, locked, resolved, text, v6, v9 } from './lockfile-samples.ts';

type Item = readonly [name: string, chain: string];

type Found = readonly [shape: string, file: string, source: string, items: readonly Item[]];

type Clean = readonly [shape: string, file: string, source: string];

type Invalid = readonly [row: string, file: string, source: string, reason: string];

type Local = readonly [name: string, path: string, version: string];

const LOCAL_PATH = '../local_dep-1.0.0.tgz';

const TARBALL = `file:${LOCAL_PATH}`;

const EFFECT_PATH = 'file:../effect@3.10.0.tgz';

const LOCAL_FIELDS: readonly string[] = ['    name: local_dep', '    version: 1.0.0'];

const EFFECT_FIELDS: readonly string[] = ['    name: effect', '    version: 3.10.0'];

const ON_EFFECT: readonly string[] = ['    dependencies:', '      effect: 3.10.0'];

const rootDep = (name: string, version: string): readonly string[] => [
  `  ${name}:`,
  `    specifier: ${version}`,
  `    version: ${version}`,
];

const ON_LOCAL = rootDep('local_dep', TARBALL);

const v6Local = (key: string, edge: string, fields: readonly string[]): string =>
  v6(
    'dependencies:',
    ...rootDep('local_dep', edge),
    'packages:',
    ...resolved(key),
    ...fields,
    ...ON_EFFECT,
    ...resolved('/effect@3.10.0'),
  );

const v6Effect = (name: string, edge: string, key: string): string =>
  v6('dependencies:', ...rootDep(name, edge), 'packages:', ...resolved(key), ...EFFECT_FIELDS);

const v9Project = (name: string, version: string, ...entries: readonly string[]): string =>
  v9(
    'importers:',
    '  .:',
    '    dependencies:',
    ...locked(name, version, version),
    'packages:',
    ...entries,
  );

const PROJ = 'proj%40workspace%3A.';

const NESTED =
  'local_dep%40file%3A..%2Flocal_dep-1.0.0.tgz%23..%2Flocal_dep-1.0.0.tgz%3A%3Ahash%3Dab%26locator%3Dproj%2540workspace%253A.';

const LOCAL_DEP = `local_dep: "${TARBALL}"`;

const berryBlock = (
  descriptor: string,
  version: string,
  resolution: string,
  ...deps: readonly string[]
): readonly string[] => [
  `"${descriptor}":`,
  `  version: ${version}`,
  `  resolution: "${resolution}"`,
  ...(deps.length > 0 ? ['  dependencies:', ...deps.map((dep) => `    ${dep}`)] : []),
  '',
];

const berryWorkspace = (
  name: string,
  path: string,
  ...deps: readonly string[]
): readonly string[] =>
  berryBlock(`${name}@workspace:${path}`, '0.0.0-use.local', `${name}@workspace:${path}`, ...deps);

const berryLocal = (
  [name, path, version]: Local,
  bound: string,
  ...deps: readonly string[]
): readonly string[] =>
  berryBlock(
    `${name}@file:${path}::locator=${bound}`,
    version,
    `${name}@file:${path}#${path}::hash=ab&locator=${bound}`,
    ...deps,
  );

const berryEffect = (version: string): readonly string[] =>
  berryBlock(`effect@npm:${version}`, version, `effect@npm:${version}`);

const noName = (line: number, key: string): string =>
  `line ${String(line)}: package key ${key} has no name`;

const NO_RESOLUTION_NAME = `block effect@file:../effect.tgz::locator=${PROJ} has no package name in its resolution`;

const NO_PROVIDER = `block proj@workspace:. depends on local_dep@${TARBALL}, which no block provides`;

const BEHIND: readonly Item[] = [['effect', 'local_dep@1.0.0 > effect@3.10.0']];

const DIRECT: readonly Item[] = [['effect', 'effect@3.10.0']];

const PEER = `${TARBALL}(bar@2.0.0)`;

const FOLDER = 'file:../local_dep';

const GIT_KEY = 'github.com/org/local_dep/ab12';

const HOST_TARBALL = "'@example.test/effect@3.10.0.tgz'";

const HOST_KEY = "'@example.test/effect@3.10.0'";

const REGISTRY_KEY = "'/@example.test/effect@3.10.0'";

export const FOUND: readonly Found[] = [
  ['pnpm v6 local tarball', PNPM, v6Local(TARBALL, TARBALL, LOCAL_FIELDS), BEHIND],
  [
    'pnpm v5 local tarball',
    PNPM,
    text(
      'lockfileVersion: 5.4',
      'specifiers:',
      `  local_dep: ${TARBALL}`,
      'dependencies:',
      `  local_dep: ${TARBALL}`,
      'packages:',
      ...resolved(TARBALL),
      ...LOCAL_FIELDS,
      ...ON_EFFECT,
      ...resolved('/effect/3.10.0'),
    ),
    BEHIND,
  ],
  ['pnpm v6 local tarball with a peer', PNPM, v6Local(PEER, PEER, LOCAL_FIELDS), BEHIND],
  [
    'pnpm v6 local folder with no version',
    PNPM,
    v6Local(FOLDER, FOLDER, ['    name: local_dep']),
    [['effect', `local_dep@${FOLDER} > effect@3.10.0`]],
  ],
  [
    'pnpm v6 local tarball whose version is a map',
    PNPM,
    v6Local(TARBALL, TARBALL, ['    name: local_dep', '    version: {}']),
    [['effect', `local_dep@${TARBALL} > effect@3.10.0`]],
  ],
  ['pnpm v6 git host key', PNPM, v6Local(GIT_KEY, GIT_KEY, LOCAL_FIELDS), BEHIND],
  [
    'pnpm v6 alias of a local Effect tarball with an @ in its path',
    PNPM,
    v6Effect('my-effect', EFFECT_PATH, EFFECT_PATH),
    DIRECT,
  ],
  [
    'pnpm v6 host key that looks like a scoped registry key',
    PNPM,
    v6(
      'dependencies:',
      ...ON_LOCAL,
      ...rootDep('effect', HOST_TARBALL),
      'packages:',
      ...resolved(TARBALL),
      ...LOCAL_FIELDS,
      ...resolved(HOST_TARBALL),
      ...EFFECT_FIELDS,
    ),
    DIRECT,
  ],
  [
    'pnpm v6 host key beside a registry key of the same text',
    PNPM,
    v6(
      'dependencies:',
      ...ON_LOCAL,
      ...rootDep('other', REGISTRY_KEY),
      ...rootDep('effect', HOST_KEY),
      'packages:',
      ...resolved(TARBALL),
      ...LOCAL_FIELDS,
      ...resolved(REGISTRY_KEY),
      ...resolved(HOST_KEY),
      ...EFFECT_FIELDS,
    ),
    DIRECT,
  ],
  [
    'yarn berry local tarball',
    YARN,
    berry(
      ...berryLocal(['local_dep', LOCAL_PATH, '1.0.0'], PROJ, 'effect: "npm:3.10.0"'),
      ...berryEffect('3.10.0'),
      ...berryWorkspace('proj', '.', LOCAL_DEP),
    ),
    [['effect', 'proj@0.0.0-use.local > local_dep@1.0.0 > effect@3.10.0']],
  ],
  [
    'yarn berry, one local range in two workspaces',
    YARN,
    berry(
      ...berryLocal(
        ['local_dep', LOCAL_PATH, '1.0.0'],
        'a%40workspace%3Apackages%2Fa',
        'effect: "npm:3.10.0"',
      ),
      ...berryLocal(
        ['local_dep', LOCAL_PATH, '2.0.0'],
        'b%40workspace%3Apackages%2Fb',
        'effect: "npm:3.9.0"',
      ),
      ...berryEffect('3.10.0'),
      ...berryEffect('3.9.0'),
      ...berryWorkspace('a', 'packages/a', LOCAL_DEP),
      ...berryWorkspace('b', 'packages/b', LOCAL_DEP),
    ),
    [
      ['effect', 'a@0.0.0-use.local > local_dep@1.0.0 > effect@3.10.0'],
      ['effect', 'b@0.0.0-use.local > local_dep@2.0.0 > effect@3.9.0'],
    ],
  ],
  [
    'yarn berry, a local tarball of a local tarball',
    YARN,
    berry(
      ...berryLocal(['local_dep', LOCAL_PATH, '1.0.0'], PROJ, 'inner: "file:../inner-2.0.0.tgz"'),
      ...berryLocal(['inner', '../inner-2.0.0.tgz', '2.0.0'], NESTED, 'effect: "npm:3.10.0"'),
      ...berryEffect('3.10.0'),
      ...berryWorkspace('proj', '.', LOCAL_DEP),
    ),
    [['effect', 'proj@0.0.0-use.local > local_dep@1.0.0 > inner@2.0.0 > effect@3.10.0']],
  ],
  [
    'yarn berry, a local Effect tarball under another dependency name',
    YARN,
    berry(
      ...berryBlock(
        `my-effect@file:../effect.tgz::locator=${PROJ}`,
        '3.10.0',
        `effect@file:../effect.tgz#../effect.tgz::hash=ab&locator=${PROJ}`,
      ),
      ...berryWorkspace('proj', '.', 'my-effect: "file:../effect.tgz"'),
    ),
    [['effect', 'proj@0.0.0-use.local > effect@3.10.0']],
  ],
];

export const KEPT_FOUND: readonly Found[] = [
  [
    'pnpm v6 registry key with another name line',
    PNPM,
    v6(
      'dependencies:',
      ...rootDep('effect', '3.10.0'),
      'packages:',
      ...resolved('/effect@3.10.0'),
      '    name: lodash',
    ),
    DIRECT,
  ],
  [
    'pnpm v9 local tarball with another name line',
    PNPM,
    v9Project(
      'effect',
      'file:../effect.tgz',
      ...resolved('effect@file:../effect.tgz'),
      '    name: lodash',
      'snapshots:',
      '  effect@file:../effect.tgz: {}',
    ),
    [['effect', 'effect@file:../effect.tgz']],
  ],
  [
    'pnpm v9 local tarball',
    PNPM,
    v9Project(
      'local_dep',
      TARBALL,
      ...resolved(`local_dep@${TARBALL}`),
      ...LOCAL_FIELDS,
      ...resolved('effect@3.10.0'),
      'snapshots:',
      `  local_dep@${TARBALL}:`,
      ...ON_EFFECT,
      '  effect@3.10.0: {}',
    ),
    [['effect', `local_dep@${TARBALL} > effect@3.10.0`]],
  ],
];

export const CLEAN: readonly Clean[] = [
  [
    'pnpm v6',
    PNPM,
    v6(
      'dependencies:',
      ...rootDep('effect', 'file:../other-1.0.0.tgz'),
      'packages:',
      ...resolved('file:../other-1.0.0.tgz'),
      '    name: other',
      '    version: 1.0.0',
    ),
  ],
  [
    'yarn berry',
    YARN,
    berry(
      ...berryBlock(
        `effect@file:../other.tgz::locator=${PROJ}`,
        '1.0.0',
        `other@file:../other.tgz#../other.tgz::hash=ab&locator=${PROJ}`,
      ),
      ...berryWorkspace('proj', '.', 'effect: "file:../other.tgz"'),
    ),
  ],
];

const unnamed = (row: string, key: string, ...fields: readonly string[]): Invalid => [
  row,
  PNPM,
  v6('packages:', ...resolved(key), ...fields),
  noName(3, key),
];

export const INVALID: readonly Invalid[] = [
  unnamed('58', TARBALL),
  unnamed('59', TARBALL, '    name: {}'),
  unnamed('60', EFFECT_PATH),
  unnamed('61', 'file:../@effect/platform'),
  unnamed('62', EFFECT_PATH, '    name: {}', '    version: 3.10.0'),
  unnamed('63', TARBALL, '    name: |-', '      effect'),
  unnamed('64', TARBALL, '    name: effect # local'),
  [
    '65',
    PNPM,
    text('---', v9('importers:', '  .: {}'), '---', v6('packages:', ...resolved(TARBALL))),
    noName(8, TARBALL),
  ],
  [
    '70',
    YARN,
    berry(`"effect@file:../effect.tgz::locator=${PROJ}":`, '  version: 3.10.0'),
    NO_RESOLUTION_NAME,
  ],
  [
    '71',
    YARN,
    berry(
      ...berryBlock(
        `effect@file:../effect.tgz::locator=${PROJ}`,
        '3.10.0',
        `\\x65ffect@file:../effect.tgz#../effect.tgz::hash=ab&locator=${PROJ}`,
      ),
    ),
    NO_RESOLUTION_NAME,
  ],
];

export const KEPT_INVALID: readonly Invalid[] = [
  [
    '66',
    PNPM,
    v9Project('effect', EFFECT_PATH, ...resolved(EFFECT_PATH), '    name: effect'),
    `document 1: importers > . depends on effect@${EFFECT_PATH}, which has no entry in packages or snapshots`,
  ],
  [
    '67',
    PNPM,
    v6('packages:', ...resolved('3.10.0'), '    name: lodash'),
    'line 3: package key 3.10.0 has no version',
  ],
  [
    '68',
    YARN,
    berry(
      ...berryLocal(['local_dep', LOCAL_PATH, '1.0.0'], 'other%40workspace%3A.'),
      ...berryWorkspace('proj', '.', LOCAL_DEP),
    ),
    NO_PROVIDER,
  ],
  [
    '69',
    YARN,
    berry(
      ...berryLocal(['local_dep', LOCAL_PATH, '1.0.0'], PROJ),
      ...berryBlock('proj@workspace:.', '0.0.0-use.local', 'proj@workspace:\uD800', LOCAL_DEP),
    ),
    NO_PROVIDER,
  ],
];
