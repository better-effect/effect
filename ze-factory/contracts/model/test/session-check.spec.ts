import { describe, expect, it } from '@rstest/core';
import {
  SESSION_CHECK_VERDICTS,
  sessionCheckFiles,
  sessionCheckNumber,
  sessionCheckOfText,
  sessionCheckOfWords,
  sessionCheckResultOf,
} from '../src/session-check.ts';

const HOSTILE: readonly string[] = [
  '',
  ' ',
  '-x',
  '--fix',
  'cache --fix',
  'cache:test',
  'cache;pnpm test',
  'cache&&id',
  'cache|id',
  'cache`id`',
  '$(id)',
  '$HOME',
  '../cache',
  '/etc/passwd',
  'packages/cache',
  'cache\n',
  'cache\0',
  'cache*',
  "cache'",
  'cache"',
  'A=1',
  'Cache',
  'a'.repeat(101),
];

describe('session check protocol: unit tests generated from this BDD description: Given the words of the client or the text of a request file, When they are read, Then only typecheck and lint with one Nx project name and changed-lint alone are an ask (SCP-01), and every other target (SCP-02), every project that holds an option, a path, a second target, a shell sign, a line break or an assignment (SCP-03), every extra word or field, such as env, cwd or args (SCP-04), and every text that is no object (SCP-05) is refused; a request file name gives its number and no other name does (SCP-06), and a result file is read back only when it has a known verdict (SCP-07)', () => {
  it('[SCP-01] the three checks are an ask, as words and as text (valid)', () => {
    for (const ask of [
      { target: 'typecheck', project: 'kernel' },
      { target: 'lint', project: 'zf-heavy-queue' },
      { target: 'changed-lint' },
    ]) {
      const wanted = { kind: 'ask', ask };
      expect(sessionCheckOfWords(Object.values(ask))).toStrictEqual(wanted);
      expect(sessionCheckOfText(JSON.stringify(ask))).toStrictEqual(wanted);
    }
  });

  it('[SCP-02] a target that is not one of the three is refused (invalid)', () => {
    for (const target of ['test', 'build', 'Lint', 'lint ', '--fix', 'lint:fix', '', 3, null, []]) {
      expect(sessionCheckOfText(JSON.stringify({ target, project: 'cache' })).kind).toBe('refused');
    }
    expect(sessionCheckOfWords([]).kind).toBe('refused');
    expect(sessionCheckOfWords(['test', 'cache']).kind).toBe('refused');
  });

  it('[SCP-03] a project that is more than a plain name is refused (invalid)', () => {
    for (const project of HOSTILE) {
      for (const target of ['typecheck', 'lint']) {
        expect(sessionCheckOfWords([target, project]).kind).toBe('refused');
        expect(sessionCheckOfText(JSON.stringify({ target, project })).kind).toBe('refused');
      }
    }
    expect(sessionCheckOfWords(['lint']).kind).toBe('refused');
    expect(sessionCheckOfText('{"target":"lint","project":["cache"]}').kind).toBe('refused');
  });

  it('[SCP-04] an extra word or field is refused, and changed-lint takes no project (invalid)', () => {
    expect(sessionCheckOfWords(['lint', 'cache', '--fix']).kind).toBe('refused');
    expect(sessionCheckOfWords(['changed-lint', '--fix']).kind).toBe('refused');
    for (const extra of [
      { env: { NODE_OPTIONS: '--require=/x.js' } },
      { cwd: '/etc' },
      { args: ['--fix'] },
      { tree: '/other' },
      { ['__proto__x']: 1 },
    ]) {
      const text = JSON.stringify({ target: 'lint', project: 'cache', ...extra });
      expect(sessionCheckOfText(text).kind).toBe('refused');
    }
  });

  it('[SCP-05] a text that is no object is refused (exceptional)', () => {
    for (const text of ['', '{', 'null', '[]', '"lint"', '3']) {
      expect(sessionCheckOfText(text).kind).toBe('refused');
    }
  });

  it('[SCP-06] a request file name gives its number back, and another name gives none (valid, invalid)', () => {
    expect(sessionCheckNumber(sessionCheckFiles(1).request)).toBe(1);
    expect(sessionCheckNumber(sessionCheckFiles(12).request)).toBe(12);
    for (const name of [
      'session-check-0.request.json',
      'session-check-01.request.json',
      'session-check-100.request.json',
      'session-check-1.request.json.tmp-5',
      'x/session-check-1.request.json',
      sessionCheckFiles(1).result,
    ]) {
      expect(sessionCheckNumber(name)).toBeUndefined();
    }
  });

  it('[SCP-07] a result is read back with a known verdict only (valid, invalid, exceptional)', () => {
    for (const verdict of SESSION_CHECK_VERDICTS) {
      const result = { check: 1, verdict, text: 't', log: null };
      expect(sessionCheckResultOf(JSON.stringify(result))).toStrictEqual(result);
    }
    expect(sessionCheckResultOf('{"check":1,"verdict":"done","text":"t"}')).toBeUndefined();
    expect(sessionCheckResultOf('{"check":"1","verdict":"pass","text":"t"}')).toBeUndefined();
    expect(sessionCheckResultOf('{')).toBeUndefined();
  });
});
