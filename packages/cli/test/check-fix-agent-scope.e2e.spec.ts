import { afterAll, describe, it } from '@rstest/core';
import { cleanupProjects, makeProject } from './support/project.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  DURATION_SOURCE,
  NAPPED_SOURCE,
  runAgent,
  expectBytes,
} from './support/fix-agent-fixtures.ts';

const twoDurations = {
  'src/one/a.ts': DURATION_SOURCE,
  'src/one/deep/c.ts': DURATION_SOURCE,
  'src/two/b.ts': DURATION_SOURCE,
};

afterAll(cleanupProjects);

describe('check --fix with a scope', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  const ag05Cases: readonly [string, readonly string[], readonly [string, string, string]][] = [
    ['inside a file', ['src/one/a.ts'], [NAPPED_SOURCE, DURATION_SOURCE, DURATION_SOURCE]],
    ['inside a folder', ['src/one'], [NAPPED_SOURCE, NAPPED_SOURCE, DURATION_SOURCE]],
  ];

  for (const [title, scope, [a, c, b]] of ag05Cases) {
    it(`[AG-05] step 1 writes only ${title}`, async () => {
      const dir = await makeProject(twoDurations);
      await runAgent(dir, ['--fix', '--yes', ...scope], {});
      await expectBytes(dir, { 'src/one/a.ts': a, 'src/one/deep/c.ts': c, 'src/two/b.ts': b });
    });
  }

  it('[AG-05] [regression] without file arguments step 1 covers the project', async () => {
    const dir = await makeProject(twoDurations);
    await runAgent(dir, ['--fix', '--yes'], {});
    await expectBytes(dir, { 'src/one/a.ts': NAPPED_SOURCE, 'src/two/b.ts': NAPPED_SOURCE });
  });
});
