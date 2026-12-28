import { describe, expect, it } from '@rstest/core';
import {
  isProcessPath,
  isTaskPage,
  jobPageKind,
  processLayoutOf,
  processPathsIn,
  processRoots,
} from '../src/index.ts';

const OLD = Object.freeze({ folder: 'handbook', entry: 'GUIDE.md' });
const LAYOUT = Object.freeze({ ...OLD, jobs: 'work/jobs' });

describe('process layout: unit tests generated from this BDD description: Given the process folder, the entry and the folder of the job packages, When a reader asks for a path, Then a file in the docs folder of a job package counts as a process page of its kind, and each other file of the package does not', () => {
  it('[PLY-01] the layout comes from the three keys of the config, and with no folder of the jobs it has two fields (valid)', () => {
    const config = { processFolder: 'handbook', processEntry: 'GUIDE.md' };
    expect(processLayoutOf(config)).toStrictEqual(OLD);
    expect(processLayoutOf({ ...config, jobsFolder: 'work/jobs' })).toStrictEqual(LAYOUT);
  });

  it('[PLY-02] the kind of a job page comes from its place in the docs folder, and a file in another folder of it is loose (valid, invalid)', () => {
    const kinds = Object.fromEntries(
      ['task.md', 'find.md', 'knowledge/signs.md', 'steps/find.md', 'knowledge/a/b.md'].map(
        (file) => [file, jobPageKind(`work/jobs/heal/docs/${file}`, LAYOUT)],
      ),
    );
    expect(kinds).toStrictEqual({
      'task.md': 'task',
      'find.md': 'responsibility',
      'knowledge/signs.md': 'knowledge',
      'steps/find.md': 'loose',
      'knowledge/a/b.md': 'loose',
    });
  });

  it('[PLY-03] the entry, the process folder and the docs of each job are process paths, also when a link takes the place of a folder (valid)', () => {
    for (const file of [
      'GUIDE.md',
      'handbook/tasks/run.md',
      'handbook/x.json',
      'handbook',
      'work/jobs/heal/docs/task.md',
      'work/jobs/heal/docs/picture.svg',
      'work/jobs/heal/docs',
    ]) {
      expect([file, isProcessPath(file, LAYOUT)]).toStrictEqual([file, true]);
    }
  });

  it('[PLY-04] the code of a job, the docs of another folder and a name with the same start are no process paths (near miss)', () => {
    for (const file of [
      'work/jobs/heal/src/job.ts',
      'work/jobs/heal/src/docs/task.md',
      'work/jobs/heal/docs.md',
      'work/jobs/docs/task.md',
      'work/jobs/README.md',
      'work/jobs2/heal/docs/task.md',
      'work/jobs-old/docs/task.md',
      'work/docs/runner/jobs.md',
      'docs/work/jobs/heal/docs/task.md',
      'handbook2/tasks/run.md',
      'docs/GUIDE.md',
      '',
    ]) {
      expect([file, isProcessPath(file, LAYOUT)]).toStrictEqual([file, false]);
    }
  });

  it('[PLY-05] with no folder of the jobs, the docs of a package are no process path (valid)', () => {
    expect(isProcessPath('work/jobs/heal/docs/task.md', OLD)).toBe(false);
    expect(isTaskPage('work/jobs/heal/docs/task.md', OLD)).toBe(false);
    expect(isTaskPage('work/jobs/heal/docs/task.md', LAYOUT)).toBe(true);
    expect(isTaskPage('work/jobs/heal/docs/find.md', LAYOUT)).toBe(false);
    expect(isTaskPage('handbook/tasks/run.md', LAYOUT)).toBe(true);
  });

  it('[PLY-06] the roots are the places where a process path can stand, and the check of the path leaves out the code of a job (valid, near miss)', () => {
    expect(processRoots(OLD)).toStrictEqual(['GUIDE.md', 'handbook']);
    expect(processRoots(LAYOUT)).toStrictEqual(['GUIDE.md', 'handbook', 'work/jobs']);
    const changed = ['work/jobs/heal/src/job.ts', 'work/jobs/heal/docs/task.md', 'GUIDE.md'];
    expect(changed.filter((file) => isProcessPath(file, LAYOUT))).toStrictEqual([
      'work/jobs/heal/docs/task.md',
      'GUIDE.md',
    ]);
  });

  it('[PLY-07] a session that reads a job page has read a process file, and the code beside it is none (valid, near miss)', () => {
    const page = 'work/jobs/heal/docs/knowledge/signs.md';
    const text = `cat ./${page} /repo/work/jobs/heal/docs/task.md work/jobs/heal/notes.md x/${page}`;
    expect(processPathsIn(text, LAYOUT)).toStrictEqual([page, 'work/jobs/heal/docs/task.md']);
    expect(processPathsIn(text, OLD)).toStrictEqual([]);
  });

  it('[PLY-08] an unclear path that can name a process page is a process path, and a clear code path is none (valid, near miss)', () => {
    for (const [file, expected] of [
      ['work/jobs/heal/src/../docs/task.md', true],
      ['work\\jobs\\heal\\docs\\task.md', true],
      ['work/jobs/heal/Docs/task.md', true],
      ['Handbook/tasks/run.md', true],
      ['guide.md', true],
      ['"handbook/a\\tb.md"', true],
      ['"work/jobs/heal/src/a\\tb.ts"', true],
      ['./work/jobs/heal/src/job.ts', false],
      ['work/jobs/heal/src/Docs.ts', false],
    ] as const) {
      expect([file, isProcessPath(file, LAYOUT)]).toStrictEqual([file, expected]);
    }
  });
});
