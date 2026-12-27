import { describe, expect, it } from '@rstest/core';
import { sampleResult } from '@better-effect/zf-testkit';
import { checkResult, decodeResult } from '../src/result.ts';
import type { ResultContext } from '../src/result.ts';
import { resultProblems } from '../src/result-schema.ts';
import {
  atProblem,
  MAX_RUN_SPECS,
  namesOfRound,
  pairNote,
  projectProblem,
  runRequestProblemsOf,
  runTargetProblems,
  runTestsProblems,
  specProblem,
  targetLogName,
  targetNamesText,
  targetProblem,
} from '../src/run-rules.ts';

const CONTEXT: ResultContext = {
  runId: 'r',
  state: 'red-review',
  issue: 3,
  vendor: 'claude',
  runDir: '/run',
  allowed: ['comment'],
  done: [],
  pickPosted: false,
  facts: new Map(),
};

describe('rules of the requests run-tests and run-target: unit tests generated from this BDD description: Given the paths, commits, targets and projects that a model names, When the rules and the intake check them, Then a relative spec path of a .spec.ts file passes (RRU-01), a path with .., an absolute path, an option word or another file type is refused (RRU-02), a commit of 7 to 40 hex characters passes and another word is refused (RRU-03), a target of the closed list, a test group and a project name pass and others are refused (RRU-04), more than 10 specs or none are refused with the allowed text (RRU-05), the intake refuses a result that holds such a request and names its place (RRU-06), the schema takes the two kinds and refuses an unknown field (RRU-07), the file names follow the round and the ordinal (RRU-08), a run-target takes a base and a patch, and an empty patch is refused (RRU-09), and a list of the config replaces the list of the code, also for one project only (RRU-10)', () => {
  it('[RRU-01] a relative path of a .spec.ts file passes (valid)', () => {
    for (const path of ['packages/kernel/test/a.spec.ts', 'a.spec.ts', '@x/y/t.spec.ts']) {
      expect(specProblem(path)).toBeUndefined();
    }
  });

  it('[RRU-02] .., an absolute path, a drive path, an option word, a dot folder and another file type are refused (invalid)', () => {
    for (const path of [
      '../a.spec.ts',
      'a/../b.spec.ts',
      '/a.spec.ts',
      'C:/a.spec.ts',
      '--help',
      '-x.spec.ts',
      '.worktrees/a.spec.ts',
      'a/b.ts',
      'a spec.ts',
      'a.spec.ts;ls',
    ]) {
      expect(specProblem(path)).toBeDefined();
    }
  });

  it('[RRU-03] a commit of 7 to 40 hex characters passes, a branch name, an option word and a short word are refused (valid, invalid)', () => {
    expect(atProblem('abcdef1')).toBeUndefined();
    expect(atProblem('a'.repeat(40))).toBeUndefined();
    for (const at of ['abc', 'main', '--all', 'ABCDEF1', 'a'.repeat(41)]) {
      expect(atProblem(at)).toBeDefined();
    }
  });

  it('[RRU-04] the listed targets, a test group and a lower case project name pass; e2e, a bare test- word, a name with a space or a colon are refused (valid, invalid)', () => {
    for (const target of ['test', 'typecheck', 'lint', 'build', 'changed-lint', 'test-docs']) {
      expect(targetProblem(target, 'kernel')).toBeUndefined();
    }
    for (const target of ['e2e', 'test-', 'test-Docs', 'test-a b', 'api-report-write']) {
      expect(targetProblem(target, 'kernel')).toBeDefined();
    }
    expect(projectProblem('zf-work-order')).toBeUndefined();
    for (const project of ['Bad', 'a b', 'a:b', '', '-x']) {
      expect(projectProblem(project)).toBeDefined();
    }
  });

  it('[RRU-05] none and more than the limit of specs are refused with the allowed text; an empty patch is refused (invalid, exceptional)', () => {
    expect(runTestsProblems({ specs: ['a.spec.ts'] })).toStrictEqual([]);
    const none = runTestsProblems({ specs: [] });
    expect(none[0]).toContain('no spec is named');
    expect(none[0]).toContain('`run-tests` names 1 to 10 spec paths');
    const many = runTestsProblems({
      specs: Array.from({ length: MAX_RUN_SPECS + 1 }, (_, at) => `${String(at)}.spec.ts`),
    });
    expect(many[0]).toContain('11 specs are named');
    expect(runTestsProblems({ specs: ['a.spec.ts'], patch: '' })[0]).toContain(
      'the patch is empty',
    );
    expect(runTestsProblems({ specs: ['a.spec.ts'], base: 'main' })).toStrictEqual([]);
    expect(runTestsProblems({ specs: ['a.spec.ts'], at: 'abcdef1', base: 'main' })[0]).toContain(
      'at and base go not together',
    );
    expect(runTargetProblems({ target: 'lint', project: 'kernel' })).toStrictEqual([]);
    expect(runTargetProblems({ target: 'e2e', project: 'Bad' })[0]).toContain(
      '`run-target` names one',
    );
  });

  it('[RRU-06] the intake names the request that is wrong and passes a good pair (valid, invalid)', () => {
    const bad = sampleResult({
      outcome: 'needs-input',
      effects: [],
      requests: [
        { kind: 'run-tests', specs: ['a.spec.ts'] },
        { kind: 'run-tests', specs: ['../a.spec.ts'] },
        { kind: 'run-target', target: 'lint', project: 'Bad' },
      ],
    });
    const paths = checkResult(bad, CONTEXT)
      .map((problem) => problem.path)
      .filter((path) => path.startsWith('/requests'));
    expect(paths).toStrictEqual(['/requests/1', '/requests/2']);
    expect(runRequestProblemsOf([{ kind: 'issue', number: 1 }])).toStrictEqual([]);
  });

  it('[RRU-07] the schema takes both kinds and refuses an unknown field and a wrong target (valid, invalid)', () => {
    const base = sampleResult({ outcome: 'needs-input', effects: [] });
    const good = {
      ...base,
      requests: [{ kind: 'run-tests', specs: ['a.spec.ts'], at: 'abcdef1' }],
    };
    expect(resultProblems(good)).toStrictEqual([]);
    const target = {
      ...base,
      requests: [{ kind: 'run-target', target: 'lint', project: 'kernel' }],
    };
    expect(resultProblems(target)).toStrictEqual([]);
    const extra = { ...base, requests: [{ kind: 'run-tests', specs: ['a.spec.ts'], shell: 'ls' }] };
    expect(resultProblems(extra).length).toBeGreaterThan(0);
    const wrong = { ...base, requests: [{ kind: 'run-target', target: 'E2E', project: 'kernel' }] };
    expect(resultProblems(wrong).length).toBeGreaterThan(0);
  });

  it('[RRU-08] the report and log names follow the round and the ordinal (valid)', () => {
    expect(namesOfRound(2)).toStrictEqual({ report: 'test-report-r2.md', prefix: 'r2-' });
    expect(namesOfRound(2, 3)).toStrictEqual({ report: 'test-report-r2-3.md', prefix: 'r2-3-' });
    expect(targetLogName(1, 2, 'kernel', 'lint')).toBe('target-runs/r1-2-kernel-lint.log');
  });

  it('[RRU-09] a run-target takes a base and a patch; an empty patch, an unknown base and an unlisted target are refused (valid, invalid)', () => {
    const withRequest = (request: object): object => ({
      ...sampleResult({ outcome: 'needs-input', effects: [] }),
      requests: [{ kind: 'run-target', target: 'test', project: 'lint', ...request }],
    });
    expect(resultProblems(withRequest({ base: 'origin/main', patch: 'diff' }))).toStrictEqual([]);
    expect(resultProblems(withRequest({ target: 'test-docs' }))).toStrictEqual([]);
    expect(resultProblems(withRequest({ base: 'main' })).length).toBeGreaterThan(0);
    expect(resultProblems(withRequest({ target: 'a b' })).length).toBeGreaterThan(0);
    const empty = runTargetProblems({ target: 'test', project: 'lint', patch: '' });
    expect(empty[0]).toContain('the patch is empty');
    expect(runTargetProblems({ target: 'test', project: 'lint', patch: 'diff' })).toStrictEqual([]);
  });

  it('[RRU-10] a list of the config replaces the list of the code, and an entry with a project allows that project only (valid, invalid, exceptional)', () => {
    const list = ['test', 'jscpd', 'tools-docs:run'];
    const ask = (target: string, project: string): readonly string[] =>
      runTargetProblems({ target, project }, list);
    expect(ask('jscpd', 'tools')).toStrictEqual([]);
    expect(ask('run', 'tools-docs')).toStrictEqual([]);
    expect(ask('test-docs', 'tools')).toStrictEqual([]);
    expect(ask('run', 'website')[0]).toContain('run: not one of test, jscpd, tools-docs:run');
    expect(ask('run', 'website')[0]).toContain('allows the target `b` of the project `a` only');
    expect(ask('lint', 'kernel')).toHaveLength(1);
    expect(ask('tools-docs:run', 'tools-docs')).toHaveLength(1);
    const requests = [{ kind: 'run-target', target: 'jscpd', project: 'tools' }];
    const asked = decodeResult({
      ...sampleResult({ outcome: 'needs-input', effects: [] }),
      requests,
    });
    expect(asked?.requests).toHaveLength(1);
    expect(runRequestProblemsOf(asked?.requests ?? [])).toHaveLength(1);
    expect(runRequestProblemsOf(asked?.requests ?? [], list)).toStrictEqual([]);
    expect(runTargetProblems({ target: 'jscpd', project: 'tools' }, [])).toHaveLength(1);
    expect(targetNamesText(list)).toBe(
      '`test`, `jscpd`, `tools-docs:run` or a test group `test-<name>`',
    );
    expect(pairNote(['test'])).toBe('');
  });
});
