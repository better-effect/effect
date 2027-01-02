import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  checkReleaseRecord,
  majorChangesets,
  RECORD_RESULTS,
} from '../../../packages/tools/release-version/src/index.ts';
import { flagValue, nxRunArgs } from '../../../packages/tools/repo-checks/src/index.ts';
import {
  REPO_ROOT,
  DEPS,
  RUN,
  PRESETS,
  SCAFFOLD,
  OLD,
  NEXT,
  json,
  changeset,
  write,
  read,
  makeTree,
  snapshot,
  literalSites,
  NESTED_MANIFEST,
  NESTED_CHANGELOG,
  NESTED_NAME,
  nestedManifest,
  nestedTool,
  releaseTree,
  consume,
  caughtFrom,
  errorOf,
  stepValue,
  raise,
  removeTempDirs,
  TREE_ARGS,
  releaseOf,
  packageManifest,
  readObject,
} from './support/release-versions-tree.ts';
import type { Files } from './support/release-versions-tree.ts';

const TOOL = 'packages/tools/release-version';
const SCRIPT = `${TOOL}/src/main.ts`;
const USAGE = 'usage: pnpm release:version';
const MAJOR_FILE = '.changeset/big-owl.md';
const PAST = new Date('2000-01-02T03:04:05Z');
const READ_ONLY = 0o444;
const COMMAND_TIMEOUT_MS = 30_000;
const QUIET_LOADER = '--disable-warning=ExperimentalWarning';

afterAll(removeTempDirs);

function scriptCopy(): string {
  const root = makeTree({ 'package.json': json({ type: 'module' }) });
  const tool = path.join(REPO_ROOT, TOOL);
  mkdirSync(path.join(root, TOOL), { recursive: true });
  cpSync(path.join(tool, 'src'), path.join(root, TOOL, 'src'), { recursive: true });
  copyFileSync(path.join(tool, 'package.json'), path.join(root, TOOL, 'package.json'));
  symlinkSync(path.join(tool, 'node_modules'), path.join(root, TOOL, 'node_modules'), 'dir');
  return root;
}

function runNode(root: string, args: readonly string[], input = '') {
  return spawnSync(process.execPath, args, {
    cwd: root,
    input,
    encoding: 'utf8',
    timeout: COMMAND_TIMEOUT_MS,
  });
}

describe('release-versions: bump forms', () => {
  const indented: readonly (readonly [string, string])[] = [
    ['bare', '  major'],
    ['in double quotes', '  "major"'],
    ['in single quotes', "  'major'"],
    ['after a comment line', '  # why\n  major'],
  ];
  for (const [label, bump] of indented) {
    it(`[RV-15] [regression] names a major written ${label} on an indented line`, () => {
      const bumps = `'@better-effect/wire':\n${bump}`;
      const root = makeTree({ [MAJOR_FILE]: changeset(bumps, 'Large.') });
      expect(stepValue(majorChangesets(root))).toStrictEqual([MAJOR_FILE]);
    });
  }

  const major = (bumps: string): string => changeset(bumps, 'Large.');
  const unjudged: readonly (readonly [string, string])[] = [
    ['a flow map', major("{'@better-effect/core': major}")],
    ['a block scalar', major("'@better-effect/core': |-\n  major")],
    [
      'an anchor with an alias',
      major("'@better-effect/core': &bump major\n'@better-effect/wire': *bump"),
    ],
    ['a tag', major("'@better-effect/core': !!str major")],
    ['an escape', major(String.raw`'@better-effect/core': "maj\x6Fr"`)],
    ['a question mark key', major("? '@better-effect/core'\n: major")],
    ['an indented map', major("  '@better-effect/core': major\n  '@better-effect/wire': major")],
    ['text before the first fence', `A note.\n${major("'@better-effect/core': major")}`],
    ['a missing opening fence', "'@better-effect/core': major\n---\n\nLarge.\n"],
  ];
  for (const [label, content] of unjudged) {
    it(`[RV-16] [regression] stops on ${label} and names the file`, () => {
      const root = makeTree({ [MAJOR_FILE]: content });
      expect(errorOf(() => majorChangesets(root))).toContain(MAJOR_FILE);
    });
  }

  it('[RV-17] [regression] reads an empty front matter as no release', () => {
    const root = makeTree({ [MAJOR_FILE]: '---\n---\n\nNothing to release.\n' });
    expect(stepValue(majorChangesets(root))).toStrictEqual([]);
  });
});

describe('release-versions: the restore', () => {
  it('[RV-18] [regression] does not write a path whose bytes did not change', async () => {
    const root = makeTree(releaseTree(OLD));
    const unchanged = path.join(root, DEPS);
    chmodSync(unchanged, READ_ONLY);
    utimesSync(unchanged, PAST, PAST);
    const before = snapshot(root);
    const failure = new Error('runner exploded');
    const caught = caughtFrom(
      await releaseOf(root, () => {
        consume(root, NEXT);
        raise(failure);
      }),
    );
    expect(caught).toBe(failure);
    expect(snapshot(root)).toStrictEqual(before);
    expect(statSync(unchanged).mtimeMs).toBe(PAST.getTime());
  });

  it('[RV-19] [regression] names a path it cannot restore and still restores the later ones', async () => {
    const root = makeTree(releaseTree(OLD));
    const failure = new Error('runner exploded');
    const caught = caughtFrom(
      await releaseOf(root, () => {
        rmSync(path.join(root, RUN));
        write(root, `${RUN}/occupied.txt`, 'a folder now\n');
        write(root, PRESETS, 'export const overwritten = 1;\n');
        write(root, SCAFFOLD, 'export const overwritten = 2;\n');
        raise(failure);
      }),
    );
    expect(caught).toBeInstanceOf(AggregateError);
    expect(caught instanceof Error ? caught.message : '').toContain(RUN);
    expect(caught instanceof Error ? caught.cause : undefined).toBe(failure);
    const sites = literalSites(OLD, OLD);
    expect(read(root, PRESETS)).toBe(sites[PRESETS]);
    expect(read(root, SCAFFOLD)).toBe(sites[SCAFFOLD]);
  });
});

describe('release-versions: the nested tool packages', () => {
  it('[RV-22] restores a private tool package byte for byte when the run fails', async () => {
    const root = makeTree(releaseTree(OLD, nestedTool(OLD)));
    const before = snapshot(root);
    const failure = new Error('runner exploded');
    const caught = caughtFrom(
      await releaseOf(root, (cwd) => {
        consume(cwd, NEXT);
        write(cwd, NESTED_MANIFEST, nestedManifest(NEXT));
        write(cwd, NESTED_CHANGELOG, `# ${NESTED_NAME}\n\n## ${NEXT}\n`);
        raise(failure);
      }),
    );
    expect(caught).toBe(failure);
    expect(snapshot(root)).toStrictEqual(before);
  });
});

describe('release-versions: how the script starts', () => {
  const imports = (root: string): string =>
    `await import(${JSON.stringify(pathToFileURL(path.join(root, SCRIPT)).href)});`;
  const starts: readonly (readonly [string, (root: string) => ReturnType<typeof runNode>])[] = [
    [
      'standard input',
      (root) => runNode(root, [QUIET_LOADER, '--input-type=module', '-'], imports(root)),
    ],
    [
      'eval mode with a missing path',
      (root) => {
        const missing = path.join(root, 'missing');
        return runNode(root, [QUIET_LOADER, '--input-type=module', '-e', imports(root), missing]);
      },
    ],
  ];
  for (const [label, start] of starts) {
    it(`[RV-20] [regression] runs nothing when imported from ${label}`, () => {
      const result = start(scriptCopy());
      expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toStrictEqual(
        {
          status: 0,
          stdout: '',
          stderr: '',
        },
      );
    });
  }

  it('[RV-21] [regression] reports an unknown argument by its own path and through a link', () => {
    const root = scriptCopy();
    symlinkSync(path.join(root, path.dirname(SCRIPT)), path.join(root, 'linked'), 'dir');
    for (const script of [SCRIPT, path.join('linked', path.basename(SCRIPT))]) {
      const result = runNode(root, [path.join(root, script), ...TREE_ARGS, '--nope']);
      expect({ script, status: result.status }).toStrictEqual({ script, status: 2 });
      expect(result.stderr).toContain(USAGE);
    }
  });
});

const TEMPLATE = 'docs/release/record-template.md';
const RECORDS = 'docs/release/records';
const MINOR = '0.1.0';
const RECORD = `${RECORDS}/${MINOR}.md`;
const SANDBOX_ROW = 'Akamai EdgeWorkers / Sandbox run (CK-04)';
const PROBE_ROW = 'Akamai EdgeWorkers / Deploy and probe';
const FILL_IN = ['Runtime version', 'Result', 'Evidence', 'Run by', 'Date'];
const FIRST_FILL_IN = 3;
const EMPTY_ROW = /^(\|[^|]+\|[^|]+\|)(?: +\|){5}$/gmu;
const NO_ROWS = { [TEMPLATE]: read(REPO_ROOT, TEMPLATE).replaceAll(EMPTY_ROW, '') };

function completeRecord(result = 'pass'): string {
  return read(REPO_ROOT, TEMPLATE)
    .replace('- Version:', `- Version: ${MINOR}`)
    .replace('- Candidate commit SHA:', '- Candidate commit SHA: 892117d3e7e5')
    .replace('- Date opened:', '- Date opened: 2026-12-26')
    .replaceAll(EMPTY_ROW, `$1 1.2.3 | ${result} | kind ok | owner | 2026-12-26 |`);
}

function rowName(line: string): string {
  const [, target = '', check = ''] = line.split('|');
  return `${target.trim()} / ${check.trim()}`;
}

function withCell(record: string, row: string, column: string, value: string): string {
  const at = FIRST_FILL_IN + FILL_IN.indexOf(column);
  const put = (line: string): string => line.split('|').with(at, ` ${value} `).join('|');
  const lines = record.split('\n');
  return lines.map((line) => (rowName(line) === row ? put(line) : line)).join('\n');
}

function withField(record: string, field: string, value: string): string {
  return record.replace(new RegExp(`^- ${field}: .*$`, 'mu'), `- ${field}: ${value}`.trimEnd());
}

function recordTree(version: string, record: string | null, overrides: Files = {}): string {
  return makeTree({
    'packages/core/package.json': packageManifest('core', version),
    [TEMPLATE]: read(REPO_ROOT, TEMPLATE),
    [`${RECORDS}/${version}.md`]: record,
    ...overrides,
  });
}

function recordAt(root: string) {
  return checkReleaseRecord({ root, groups: ['packages'], template: TEMPLATE, records: RECORDS });
}

function problemsOf(record: string): readonly string[] {
  return stepValue(recordAt(recordTree(MINOR, record))).problems;
}

function expectOnly(problems: readonly string[], name: string): void {
  expect(problems).not.toHaveLength(0);
  const others = problems.filter((text) => !text.startsWith(RECORD) || !text.includes(name));
  expect(others).toStrictEqual([]);
}

describe('release-versions: which release needs a record', () => {
  for (const version of [MINOR, '0.2.0', '0.10.0']) {
    it(`[RREC-01] names the expected path when ${version} has no record`, () => {
      const file = `${RECORDS}/${version}.md`;
      const problems = [`${file} is missing; copy ${TEMPLATE} to it and fill every cell`];
      const check = stepValue(recordAt(recordTree(version, null)));
      expect(check).toStrictEqual({ version, file, problems });
    });
  }

  for (const version of ['0.1.0-alpha.0', '0.2.0-alpha.3', '0.1.1']) {
    it(`[RREC-02] passes ${version} without a record`, () => {
      const check = stepValue(recordAt(recordTree(version, null)));
      expect(check).toStrictEqual({ version, file: undefined, problems: [] });
    });
  }

  for (const result of RECORD_RESULTS) {
    it(`[RREC-03] passes a complete record with the result ${result}`, () => {
      const check = stepValue(recordAt(recordTree(MINOR, completeRecord(result))));
      expect(check).toStrictEqual({ version: MINOR, file: RECORD, problems: [] });
    });
  }
});

describe('release-versions: what makes a record incomplete', () => {
  it('[RREC-04] names the row of an empty cell in each column to fill in', () => {
    for (const column of FILL_IN) {
      for (const row of [SANDBOX_ROW, PROBE_ROW]) {
        expectOnly(problemsOf(withCell(completeRecord(), row, column, '')), row);
      }
    }
  });

  it('[RREC-05] names the row of a result that is not one of the four words', () => {
    const record = withCell(completeRecord(), PROBE_ROW, 'Result', 'maybe');
    expectOnly(problemsOf(record), PROBE_ROW);
  });

  it('[RREC-06] names a row of the template that the record does not have', () => {
    for (const row of [SANDBOX_ROW, PROBE_ROW]) {
      const lines = completeRecord().split('\n');
      const record = lines.filter((line) => rowName(line) !== row).join('\n');
      expectOnly(problemsOf(record), row);
    }
  });

  it('[RREC-07] names a header field that is empty or holds the version of another release', () => {
    for (const field of ['Version', 'Candidate commit SHA', 'Date opened']) {
      expectOnly(problemsOf(withField(completeRecord(), field, '')), field);
    }
    expectOnly(problemsOf(withField(completeRecord(), 'Version', '0.2.0')), 'Version');
  });

  it('[RREC-08] keeps an escaped pipe of a pasted response in its cell', () => {
    const pasted = String.raw`kind ok \| value 42`;
    const record = withCell(completeRecord(), SANDBOX_ROW, 'Evidence', pasted);
    expect(problemsOf(record)).toStrictEqual([]);
    const unsigned = withCell(completeRecord(), SANDBOX_ROW, 'Date', '');
    expectOnly(problemsOf(withCell(unsigned, SANDBOX_ROW, 'Evidence', pasted)), SANDBOX_ROW);
  });

  it('[RREC-09] fails when the public packages have different versions', () => {
    const wire = { 'packages/wire/package.json': packageManifest('wire', '0.2.0') };
    const message = errorOf(() => recordAt(recordTree(MINOR, completeRecord(), wire)));
    expect(message).toContain(`@better-effect/core@${MINOR}`);
    expect(message).toContain('@better-effect/wire@0.2.0');
  });

  it('[RREC-09] fails when the template has no table row', () => {
    const root = recordTree(MINOR, completeRecord(), NO_ROWS);
    expect(errorOf(() => recordAt(root))).toContain(TEMPLATE);
  });
});

describe('release-versions: the record command', () => {
  const places = ['--template', TEMPLATE, '--records', RECORDS];
  const valid = ['--packages', 'packages', ...places];
  const runRecord = (root: string, args: readonly string[] = valid) =>
    runNode(root, [path.join(REPO_ROOT, TOOL, 'src/record-main.ts'), ...args]);

  it('[RREC-10] exits with 1 on a problem, 0 on a pass and 2 on a wrong argument', () => {
    const missing = runRecord(recordTree(MINOR, null));
    expect(missing.stderr).toContain(`${RECORD} is missing`);
    expect(missing.status).toBe(1);
    const failed = runRecord(recordTree(MINOR, completeRecord(), NO_ROWS));
    expect(failed.stderr).toContain(TEMPLATE);
    expect(failed.status).toBe(1);
    const root = recordTree(MINOR, completeRecord());
    for (const passing of [root, recordTree(OLD, null)]) {
      const passed = runRecord(passing);
      expect(passed.status).toBe(0);
      expect(passed.stdout.trim()).not.toBe('');
    }
    const twice = [...valid, '--records', RECORDS];
    const unknown = [...valid, '--nope', 'x'];
    const empty = [...valid.slice(0, -1), ''];
    for (const args of [[], places, twice, unknown, empty]) {
      const refused = runRecord(root, args);
      expect({ args, status: refused.status }).toStrictEqual({ args, status: 2 });
      expect(refused.stderr).toContain('--records');
    }
  });

  it('[RREC-11] the Nx target names the template and the records folder', () => {
    const project = readObject(REPO_ROOT, `${TOOL}/project.json`);
    expect(project).toHaveProperty(['targets', 'release-record']);
    const args = nxRunArgs(TOOL, 'release-record');
    expect(flagValue(args, '--template')).toBe(TEMPLATE);
    expect(flagValue(args, '--records')).toBe(RECORDS);
  });
});
