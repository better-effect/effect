import { describe, expect, it } from '@rstest/core';
import { TEMPLATES } from '../src/generate.ts';

const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;

describe('generated template text stays the same', () => {
  it('[TL-1793-1] [regression] the duration template generates the same text', () => {
    expect(TEMPLATES['src/migrated/duration.ts'].text(PACKAGES_STYLE)).toMatchSnapshot();
  });

  it('[TL-1793-2] the lambda template generates the text of the snapshot', () => {
    const text = TEMPLATES['airlocks/lambda.ts'].text(PACKAGES_STYLE);

    expect(text).toContain('return options.handle(event)({ ...ctx, deps: built.value });');
    expect(text).toMatchSnapshot();
  });

  it('[TL-1793-3] the main template generates the text of the snapshot', () => {
    const text = TEMPLATES['airlocks/main.ts'].text(PACKAGES_STYLE);

    expect(text).toContain('main({ ...ctx, deps: deps ?? {} });');
    expect(text).toMatchSnapshot();
  });

  it('[ACL-24] the lambda template rethrows a defect or abort reason with panic(causeOf(outcome))', () => {
    const text = TEMPLATES['airlocks/lambda.ts'].text(PACKAGES_STYLE);

    expect(text).toContain('return panic(causeOf(outcome));');
    expect(text).toContain("import { causeOf, panic, run } from '@better-effect/core';");
    expect(text).not.toContain('throw ');
  });
});
