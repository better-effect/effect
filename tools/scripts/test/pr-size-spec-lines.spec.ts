import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { countAddedLines } from '../pr-size.ts';
import {
  BODY_LINES,
  PLAIN,
  REINDENTED,
  SHORT_SHA,
  WRAPPED,
  WRAP_FILES,
  added,
  claim,
  commit,
  expectFailure,
  expectPass,
  expectWarning,
  lines,
  removeTempDirs,
  repository,
  run,
} from './support/pr-size.ts';

afterEach(removeTempDirs);

describe('[pr-size] spec files are not counted', () => {
  const NOTICE = 'pr-size: .spec.ts files not counted:';

  function notice(count: number): string {
    return `${NOTICE} ${String(count)} added lines`;
  }

  it('[PS-23] a branch with most of its added lines in spec files passes on the rest', () => {
    const repo = repository();
    commit(repo, {
      'src/new.ts': lines(600, 'kept'),
      'src/a.spec.ts': lines(1000, 'first'),
      'test/b.spec.ts': lines(900, 'second'),
    });

    const outcome = run(repo);

    expectPass(outcome, 600);
    expect(outcome.output).toContain(notice(1900));
  });

  it('[PS-24] lines outside spec files still fail above the limit however many spec lines there are', () => {
    const repo = repository();
    commit(repo, { 'src/new.ts': lines(2001, 'kept'), 'src/big.spec.ts': lines(1500, 'spec') });

    const outcome = run(repo);

    expectFailure(outcome, 2001);
    expect(outcome.output).toContain(notice(1500));
  });

  it('[PS-24] lines outside spec files still warn above 1000 however many spec lines there are', () => {
    const repo = repository();
    commit(repo, { 'src/new.ts': lines(1001, 'kept'), 'src/big.spec.ts': lines(1500, 'spec') });

    expectWarning(run(repo), 1001);
  });

  it('[PS-25] [regression] only a path ending in .spec.ts is left out; other test paths count', () => {
    const repo = repository();
    commit(repo, {
      'test/util.ts': lines(500, 'util'),
      'src/typetest.ts': lines(500, 'types'),
      'fixtures/data.ts': lines(500, 'data'),
      'src/spec.ts': lines(500, 'bare'),
      'src/a.spec.tsx': lines(500, 'tsx'),
    });

    const outcome = run(repo);

    expectFailure(outcome, 2500);
    expect(outcome.output).not.toContain(NOTICE);
  });

  it('[PS-26] a rename into a spec file adds nothing and a rename out of one counts its edits', () => {
    const repo = repository({
      'src/a.ts': lines(2000, 'inward'),
      'src/b.spec.ts': lines(3000, 'outward'),
    });
    rmSync(path.join(repo.cwd, 'src/a.ts'));
    rmSync(path.join(repo.cwd, 'src/b.spec.ts'));
    commit(repo, {
      'src/a.spec.ts': `${lines(2000, 'inward')}${lines(1500, 'more')}`,
      'src/b.ts': `${lines(3000, 'outward')}${lines(100, 'extra')}`,
    });

    const outcome = run(repo);

    expectPass(outcome, 100);
    expect(outcome.output).toContain(notice(1500));
  });

  it('[PS-27] a generated path is in neither count, and the notice names only counted spec lines', () => {
    const repo = repository({ '.gitattributes': 'gen/** linguist-generated=true\n' });
    commit(repo, {
      'gen/big.ts': lines(2500, 'generated'),
      'gen/big.spec.ts': lines(400, 'generated-spec'),
      'src/new.ts': lines(500, 'kept'),
      'src/new.spec.ts': lines(700, 'spec'),
    });

    const outcome = run(repo);

    expectPass(outcome, 500);
    expect(outcome.output).toContain(notice(700));
  });

  it('[PS-28] the notice comes before the verdict line and is printed once', () => {
    const repo = repository();
    commit(repo, { 'src/new.ts': lines(3, 'kept'), 'src/new.spec.ts': lines(4, 'spec') });

    const printed = run(repo).stdout.split('\n');

    expect(printed.filter((line) => line.startsWith(NOTICE))).toStrictEqual([notice(4)]);
    expect(printed.indexOf(notice(4))).toBeLessThan(
      printed.findIndex((line) => line.startsWith('pr-size: 3 added lines')),
    );
  });

  it('[PS-28] [regression] no notice is printed when no spec lines were left out', () => {
    const outcome = run(added(5));

    expectPass(outcome, 5);
    expect(outcome.output).not.toContain('not counted');
  });

  it('[PS-29] a formatter-only claim credits the non-spec file only', () => {
    const repo = repository({ ...WRAP_FILES, 'src/f.spec.ts': PLAIN });
    commit(repo, { 'src/f.ts': WRAPPED, 'src/f.spec.ts': WRAPPED });
    const formatter = claim(repo, { 'src/f.ts': REINDENTED, 'src/f.spec.ts': REINDENTED });

    const outcome = run(repo);

    expect(outcome.output).toContain(
      `pr-size: Formatter-only commit ${formatter.slice(0, SHORT_SHA)}: ${String(BODY_LINES)} raw, 0 with -w`,
    );
    expect(outcome.output).toContain(
      `pr-size: Formatter-only credit applied: ${String(BODY_LINES)} lines`,
    );
    expect(outcome.output).toContain(notice(BODY_LINES + 3));
    expectPass(outcome, 3);
  });

  it('[PS-30] the numstat reader leaves out a spec path, also as the new path of a rename', () => {
    const numstat = [
      '4\t0\tsrc/a.spec.ts\u0000',
      '5\t0\tsrc/b.ts\u0000',
      '2\t1\t\u0000src/old.ts\u0000src/c.spec.ts\u0000',
      '1\t0\tsrc/d.spec.ts.bak\u0000',
      '3\t0\t\u0000src/e.spec.ts\u0000src/e.ts\u0000',
    ].join('');

    const counted = countAddedLines(numstat, new Set());

    expect([...counted]).toStrictEqual([
      ['src/b.ts', 5],
      ['src/d.spec.ts.bak', 1],
      ['src/e.ts', 3],
    ]);
  });
});
