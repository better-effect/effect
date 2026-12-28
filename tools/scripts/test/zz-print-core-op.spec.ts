import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { planPages } from '../doc-pages.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');

describe('print', () => {
  it('prints the core op page', () => {
    const writes = planPages(REPOSITORY, ['core']).flatMap((plan) => plan.writes);
    const page = writes.find((write) => write.file.endsWith('op.md'));
    expect(page?.text).toBe('');
  });
});
