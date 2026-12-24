import { afterAll, describe, expect, it } from '@rstest/core';
import { commitAll, fixtureGit } from '@better-effect/tools-test-support/isolated-git';
import {
  BASE_REF,
  CONFIG,
  FINDING,
  KERNEL,
  MEMO,
  NOT_ENFORCED,
  NO_KERNEL,
  NO_MERGE_BASE,
  PROCESS_TIMEOUT_MS,
  STARTUP_WARNING,
  THROWING_CONFIG,
  WARNING_LINE,
  createFixtures,
  expectFindings,
  expectNotEnforced,
  expectPass,
  expectRefusal,
  pathsOf,
} from './support/changed-lint.ts';
import type { Fixture } from './support/changed-lint.ts';

const { changed, cleanup, repository, run } = createFixtures();

afterAll(cleanup);

describe('[changed-lint] the full rule set on the changed files', () => {
  it(
    '[CL-3] no change and a docs-only change lint nothing',
    () => {
      const fixture = repository({ 'packages/cache/src/old.ts': FINDING });
      expectPass(run(fixture), 'changed-lint: 0 files, 0 findings');
      commitAll(fixture.root, { 'docs/note.md': 'note\n' }, fixture.environment);
      expectPass(run(fixture), 'changed-lint: 0 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-11] another base ref given on the command line is the one compared with',
    () => {
      const fixture = changed({ [MEMO]: FINDING });
      fixtureGit(fixture.root, ['update-ref', 'refs/heads/reviewed', 'HEAD'], fixture.environment);
      expectPass(run(fixture, '--base', 'reviewed'), 'changed-lint: 0 files, 0 findings');
      expect(pathsOf(expectFindings(run(fixture), 1))).toStrictEqual([MEMO]);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-15] [regression] over a base without the kernel the gate is not enforced and loads no config, with a finding or no change',
    () => {
      const created = repository({}, THROWING_CONFIG, NO_KERNEL);
      const fixture: Fixture = {
        ...created,
        environment: { ...created.environment, FORCE_COLOR: undefined, NO_COLOR: undefined },
      };
      expectNotEnforced(run(fixture));
      commitAll(fixture.root, { [MEMO]: FINDING }, fixture.environment);
      expectNotEnforced(run(fixture));
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-23] [regression] a Node startup warning in the child does not fail the not-enforced gate',
    () => {
      const created = repository({}, THROWING_CONFIG, NO_KERNEL);
      const fixture: Fixture = {
        ...created,
        environment: {
          ...created.environment,
          FORCE_COLOR: undefined,
          NO_COLOR: undefined,
          NODE_OPTIONS: STARTUP_WARNING,
        },
      };
      const result = run(fixture);
      expect(result.stderr).toMatch(WARNING_LINE);
      expectNotEnforced(result);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-16] a change that adds the kernel is not enforced and a missing base is still refused',
    () => {
      const fixture = repository({}, CONFIG, NO_KERNEL);
      commitAll(fixture.root, { ...KERNEL, [MEMO]: FINDING }, fixture.environment);
      expectPass(run(fixture), NOT_ENFORCED);
      fixtureGit(fixture.root, ['update-ref', '-d', BASE_REF], fixture.environment);
      expectRefusal(run(fixture), NO_MERGE_BASE);
    },
    PROCESS_TIMEOUT_MS,
  );
});
