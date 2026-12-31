import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPOSITORY_ROOT } from '../../src/index.ts';

const GUIDE = path.join(REPOSITORY_ROOT, 'docs/migration/effect-to-better-effect.md');
const SECTION = /\n### rule-migrate-option\n([\s\S]*?)(?=\n#{1,6} )/;

describe('the migrate-option section of the migration guide', () => {
  it('[OG-26] says when a truthiness test in another file is seen', () => {
    const section = SECTION.exec(readFileSync(GUIDE, 'utf8'))?.[1] ?? '';
    expect(section).toContain(
      'A truthiness test in another file than the declaration is seen only while the types are still `Option`',
    );
  });
});
