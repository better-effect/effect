import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { readPageSpecs } from '../doc-pages-exports.ts';
import { buildPages, renderPage } from '../doc-pages-render.ts';
import { generatePages, main } from '../doc-pages.ts';

interface Run {
  readonly code: number;
  readonly out: readonly string[];
  readonly errors: readonly string[];
}

type Tree = Readonly<Record<string, string>>;

interface Transition {
  readonly title: string;
  readonly server: string;
  readonly shown: string;
}

interface Fault {
  readonly title: string;
  readonly source: string;
  readonly line: string;
}

interface LinkCase {
  readonly title: string;
  readonly line: RegExp;
  readonly arrange: () => void;
  readonly repair: () => void;
}

interface ClockCase {
  readonly shared: string;
  readonly source: string;
  readonly kept: string;
}

interface NamelessPage {
  readonly title: string;
  readonly text: string;
}

const LONG_AGO = new Date('2020-01-01T00:00:00Z');
const ALPHA = [
  '/** Adds two numbers. */',
  'export function add(a: number, b: number): number {',
  '  return a + b;',
  '}',
  '/** A pair. */',
  'export interface Pair { readonly left: number }',
  'export const ZERO = 0;',
  '',
].join('\n');
const TWO_NAMES = 'export const add = 1;\nexport const gone = 2;\n';
const ONE_NAME = 'export const add = 1;\n';
const LINKED = 'export const add = 1;\nexport const op = 1;\n';
const LINKED_STALE = "export const add = 'one';\nexport const op = 'one';\n";
const BETA = 'export const one = 1;\nexport const two = 2;\n';
const BETA_STALE = "export const one = 'one';\n";
const SAMPLES = '## Examples\n\n```ts\nuse();\n```\n';
const SERVER_TYPE = 'export type Httpserver = number;\n';
const SERVER = 'export const httpServer = (): number => 0;\n';
const CODE_SPAN = '```` ``` ```` represents the opening fence.';
const TYPE_PAGE = [
  '# Httpserver',
  '',
  'No summary yet.',
  '',
  '```dts',
  'export type Httpserver = number;',
  '```',
  '',
  SAMPLES,
].join('\n');
const documented = (summary: string): string => `/** ${summary} */\n${SERVER}`;
const TRANSITIONS: readonly Transition[] = [
  { title: 'with a plain function', server: SERVER, shown: 'httpServer: () => number' },
  {
    title: 'with a signature that holds the examples heading',
    server:
      "export function httpServer(): `a\n## Examples\nb` {\n  return 'a\\n## Examples\\nb';\n}\n",
    shown: '`a\n## Examples\nb`',
  },
  {
    title: 'with a summary that starts with a code span',
    server: documented(CODE_SPAN),
    shown: CODE_SPAN,
  },
  {
    title: 'with a summary of four backticks',
    server: documented('````dts'),
    shown: '\\`\\`\\`\\`dts',
  },
  {
    title: 'with a summary that starts with tildes',
    server: documented('~~~ marks the fence.'),
    shown: '\\~\\~\\~ marks the fence.',
  },
];
const FAULTS: readonly Fault[] = [
  {
    title: '[DP-05] a second name of one export',
    source: 'const add = 1;\nexport { add };\nexport { add as sum };\n',
    line: 'alpha: src/index.ts:3 exports sum as a second name of add; keep one public name (DL-265)',
  },
  {
    title: '[DP-06] two names that share a page file',
    source: 'export const MAX_SIZE = 1;\nexport const maxSize = 2;\n',
    line: 'alpha: exports MAX_SIZE, maxSize share the page file max-size.md; each file needs one export, or one function and its type (DL-265)',
  },
  {
    title: '[DP-18] a wildcard re-export',
    source: "export * from './more.js';\n",
    line: 'alpha: src/index.ts:1 re-exports with a wildcard; list the names (DL-264)',
  },
];
const OP_NAME = 'export const op = 1;\n';
const CLOCK = 'export const fakeClock = (): number => 0;\n';
const CLOCK_TYPE = 'export interface FakeClock { readonly now: number }\n';
const KERNEL_ONLY = 'export const notImplemented = 1;\n';
const CLOCK_CASES: readonly ClockCase[] = [
  { shared: 'fakeClock', source: CLOCK, kept: 'FakeClock' },
  { shared: 'FakeClock', source: CLOCK_TYPE, kept: 'fakeClock' },
];
const NAMELESS_LINE =
  'core: docs/op.md names no export; restore its title line and its ## Examples heading';
const NAMELESS_PAGES: readonly NamelessPage[] = [
  { title: 'no text', text: '' },
  { title: 'no title line', text: 'op\n\n## Examples\n' },
  { title: 'no examples heading', text: '# op\n' },
  { title: 'an empty title', text: '# \n\n## Examples\n' },
  { title: 'a title of spaces and Windows line ends', text: '#   \r\n\r\n## Examples\r\n' },
  { title: 'a title that is no identifier', text: '# invalid name!\n\n## Examples\n' },
  { title: 'a title that is a reserved file name', text: '# con\n\n## Examples\n' },
  { title: 'a section of spaces and no title', text: '\n## ` `\n\n## Examples\n' },
  { title: 'two broken sections', text: '# \n\n## `a b`\n\n## `a b`\n\n## Examples\n' },
];

let root = '';
let outside = '';

const at = (file: string): string => path.join(root, file);

const write = (file: string, content: string): void => {
  const target = path.resolve(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
};

const read = (file: string): string => readFileSync(path.resolve(root, file), 'utf8');

const manifestOf = (name: string, fields: object): void => {
  write(`packages/${name}/package.json`, JSON.stringify({ name: `@x/${name}`, ...fields }));
};

const sourceOf = (name: string, source: string): void => {
  write(`packages/${name}/src/index.ts`, source);
};

const packageOf = (name: string, source: string, fields: object = {}): void => {
  manifestOf(name, { type: 'module', exports: { '.': './src/index.ts' }, ...fields });
  sourceOf(name, source);
};

const sharedFixture = (): void => {
  packageOf('core', OP_NAME);
  packageOf('test', `${CLOCK}${CLOCK_TYPE}`);
  packageOf('kernel', `${OP_NAME}${CLOCK}${CLOCK_TYPE}${KERNEL_ONLY}`);
  generate('core', 'test');
};

const kernelLine = (file: string, state: 'missing' | 'orphaned'): string =>
  `kernel: docs/${file} is ${state}; run pnpm nx run tools:doc-pages -- --package kernel`;

const pagesOf = (name: string): readonly string[] =>
  readdirSync(at(`packages/${name}/docs`)).toSorted();

const writeSamples = (file: string, samples: string): string => {
  const page = read(file);
  const written = `${page.slice(0, page.lastIndexOf('## Examples'))}${samples}`;
  write(file, written);
  return written;
};

const walk = (directory: string, visit: (file: string) => void): void => {
  for (const name of readdirSync(directory).toSorted()) {
    const file = path.join(directory, name);
    visit(file);
    if (lstatSync(file).isDirectory()) walk(file, visit);
  }
};

const stateOf = (file: string): string => {
  const info = lstatSync(file);
  if (info.isSymbolicLink()) return `link ${readlinkSync(file)}`;
  if (info.isDirectory()) return 'folder';
  return `file ${String(info.mtimeMs)} ${readFileSync(file, 'utf8')}`;
};

const snapshot = (directory: string): Tree => {
  const tree: Record<string, string> = {};
  walk(directory, (file) => {
    tree[path.relative(directory, file)] = stateOf(file);
  });
  return tree;
};

const age = (directory: string): void => {
  walk(directory, (file) => {
    if (lstatSync(file).isFile()) utimesSync(file, LONG_AGO, LONG_AGO);
  });
};

const agedSnapshot = (directory: string): Tree => {
  age(directory);
  return snapshot(directory);
};

const run = (...args: readonly string[]): Run => {
  const out: string[] = [];
  const errors: string[] = [];
  const log = rs.spyOn(console, 'log').mockImplementation((...parts: readonly unknown[]) => {
    out.push(...parts.join(' ').split('\n'));
  });
  const error = rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
    errors.push(...parts.join(' ').split('\n'));
  });
  try {
    return { code: main(args, root), out, errors };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
};

const generate = (...folders: readonly string[]): void => {
  expect(run(...folders.flatMap((folder) => ['--package', folder])).code).toBe(0);
};

const stale = (file: string, state: 'missing' | 'stale' | 'orphaned'): RegExp =>
  new RegExp(`docs/${file} is ${state}; run pnpm nx run tools:doc-pages -- --package alpha$`, 'm');

const decoyOf = (title: string): string =>
  `# ${title}\n\nDecoy.\n\n\`\`\`dts\nexport declare const x = 1;\n\`\`\`\n\n## Examples\n\nNo examples yet.\n`;

const linkedFixture = (): void => {
  packageOf('alpha', LINKED);
  packageOf('beta', BETA);
  generate('alpha', 'beta');
  sourceOf('alpha', LINKED_STALE);
  sourceOf('beta', BETA_STALE);
  write(path.join(outside, 'keep.md'), decoyOf('op'));
  write(path.join(outside, 'old.md'), decoyOf('gone'));
};

const linkDocsFolder = (): void => {
  rmSync(at('packages/alpha/docs'), { recursive: true });
  symlinkSync(outside, at('packages/alpha/docs'));
};

const linkPackageFolder = (): void => {
  const target = path.join(outside, 'alpha-package');
  write(
    path.join(target, 'package.json'),
    JSON.stringify({ name: '@x/alpha', type: 'module', exports: { '.': './src/index.ts' } }),
  );
  write(path.join(target, 'src/index.ts'), LINKED_STALE);
  mkdirSync(path.join(target, 'docs'));
  rmSync(at('packages/alpha'), { recursive: true });
  symlinkSync(target, at('packages/alpha'));
};

const replacePage = (make: (page: string) => void): void => {
  const page = at('packages/alpha/docs/op.md');
  rmSync(page);
  make(page);
};

const unlinkPage = (): void => {
  unlinkSync(at('packages/alpha/docs/op.md'));
};

const refusal = (shown: string): RegExp =>
  new RegExp(`alpha: ${shown} is not a plain file or folder inside packages/alpha/docs`);

const DOCS_LINK: LinkCase = {
  title: 'a docs folder that is a link to a folder outside',
  line: refusal('\\S*docs'),
  arrange: linkDocsFolder,
  repair: () => {
    unlinkSync(at('packages/alpha/docs'));
  },
};

const PAGE_LINK: LinkCase = {
  title: 'a page that is a link to a file outside',
  line: refusal('\\S*docs/op\\.md'),
  arrange: () => {
    replacePage((page) => {
      symlinkSync(path.join(outside, 'keep.md'), page);
    });
  },
  repair: unlinkPage,
};

const LINK_CASES: readonly LinkCase[] = [
  DOCS_LINK,
  {
    title: 'a package folder that is a link',
    line: refusal('\\S*alpha(/docs)?'),
    arrange: linkPackageFolder,
    repair: () => {
      unlinkSync(at('packages/alpha'));
      packageOf('alpha', LINKED_STALE);
    },
  },
  PAGE_LINK,
  {
    title: 'a placeholder orphan that is a link to a file outside',
    line: refusal('\\S*docs/gone\\.md'),
    arrange: () => {
      symlinkSync(path.join(outside, 'old.md'), at('packages/alpha/docs/gone.md'));
    },
    repair: () => {
      unlinkSync(at('packages/alpha/docs/gone.md'));
    },
  },
  {
    title: 'a page that is a folder',
    line: refusal('\\S*docs/op\\.md'),
    arrange: () => {
      replacePage((page) => {
        mkdirSync(page);
      });
    },
    repair: () => {
      rmSync(at('packages/alpha/docs/op.md'), { recursive: true });
    },
  },
  {
    title: 'a page that shares its contents with a file outside',
    line: refusal('\\S*docs/op\\.md'),
    arrange: () => {
      replacePage((page) => {
        linkSync(path.join(outside, 'keep.md'), page);
      });
    },
    repair: unlinkPage,
  },
];

const expectRefused = (line: RegExp, args: readonly string[]): void => {
  const inside = agedSnapshot(root);
  const beyond = agedSnapshot(outside);
  const result = run(...args);
  expect(result.code).toBe(1);
  expect(result.errors.join('\n')).toMatch(line);
  expect(snapshot(root)).toEqual(inside);
  expect(snapshot(outside)).toEqual(beyond);
};

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'doc-pages-'));
  outside = mkdtempSync(path.join(tmpdir(), 'doc-pages-outside-'));
});

afterEach(() => {
  rs.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe('tools/doc-pages', () => {
  it('[DP-01] write mode makes one page for every export, in the rendered text', () => {
    packageOf('alpha', ALPHA);
    expect(generatePages(root, ['alpha'])).toEqual([]);
    expect(pagesOf('alpha')).toEqual(['add.md', 'pair.md', 'zero.md']);
    const { specs } = readPageSpecs(at('packages/alpha'), at('packages/alpha/src/index.ts'));
    const { pages } = buildPages(specs);
    expect(pages.map((page) => page.fileName)).toEqual(['add.md', 'pair.md', 'zero.md']);
    for (const page of pages) {
      expect(read(`packages/alpha/docs/${page.fileName}`)).toBe(renderPage(page));
    }
    expect(read('packages/alpha/docs/add.md')).toContain('# add\n\nAdds two numbers.\n\n```dts\n');
  });

  for (const { title, server, shown } of TRANSITIONS) {
    it(`[DP-06] samples follow the pair when its function leaves and returns, ${title}`, () => {
      packageOf('alpha', `${server}${SERVER_TYPE}`);
      generate('alpha');
      expect(pagesOf('alpha')).toEqual(['http-server.md']);
      const paired = writeSamples('packages/alpha/docs/http-server.md', SAMPLES);
      expect(paired).toContain(shown);

      sourceOf('alpha', SERVER_TYPE);
      const checked = run('--check', '--package', 'alpha');
      expect(checked.code).toBe(1);
      expect(checked.errors).toHaveLength(2);
      expect(checked.errors.join('\n')).toMatch(stale('httpserver\\.md', 'missing'));
      expect(checked.errors.join('\n')).toMatch(stale('http-server\\.md', 'orphaned'));
      expect(pagesOf('alpha')).toEqual(['http-server.md']);
      generate('alpha');
      expect(pagesOf('alpha')).toEqual(['httpserver.md']);
      expect(read('packages/alpha/docs/httpserver.md')).toBe(TYPE_PAGE);

      sourceOf('alpha', `${server}${SERVER_TYPE}`);
      generate('alpha');
      expect(pagesOf('alpha')).toEqual(['http-server.md']);
      expect(read('packages/alpha/docs/http-server.md')).toBe(paired);
    });
  }

  it('[DP-06] samples of a type that stood alone move to the pair when the function joins', () => {
    packageOf('alpha', SERVER_TYPE);
    generate('alpha');
    expect(writeSamples('packages/alpha/docs/httpserver.md', SAMPLES)).toBe(TYPE_PAGE);
    sourceOf('alpha', `${SERVER}${SERVER_TYPE}`);
    generate('alpha');
    expect(pagesOf('alpha')).toEqual(['http-server.md']);
    const page = read('packages/alpha/docs/http-server.md');
    expect(page.startsWith('# httpServer\n')).toBe(true);
    expect(page.endsWith(`\`\`\`\n\n${SAMPLES}`)).toBe(true);
  });

  it('[DP-06] two former pages with samples stop the run and both are kept', () => {
    packageOf('alpha', SERVER_TYPE);
    generate('alpha');
    writeSamples('packages/alpha/docs/httpserver.md', SAMPLES);
    write('packages/alpha/docs/old-server.md', decoyOf('httpServer'));
    writeSamples('packages/alpha/docs/old-server.md', SAMPLES);
    sourceOf('alpha', `${SERVER}${SERVER_TYPE}`);
    const line =
      /alpha: \S*httpserver\.md and \S*old-server\.md both hold samples for httpServer; keep one/;
    expectRefused(line, ['--package', 'alpha']);
    expectRefused(line, ['--check', '--package', 'alpha']);
  });

  for (const { title, source, line } of FAULTS) {
    it(`${title} stops every package and changes nothing`, () => {
      packageOf('alpha', ONE_NAME);
      packageOf('beta', BETA);
      generate('alpha', 'beta');
      sourceOf('beta', BETA_STALE);
      write('packages/alpha/src/more.ts', ONE_NAME);
      sourceOf('alpha', source);
      const before = agedSnapshot(root);
      for (const mode of [[], ['--check']]) {
        const result = run(...mode, '--package', 'alpha', '--package', 'beta');
        expect(result.code).toBe(1);
        expect(result.errors).toContain(line);
        expect(snapshot(root)).toEqual(before);
      }
    });
  }

  it('[DP-06] a page whose title names another export stops the run and nothing changes', () => {
    packageOf('alpha', TWO_NAMES);
    generate('alpha');
    write('packages/alpha/docs/add.md', read('packages/alpha/docs/add.md').replace('add', 'other'));
    sourceOf('alpha', "export const add = 'one';\nexport const gone = 'two';\n");
    const before = agedSnapshot(root);
    const result = run('--package', 'alpha');
    expect(result.code).toBe(1);
    expect(result.errors.join('\n')).toContain('add.md');
    expect(snapshot(root)).toEqual(before);
  });

  it('[DP-07] a second write changes no byte', () => {
    packageOf('alpha', ALPHA);
    generate('alpha');
    const before = agedSnapshot(root);
    generate('alpha');
    expect(snapshot(root)).toEqual(before);
  });

  it('[DP-08] hand-written samples survive when the signature changes', () => {
    packageOf('alpha', ALPHA);
    generate('alpha');
    writeSamples('packages/alpha/docs/add.md', SAMPLES);
    sourceOf(
      'alpha',
      ALPHA.replace('a: number, b: number): number {', 'a: number): number {').replace(
        'a + b',
        'a',
      ),
    );
    generate('alpha');
    const page = read('packages/alpha/docs/add.md');
    expect(page).toContain('add(a: number): number');
    expect(page).not.toContain('b: number');
    expect(page.slice(page.indexOf('## Examples'))).toBe(SAMPLES);
  });

  it('[DP-09] an orphan page with the placeholder is reported by check and deleted by write', () => {
    packageOf('alpha', TWO_NAMES);
    generate('alpha');
    sourceOf('alpha', ONE_NAME);
    const checked = run('--check', '--package', 'alpha');
    expect(checked.code).toBe(1);
    expect(checked.errors.join('\n')).toMatch(stale('gone\\.md', 'orphaned'));
    expect(pagesOf('alpha')).toEqual(['add.md', 'gone.md']);
    generate('alpha');
    expect(pagesOf('alpha')).toEqual(['add.md']);
  });

  it('[DP-10] an orphan page with samples is kept and reported while the other pages are written', () => {
    packageOf('alpha', TWO_NAMES);
    generate('alpha');
    const orphan = writeSamples('packages/alpha/docs/gone.md', SAMPLES);
    sourceOf('alpha', "export const add = 'one';\n");
    const written = run('--package', 'alpha');
    expect(written.code).toBe(1);
    expect(written.errors.join('\n')).toMatch(/docs\/gone\.md.*orphaned/);
    expect(read('packages/alpha/docs/gone.md')).toBe(orphan);
    expect(read('packages/alpha/docs/add.md')).toContain('"one"');
    expect(run('--check', '--package', 'alpha').code).toBe(1);
    expect(read('packages/alpha/docs/gone.md')).toBe(orphan);
  });

  it('[DP-11] check mode lists missing, stale and orphaned pages and writes nothing', () => {
    packageOf('alpha', `${TWO_NAMES}export const other = 3;\n`);
    generate('alpha');
    unlinkSync(at('packages/alpha/docs/add.md'));
    sourceOf('alpha', "export const add = 1;\nexport const other = 'three';\n");
    const before = agedSnapshot(root);
    const result = run('--check', '--package', 'alpha');
    expect(result.code).toBe(1);
    expect(result.errors).toHaveLength(3);
    expect(result.errors.join('\n')).toMatch(stale('add\\.md', 'missing'));
    expect(result.errors.join('\n')).toMatch(stale('other\\.md', 'stale'));
    expect(result.errors.join('\n')).toMatch(stale('gone\\.md', 'orphaned'));
    expect(result.out).toEqual(['doc-pages: 3 problems']);
    expect(snapshot(root)).toEqual(before);
  });

  it('[DP-11] check mode accepts current pages', () => {
    packageOf('alpha', ALPHA);
    generate('alpha');
    const result = run('--check', '--package', 'alpha');
    expect(result).toEqual({ code: 0, out: ['doc-pages: 0 problems'], errors: [] });
  });

  it('[DP-12] a package that exports nothing gets no docs folder and no error', () => {
    packageOf('alpha', 'export {};\n');
    generate('alpha');
    expect(existsSync(at('packages/alpha/docs'))).toBe(false);
    expect(run('--check', '--package', 'alpha').code).toBe(0);
  });

  it('[DP-12] a package without a main entry, or with an unreadable one, fails and is named', () => {
    manifestOf('beta', {});
    manifestOf('gamma', { exports: { '.': './src/missing.ts' } });
    for (const folder of ['beta', 'gamma']) {
      const result = run('--package', folder);
      expect(result.code, folder).toBe(1);
      expect(result.errors.join('\n'), folder).toContain(folder);
      expect(existsSync(at(`packages/${folder}/docs`)), folder).toBe(false);
    }
  });

  it('[DP-13] a bad command line exits with the usage line and writes nothing', () => {
    packageOf('alpha', ALPHA);
    const before = agedSnapshot(root);
    for (const args of [
      [],
      ['--bogus'],
      ['--check', '--bogus'],
      ['--package'],
      ['--package', 'nope'],
    ]) {
      const result = run(...args);
      expect(result.code, args.join(' ')).toBe(2);
      expect(result.errors.join('\n'), args.join(' ')).toMatch(/usage/i);
    }
    expect(snapshot(root)).toEqual(before);
  });

  it('[DP-13] check mode without a package looks only at packages that have a docs folder', () => {
    packageOf('alpha', ALPHA);
    packageOf('beta', BETA);
    generate('alpha');
    expect(run('--check')).toEqual({ code: 0, out: ['doc-pages: 0 problems'], errors: [] });
    expect(existsSync(at('packages/beta/docs'))).toBe(false);
  });

  it('[DP-16] writing and checking leave the manifest and every file outside docs alone', () => {
    packageOf('alpha', ALPHA, { files: ['dist'] });
    write('packages/alpha/README.md', '# alpha\n');
    const outsideDocs = (): Tree =>
      Object.fromEntries(
        Object.entries(snapshot(root)).filter(([file]) => !file.startsWith('packages/alpha/docs')),
      );
    age(root);
    const before = outsideDocs();
    generate('alpha');
    expect(run('--check', '--package', 'alpha').code).toBe(0);
    expect(outsideDocs()).toEqual(before);
  });

  it('[DP-19] a failing package stops the writes of every requested package', () => {
    packageOf('alpha', ONE_NAME);
    packageOf('beta', BETA);
    generate('alpha', 'beta');
    sourceOf('alpha', "export const add = 'one';\n");
    sourceOf('beta', BETA_STALE);
    const failures: readonly (readonly [string, () => void])[] = [
      [
        'no main entry',
        () => {
          manifestOf('beta', {});
        },
      ],
      [
        'a page owned by another export',
        () => {
          packageOf('beta', BETA_STALE);
          write('packages/beta/docs/one.md', decoyOf('another'));
        },
      ],
    ];
    for (const [label, arrange] of failures) {
      arrange();
      const before = agedSnapshot(root);
      const problems = generatePages(root, ['alpha', 'beta']);
      expect(problems.map((problem) => problem.message).join('\n'), label).toContain('beta');
      const result = run('--package', 'alpha', '--package', 'beta');
      expect(result.code, label).toBe(1);
      expect(result.errors.join('\n'), label).toContain('beta');
      expect(snapshot(root), label).toEqual(before);
    }
    write('packages/beta/docs/one.md', decoyOf('one'));
    generate('alpha', 'beta');
    expect(read('packages/alpha/docs/add.md')).toContain('"one"');
    expect(read('packages/beta/docs/one.md')).toContain('"one"');
  });

  it('[DP-20] a name that cannot be a file name stops every package and is named', () => {
    packageOf('alpha', ONE_NAME);
    packageOf('beta', BETA);
    generate('alpha', 'beta');
    sourceOf('beta', BETA_STALE);
    for (const name of ['status/ready', 'con']) {
      sourceOf(
        'alpha',
        `export const add = 'one';\nconst hidden = 1;\nexport { hidden as '${name}' };\n`,
      );
      const before = agedSnapshot(root);
      for (const mode of [[], ['--check']]) {
        const result = run(...mode, '--package', 'alpha', '--package', 'beta');
        expect(result.code, name).toBe(1);
        expect(result.errors.join('\n'), name).toContain(
          `alpha: export ${name} has no page: its name is not a plain identifier (letters, digits, _ and $) or is a reserved file name`,
        );
        expect(snapshot(root), name).toEqual(before);
      }
    }
  });

  it('[DP-20] a package option that is not a listed folder name is a bad command line', () => {
    packageOf('alpha', ALPHA);
    const before = agedSnapshot(root);
    for (const folder of ['../outside', 'packages/alpha', 'unlisted']) {
      const result = run('--package', folder);
      expect(result.code, folder).toBe(2);
      expect(result.errors.join('\n'), folder).toMatch(/usage/i);
    }
    expect(snapshot(root)).toEqual(before);
  });

  for (const shape of LINK_CASES) {
    it(`[DP-21] ${shape.title} is refused and nothing changes`, () => {
      linkedFixture();
      shape.arrange();
      expectRefused(shape.line, ['--package', 'alpha', '--package', 'beta']);
      shape.repair();
      const beyond = agedSnapshot(outside);
      generate('alpha', 'beta');
      expect(read('packages/alpha/docs/add.md')).toContain('"one"');
      expect(read('packages/beta/docs/one.md')).toContain('"one"');
      expect(pagesOf('beta')).toEqual(['one.md']);
      expect(snapshot(outside)).toEqual(beyond);
    });
  }

  it('[DP-21] check mode refuses a linked docs folder and a linked page too', () => {
    for (const shape of [DOCS_LINK, PAGE_LINK]) {
      rmSync(at('packages'), { recursive: true, force: true });
      linkedFixture();
      shape.arrange();
      expectRefused(shape.line, ['--check', '--package', 'alpha', '--package', 'beta']);
    }
  });

  it('[DP-21] a real docs folder with regular pages passes', () => {
    packageOf('alpha', LINKED);
    generate('alpha');
    expect(run('--check', '--package', 'alpha')).toEqual({
      code: 0,
      out: ['doc-pages: 0 problems'],
      errors: [],
    });
  });

  it('[DP-27] the kernel gets a page only for a name that no other package page covers', () => {
    sharedFixture();
    const others = ['packages/core', 'packages/test'].map((folder) => at(folder));
    const before = others.map((folder) => agedSnapshot(folder));
    generate('kernel');
    expect(pagesOf('kernel')).toEqual(['not-implemented.md']);
    expect(others.map((folder) => snapshot(folder))).toEqual(before);
  });

  for (const { shared, source, kept } of CLOCK_CASES) {
    it(`[DP-28] ${kept} keeps its kernel page when another package documents only ${shared}`, () => {
      sharedFixture();
      sourceOf('test', source);
      generate('test');
      generate('kernel');
      expect(pagesOf('kernel')).toEqual(['fake-clock.md', 'not-implemented.md']);
      const page = read('packages/kernel/docs/fake-clock.md');
      expect(page.startsWith(`# ${kept}\n`)).toBe(true);
      expect(page).not.toContain(shared);
    });
  }

  it('[DP-29] check and write agree on the kernel pages, also on a second run', () => {
    sharedFixture();
    const missing = [kernelLine('not-implemented.md', 'missing')];
    expect(run('--check', '--package', 'kernel').errors).toEqual(missing);
    generate('kernel');
    const before = agedSnapshot(root);
    expect(run('--check', '--package', 'kernel').errors).toEqual([]);
    generate('kernel');
    expect(snapshot(root)).toEqual(before);
    unlinkSync(at('packages/kernel/docs/not-implemented.md'));
    expect(run('--check', '--package', 'kernel').errors).toEqual(missing);
  });

  for (const { title, text } of NAMELESS_PAGES) {
    it(`[DP-30] a page of another package with ${title} stops the kernel run`, () => {
      sharedFixture();
      write('packages/core/docs/op.md', text);
      const before = agedSnapshot(root);
      for (const mode of [[], ['--check']]) {
        const result = run(...mode, '--package', 'kernel');
        expect(result.code).toBe(1);
        expect(result.errors).toEqual([NAMELESS_LINE]);
        expect(snapshot(root)).toEqual(before);
      }
    });
  }

  it('[DP-31] [regression] two other packages keep a page each for the same name', () => {
    packageOf('core', ONE_NAME);
    packageOf('test', ONE_NAME);
    generate('core', 'test');
    expect(pagesOf('core')).toEqual(['add.md']);
    expect(pagesOf('test')).toEqual(['add.md']);
    expect(run('--check').errors).toEqual([]);
  });

  it('[DP-32] the kernel pages follow the names that the other packages document', () => {
    sharedFixture();
    sourceOf('kernel', `${OP_NAME}${KERNEL_ONLY}export const fresh = 2;\n`);
    generate('kernel');
    expect(pagesOf('kernel')).toEqual(['fresh.md', 'not-implemented.md']);
    sourceOf('core', `${OP_NAME}${KERNEL_ONLY}`);
    generate('core');
    const orphaned = [kernelLine('not-implemented.md', 'orphaned')];
    expect(run('--check', '--package', 'kernel').errors).toEqual(orphaned);
    generate('kernel');
    expect(pagesOf('kernel')).toEqual(['fresh.md']);
  });

  it('[DP-34] a page with one export name and a broken heading covers that name', () => {
    sharedFixture();
    write('packages/core/docs/op.md', '# op\r\n\r\n## ` `\r\n\r\n## `op`\r\n\r\n## Examples\r\n');
    generate('kernel');
    expect(pagesOf('kernel')).toEqual(['not-implemented.md']);
  });
});
