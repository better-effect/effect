import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const MIGRATION = path.join(REPOSITORY_ROOT, 'docs/migration');
const PAGE = 'command-airlock.md';
const GUIDE = 'effect-to-better-effect.md';
const TERMS = Object.freeze([
  'airlocks/process.ts',
  'use(exec(file, args))',
  'shell',
  'stdout',
  'stderr',
  'CommandFailed',
  'file',
  'exitCode',
  'cause',
  'abort',
  'close',
  'maxBuffer',
]);

describe('the command recipe airlocks/process.ts page', () => {
  it('[R10-08] the guide links to the command page and the page states its contract', async () => {
    const pages = await readdir(MIGRATION);
    expect(pages.filter((name) => name === PAGE)).toStrictEqual([PAGE]);
    const guide = await readFile(path.join(MIGRATION, GUIDE), 'utf8');
    expect(guide).toMatch(/\]\((?:\.\/)?command-airlock\.md[)#]/u);
    const page = await readFile(path.join(MIGRATION, PAGE), 'utf8');
    const prose = page.replaceAll(/\s+/gu, ' ');
    expect(TERMS.filter((term) => !prose.includes(term))).toStrictEqual([]);
  });
});
