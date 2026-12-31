import { describe, expect, it } from '@rstest/core';
import { readRepoFile } from './support/ci-workflow-test-support.ts';

const DEFAULT_PAGES: readonly (readonly [string, string])[] = [
  ['packages/core/docs/default-attempt.md', 'DEFAULT_ATTEMPT'],
  ['packages/core/docs/default-clock.md', 'DEFAULT_CLOCK'],
  ['packages/core/docs/default-concurrency.md', 'DEFAULT_CONCURRENCY'],
  ['packages/core/docs/default-detach-grace.md', 'DEFAULT_DETACH_GRACE'],
  ['packages/core/docs/default-random.md', 'DEFAULT_RANDOM'],
  ['packages/core/docs/default-signal.md', 'DEFAULT_SIGNAL'],
];
const EXAMPLES_HEADING = '\n## Examples\n';
const PLACEHOLDER = 'No examples yet.';

function coreSample(name: string): RegExp {
  return new RegExp(
    `^\`\`\`ts\\n[^\`]*\\b${name}\\b[^\`]*from '@better-effect/core';\\n[^\`]*^\`\`\`$`,
    'mu',
  );
}

describe('doc samples of the default constants', () => {
  it('[DDF-01] each page of the six default constants holds, below Examples, a ts sample that imports its constant from @better-effect/core', () => {
    for (const [page, name] of DEFAULT_PAGES) {
      const [, examples = ''] = readRepoFile(page).split(EXAMPLES_HEADING);
      expect(examples, page).not.toContain(PLACEHOLDER);
      expect(examples, page).toMatch(coreSample(name));
    }
  });
});
