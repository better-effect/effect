import { existsSync, linkSync, mkdirSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from '@rstest/core';
import { generatePages } from '../../../../tools/scripts/doc-pages.ts';
import {
  age,
  agedSnapshot,
  ALPHA,
  at,
  decoyOf,
  expectRefused,
  generate,
  manifestOf,
  ONE_NAME,
  packageOf,
  pageFolders,
  pagesOf,
  read,
  run,
  snapshot,
  sourceOf,
  write,
} from './support/doc-pages-fixture.ts';
import type { Tree } from './support/doc-pages-fixture.ts';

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

const LINKED = 'export const add = 1;\nexport const op = 1;\n';
const LINKED_STALE = "export const add = 'one';\nexport const op = 'one';\n";
const BETA = 'export const one = 1;\nexport const two = 2;\n';
const BETA_STALE = "export const one = 'one';\n";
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

let root = '';
let outside = '';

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

describe('tools/doc-pages', () => {
  beforeEach(() => {
    ({ root, outside } = pageFolders());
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
});
