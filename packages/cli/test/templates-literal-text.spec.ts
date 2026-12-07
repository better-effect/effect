import { describe, expect, it } from '@rstest/core';
import { TEMPLATES } from '../src/generate.ts';

const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;

describe('generated template text stays the same', () => {
  it('[TL-1793-1] [regression] the duration template generates the same text', () => {
    expect(TEMPLATES['src/migrated/duration.ts'].text(PACKAGES_STYLE)).toMatchSnapshot();
  });

  it('[TL-1793-2] [regression] the lambda template generates the same text', () => {
    expect(TEMPLATES['airlocks/lambda.ts'].text(PACKAGES_STYLE)).toMatchSnapshot();
  });

  it('[TL-1793-3] [regression] the main template generates the same text', () => {
    expect(TEMPLATES['airlocks/main.ts'].text(PACKAGES_STYLE)).toMatchSnapshot();
  });
});
