import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  blankDirectives,
  findUnusedDirectives,
  parseDisableDirectives,
} from '../unused-disables.ts';
import type { LintReport } from '../unused-disables.ts';
import { main } from '../unused-disables-report.ts';
import type { DirectiveLinter, UnusedDisablesIo } from '../unused-disables-report.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const ENTRY = 'tools/scripts/check-unused-disables.ts';
const PROJECT_FILE = path.join(REPO_ROOT, 'tools/project.json');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const SPAWN_TIMEOUT_MS = 120_000;
const PREFIX = 'unused-disables:';
const CLEAN = 0;
const FINDINGS = 1;
const SETUP = 2;
const FILE = 'src/a.ts';

const report = (ruleId: string, line: number): LintReport => ({ ruleId, line });

const rulesOf = (text: string): readonly string[] =>
  findUnusedDirectives(text, []).map(({ rule }) => rule);

interface Fake {
  readonly io: UnusedDisablesIo;
  readonly engines: () => number;
  readonly closed: () => number;
  readonly linted: () => readonly string[];
}

function fakeIo(
  files: Readonly<Record<string, string>>,
  reports: Readonly<Record<string, readonly LintReport[]>> = {},
): Fake {
  let started = 0;
  let closed = 0;
  const linted: string[] = [];
  const linter: DirectiveLinter = {
    lintText: async (_text, filePath) => {
      linted.push(filePath);
      return Promise.resolve(reports[filePath] ?? []);
    },
    close: async () => {
      closed += 1;
      return Promise.resolve();
    },
  };
  const io: UnusedDisablesIo = {
    candidateFiles: async () => Promise.resolve(Object.keys(files)),
    readText: async (file) => Promise.resolve(files[file] ?? ''),
    startEngine: async () => {
      started += 1;
      return Promise.resolve(linter);
    },
  };
  return { io, engines: () => started, closed: () => closed, linted: () => linted };
}

const logged = (spy: ReturnType<typeof rs.spyOn>): readonly string[] =>
  spy.mock.calls.map((call) => String(call[0]));

let out: ReturnType<typeof rs.spyOn>;
let errors: ReturnType<typeof rs.spyOn>;

beforeEach(() => {
  out = rs.spyOn(console, 'log').mockImplementation(() => {});
  errors = rs.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  rs.restoreAllMocks();
});

describe('unused-disables directives', () => {
  it('[UD-01] a file-wide disable whose rule reports nothing is reported with file, line and rule', async () => {
    const text = '/* rslint-disable no-debugger */\nconst a = 1;\n';
    expect(findUnusedDirectives(text, [])).toStrictEqual([{ line: 1, rule: 'no-debugger' }]);
    const fake = fakeIo({ [FILE]: text });
    expect(await main([], fake.io)).toBe(FINDINGS);
    expect(logged(out)).toContain(`${FILE}:1: unused rslint-disable for no-debugger`);
  });

  it('[UD-02] a file-wide disable whose rule reports inside the file is used', () => {
    const text = '/* rslint-disable no-debugger */\nconst a = 1;\nconst b = 2;\ndebugger;\n';
    expect(findUnusedDirectives(text, [report('no-debugger', 4)])).toStrictEqual([]);
    expect(findUnusedDirectives(text, [report('other-rule', 4)])).toStrictEqual([
      { line: 1, rule: 'no-debugger' },
    ]);
  });

  it('[UD-03] a next-line disable is used by a report on the next line and unused by a report two lines below', () => {
    const text = '// rslint-disable-next-line r\nfirst();\nsecond();\nthird();\n';
    expect(findUnusedDirectives(text, [report('r', 2)])).toStrictEqual([]);
    expect(findUnusedDirectives(text, [report('r', 3)])).toStrictEqual([{ line: 1, rule: 'r' }]);
    expect(findUnusedDirectives(text, [report('r', 1)])).toStrictEqual([{ line: 1, rule: 'r' }]);
  });

  it('[UD-04] a same-line disable is used by a report on its own line', () => {
    const text = 'first(); // rslint-disable-line r\nsecond();\n';
    expect(findUnusedDirectives(text, [report('r', 1)])).toStrictEqual([]);
    expect(findUnusedDirectives(text, [report('r', 2)])).toStrictEqual([{ line: 1, rule: 'r' }]);
  });

  it('[UD-05] a directive with two rules reports only the idle rule', () => {
    const text = '/* rslint-disable busy idle */\nfirst();\n';
    expect(findUnusedDirectives(text, [report('busy', 2)])).toStrictEqual([
      { line: 1, rule: 'idle' },
    ]);
    expect(rulesOf(text).toSorted()).toStrictEqual(['busy', 'idle']);
  });

  it('[UD-06] a directive with no rule is used when any rule reports in its lines', () => {
    const text = '/* rslint-disable */\nfirst();\n';
    expect(findUnusedDirectives(text, [report('any-rule', 2)])).toStrictEqual([]);
    expect(findUnusedDirectives(text, [])).toHaveLength(1);
    const nextLine = '// rslint-disable-next-line\nfirst();\nsecond();\n';
    expect(findUnusedDirectives(nextLine, [report('any-rule', 3)])).toHaveLength(1);
  });

  it('[UD-07] a report after a matching enable does not use the disable', () => {
    const text = '/* rslint-disable r */\nfirst();\n/* rslint-enable r */\nsecond();\n';
    expect(findUnusedDirectives(text, [report('r', 4)])).toStrictEqual([{ line: 1, rule: 'r' }]);
    expect(findUnusedDirectives(text, [report('r', 2)])).toStrictEqual([]);
  });

  it('[UD-16] [regression] a disable with no rule ends for a rule at the enable that names it, and not at an enable of another rule', () => {
    const text = '/* rslint-disable */\nfirst();\n/* rslint-enable r */\nsecond();\n';
    expect(findUnusedDirectives(text, [report('r', 4)])).toStrictEqual([
      { line: 1, rule: 'all rules' },
    ]);
    expect(findUnusedDirectives(text, [report('r', 2)])).toStrictEqual([]);
    expect(findUnusedDirectives(text, [report('other', 4)])).toStrictEqual([]);
  });

  it('[UD-08] text that looks like a directive inside a string or a template is ignored', () => {
    const text = [
      'const a = "// rslint-disable no-debugger";',
      'const b = `/* rslint-disable-next-line r */`;',
      "const c = '// rslint-disable-line r';",
      '',
    ].join('\n');
    expect(parseDisableDirectives(text)).toStrictEqual([]);
    expect(findUnusedDirectives(text, [])).toStrictEqual([]);
    expect(blankDirectives(text)).toBe(text);
  });

  it('[UD-09] words after the reason separator are not rule names', () => {
    const text =
      '// rslint-disable-next-line first second -- because of the legacy parser\nrun();\n';
    const [directive] = parseDisableDirectives(text);
    expect(directive?.kind).toBe('disable-next-line');
    expect(directive?.rules).toStrictEqual(['first', 'second']);
    expect(rulesOf(text).toSorted()).toStrictEqual(['first', 'second']);
  });

  it('[UD-15] a directive is parsed with its kind, rules and lines and blanked without moving a line', () => {
    const text =
      'a();\n/* rslint-disable\n  r */\nb(); // rslint-disable-line s\n// rslint-enable r\n';
    expect(parseDisableDirectives(text)).toStrictEqual([
      { kind: 'disable', rules: ['r'], line: 2, endLine: 3 },
      { kind: 'disable-line', rules: ['s'], line: 4, endLine: 4 },
      { kind: 'enable', rules: ['r'], line: 5, endLine: 5 },
    ]);
    const blanked = blankDirectives(text);
    expect(blanked).not.toContain('rslint-');
    expect(blanked.split('\n')).toHaveLength(text.split('\n').length);
    expect(blanked.split('\n').map((line) => line.length)).toStrictEqual(
      text.split('\n').map((line) => line.length),
    );
    expect(parseDisableDirectives('const a = 1;\n')).toStrictEqual([]);
  });
});

describe('unused-disables run', () => {
  it('[UD-10] a repo without any directive never starts the engine and exits 0', async () => {
    const fake = fakeIo({});
    expect(await main([], fake.io)).toBe(CLEAN);
    expect(fake.engines()).toBe(0);
    expect(errors).not.toHaveBeenCalled();
    expect(logged(out).every((line) => line.startsWith(PREFIX))).toBe(true);
  });

  it('[UD-11] a linter that rejects ends the run with exit 2 and a setup line, never 0', async () => {
    const files = { [FILE]: '/* rslint-disable r */\nfirst();\n' };
    const base = fakeIo(files);
    const brokenStart: UnusedDisablesIo = {
      ...base.io,
      startEngine: async () => Promise.reject(new Error('engine did not start')),
    };
    expect(await main([], brokenStart)).toBe(SETUP);
    const [line, ...rest] = logged(errors);
    expect(rest).toStrictEqual([]);
    expect(line?.startsWith(PREFIX)).toBe(true);
    expect(line).toContain('engine did not start');

    errors.mockClear();
    let closed = 0;
    const brokenLint: UnusedDisablesIo = {
      ...base.io,
      startEngine: async () =>
        Promise.resolve({
          lintText: async () => Promise.reject(new Error('lint exploded')),
          close: async () => {
            closed += 1;
            return Promise.resolve();
          },
        }),
    };
    expect(await main([], brokenLint)).toBe(SETUP);
    expect(logged(errors)).toHaveLength(1);
    expect(logged(errors)[0]).toContain('lint exploded');
    expect(closed).toBe(1);

    errors.mockClear();
    const brokenList: UnusedDisablesIo = {
      ...base.io,
      candidateFiles: async () => Promise.reject(new Error('git grep failed')),
    };
    expect(await main([], brokenList)).toBe(SETUP);
    expect(logged(errors)[0]).toContain('git grep failed');
  });

  it('[UD-12] the committed repo has no unused directive', () => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [SOURCE_CONDITION, ENTRY], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
    });
    expect({ status, stderr }).toStrictEqual({ status: CLEAN, stderr: '' });
    expect(stdout).toContain(`${PREFIX} `);
    expect(stdout).toContain(' 0 findings');
  });

  it('[UD-13] the tools lint target runs the check and its command does not contain rslint', () => {
    const project: unknown = JSON.parse(readFileSync(PROJECT_FILE, 'utf8'));
    const commands: unknown = Reflect.get(
      Object(
        Reflect.get(
          Object(Reflect.get(Object(Reflect.get(Object(project), 'targets')), 'lint')),
          'options',
        ),
      ),
      'commands',
    );
    const list = Array.isArray(commands) ? commands.map(String) : [];
    const ours = list.filter((command) => command.includes('check-unused-disables.ts'));
    expect(ours).toHaveLength(1);
    expect(ours[0]).not.toContain('rslint');
  });

  it('[UD-14] the exit codes are 0 clean, 1 findings, 2 setup', async () => {
    const used = fakeIo(
      { [FILE]: '/* rslint-disable r */\nfirst();\n' },
      { [FILE]: [report('r', 2)] },
    );
    expect(await main([], used.io)).toBe(CLEAN);
    expect(used.linted()).toStrictEqual([FILE]);
    expect(used.closed()).toBe(1);
    expect(logged(out)).toContain(`${PREFIX} 1 files, 0 findings`);

    const idle = fakeIo({ [FILE]: '// rslint-disable-next-line r\nfirst();\n' });
    expect(await main([], idle.io)).toBe(FINDINGS);
    expect(idle.closed()).toBe(1);
    expect(logged(out)).toContain(`${PREFIX} 1 files, 1 findings`);

    const failing: UnusedDisablesIo = {
      ...used.io,
      startEngine: async () => Promise.reject(new Error('no engine')),
    };
    expect(await main([], failing)).toBe(SETUP);
  });
});
