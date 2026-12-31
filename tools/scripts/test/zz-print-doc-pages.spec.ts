import path from 'node:path';
import { expect, it } from '@rstest/core';
import { planPages } from '../doc-pages.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');

it('prints the generated text of the stale pages', () => {
  const writes = planPages(REPOSITORY, ['core']).flatMap((plan) => plan.writes);
  const pages = writes.filter((write) => /\/(airlock-sync|sync-result)\.md$/u.test(write.file));
  expect(pages.map((write) => write.text)).toEqual([]);
});
