import path from 'node:path';
import { describe, it } from '@rstest/core';
import { panic } from '@better-effect/core';
import { planPages } from '../doc-pages.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');

describe('throwaway', () => {
  it('[TMP-1] prints the doc pages of config', () => {
    const shown = planPages(ROOT, ['config']).flatMap((plan) => [
      ...plan.problems.map((problem) => `PROBLEM ${problem.message}`),
      ...plan.writes.map((write) => `=== FILE ${path.basename(write.file)}\n${write.text}=== END`),
    ]);
    panic(new Error(`\n${shown.join('\n')}\n`));
  });
});
