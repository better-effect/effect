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
  expectPass,
} from './support/changed-lint.ts';

const { changed, cleanup, repository, run } = createFixtures();

const SYNC_ENTRY = 'packages/sync/src/index.ts';
const GATE = 'packages/sync/src/gate.ts';
const HIDDEN = 'packages/sync/src/hidden.ts';
const SYNC_ENTRY_TEXT = "export { gate } from './gate.ts';\n";
const SYNC_DOC_BLOCK = '/** Opens the gate. @see https://better-effect.dev/api/sync/gate */\n';
const ANSWER_PAGE = 'packages/kernel/docs/answer.md';
const SYNC_DEAD_LINK = /^packages\/sync\/src\/gate\.ts:1:1 @better-effect\/see-link-resolves /;
const SYNC_NOT_PUBLIC = /^packages\/sync\/src\/hidden\.ts:1:1 @better-effect\/no-comments /;

function pageOf(name: string): string {
  return `# ${name}\n\nNo summary yet.\n\n## Examples\n\nNo examples yet.\n`;
}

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

  it(
    '[CL-24] a doc block on a declaration the sync entry re-exports gets no no-comments finding',
    () => {
      const fixture = changed({
        [SYNC_ENTRY]: SYNC_ENTRY_TEXT,
        [GATE]: `${SYNC_DOC_BLOCK}export const gate = 1;\n`,
      });
      const findings = expectFindings(run(fixture), 2);
      expectLine(findings, SYNC_DEAD_LINK);
      expect(findings).toHaveLength(1);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-25] [regression] a doc block on a sync declaration the entry does not export is reported',
    () => {
      const fixture = repository({
        [SYNC_ENTRY]: SYNC_ENTRY_TEXT,
        [GATE]: `${SYNC_DOC_BLOCK}export const gate = 1;\n`,
      });
      commitAll(
        fixture.root,
        { [HIDDEN]: `${SYNC_DOC_BLOCK}export const hidden = 1;\n` },
        fixture.environment,
      );
      expectLine(expectFindings(run(fixture), 1), SYNC_NOT_PUBLIC);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-26] a doc block on a public export whose @see link has a committed doc page gets no finding',
    () => {
      const fixture = changed({
        [KERNEL_ENTRY]: ENTRY_TEXT,
        [ANSWER]: `${DOC_BLOCK}export const answer = 42;\n`,
        [ANSWER_PAGE]: pageOf('answer'),
      });
      expectPass(run(fixture), 'changed-lint: 2 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-27] [regression] a doc block whose @see link names an export that no page holds is reported as dead',
    () => {
      const fixture = changed({
        [KERNEL_ENTRY]: ENTRY_TEXT,
        [ANSWER]: `${DOC_BLOCK}export const answer = 42;\n`,
        [ANSWER_PAGE]: pageOf('other'),
      });
      const findings = expectFindings(run(fixture), 2);
      expectLine(findings, DEAD_LINK);
      expect(findings).toHaveLength(1);
    },
    PROCESS_TIMEOUT_MS,
  );
});
