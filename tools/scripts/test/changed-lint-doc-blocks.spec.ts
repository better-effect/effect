import { afterAll, describe, expect, it } from '@rstest/core';
import { commitAll } from '@better-effect/tools-test-support/isolated-git';
import {
  ANSWER,
  DEAD_LINK,
  DOC_BLOCK,
  ENTRY_TEXT,
  FOREIGN_DOC,
  KERNEL_ENTRY,
  MEMO,
  NOT_PUBLIC,
  OTHER,
  PROCESS_TIMEOUT_MS,
  createFixtures,
  expectFindings,
  expectLine,
} from './support/changed-lint.ts';

const { changed, cleanup, repository, run } = createFixtures();

afterAll(cleanup);

describe('[changed-lint] the full rule set on the changed files', () => {
  it(
    '[CL-17] a doc block on a declaration the kernel entry re-exports gets no no-comments finding, and its link is judged by see-link-resolves',
    () => {
      const fixture = changed({
        [KERNEL_ENTRY]: ENTRY_TEXT,
        [ANSWER]: `${DOC_BLOCK}export const answer = 42;\n`,
      });
      const findings = expectFindings(run(fixture), 2);
      expectLine(findings, DEAD_LINK);
      expect(findings).toHaveLength(1);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-18] [regression] a doc block on a kernel declaration the entry does not export is reported',
    () => {
      const fixture = repository({
        [KERNEL_ENTRY]: ENTRY_TEXT,
        [ANSWER]: `${DOC_BLOCK}export const answer = 42;\n`,
      });
      commitAll(
        fixture.root,
        { [OTHER]: `${DOC_BLOCK}export const answer = 1;\n` },
        fixture.environment,
      );
      expectLine(expectFindings(run(fixture), 1), NOT_PUBLIC);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-19] [regression] a doc block in another package is reported although the kernel entry exports',
    () => {
      const fixture = repository({
        [KERNEL_ENTRY]: ENTRY_TEXT,
        [ANSWER]: `${DOC_BLOCK}export const answer = 42;\n`,
      });
      commitAll(
        fixture.root,
        { [MEMO]: `${DOC_BLOCK}export const memo = 1;\n` },
        fixture.environment,
      );
      expectLine(expectFindings(run(fixture), 1), FOREIGN_DOC);
    },
    PROCESS_TIMEOUT_MS,
  );
});
