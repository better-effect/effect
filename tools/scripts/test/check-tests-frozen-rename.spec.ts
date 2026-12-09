import { describe, expect, it } from '@rstest/core';
import { commitAll, git, useFrozenHarness, write } from './support/check-tests-frozen.ts';

const { run, makeRepo } = useFrozenHarness();

const SPEC = 'test/a.spec.ts';
const THIRD = 'test/c.spec.ts';
const SPEC_TEXT = 'const messageId = 1;\nuse(messageId);\n';
const RENAMED_TEXT = 'const messageID = 1;\nuse(messageID);\n';
const TRAILER = 'Rename-only: messageId -> messageID';
const SUCCESS = 'frozen paths changed only by Rename-only trailers (1 names)';
const FAILURE = 'frozen paths changed beyond the Rename-only trailers:';
const SHORT = 7;

const withTrailer = (subject: string): string => `${subject}\n\n${TRAILER}\n`;

interface Scene {
  readonly dir: string;
  readonly baseSha: string;
}

function localScene(): Scene {
  const { dir } = makeRepo();
  write(dir, SPEC, SPEC_TEXT);
  commitAll(dir, 'base');
  const baseSha = git(dir, ['rev-parse', 'HEAD']);
  git(dir, ['switch', '-q', '-c', 'issue-1']);
  return { dir, baseSha };
}

function scene(): Scene {
  const found = localScene();
  git(found.dir, ['update-ref', 'refs/remotes/origin/main', found.baseSha]);
  return found;
}

describe('check-tests-frozen with Rename-only trailers', () => {
  it('[FT-41] a rename repair commit passes the committed check (valid)', async () => {
    const { dir, baseSha } = scene();
    write(dir, SPEC, RENAMED_TEXT);
    commitAll(dir, withTrailer('rename'));
    expect(await run([baseSha, '--committed'], dir)).toEqual({ code: 0, text: SUCCESS });
  });

  it('[FT-42] an extra token fails and the output holds the path, line and token (invalid)', async () => {
    const { dir, baseSha } = scene();
    write(dir, SPEC, 'const messageID = 1;\nuse(other);\n');
    commitAll(dir, withTrailer('rename'));
    const result = await run([baseSha, '--committed'], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain(FAILURE);
    expect(result.text).toContain(`${SPEC}:2:other`);
  });

  it('[FT-43] [regression] a sha outside the history of origin/main ignores the trailers', async () => {
    const { dir } = scene();
    write(dir, 'test/b.spec.ts', SPEC_TEXT);
    commitAll(dir, 'red');
    const redSha = git(dir, ['rev-parse', 'HEAD']);
    write(dir, 'test/b.spec.ts', RENAMED_TEXT);
    commitAll(dir, withTrailer('rename'));
    const result = await run([redSha, '--committed'], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain(`frozen paths changed since ${redSha.slice(0, SHORT)}:`);
    expect(result.text).toContain('test/b.spec.ts');
  });

  it("[FT-44] [regression] without --committed the working tree keeps today's result", async () => {
    const { dir, baseSha } = scene();
    write(dir, SPEC, RENAMED_TEXT);
    commitAll(dir, withTrailer('rename'));
    const result = await run([baseSha], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain(`frozen paths changed since ${baseSha.slice(0, SHORT)}:`);
    expect(result.text).toContain(SPEC);
  });

  it('[FT-45] a trailer on a later commit does not explain an earlier commit without one (invalid)', async () => {
    const { dir, baseSha } = scene();
    write(dir, SPEC, RENAMED_TEXT);
    commitAll(dir, 'rename without trailer');
    const first = git(dir, ['rev-parse', 'HEAD']);
    write(dir, 'src/b.ts', 'export const b = 1;\n');
    commitAll(dir, withTrailer('later'));
    const result = await run([baseSha, '--committed'], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain(first.slice(0, SHORT));
  });

  it('[FT-46] a merge commit that changes a frozen file beyond main and the branch fails with its short sha (invalid)', async () => {
    const { dir, baseSha } = scene();
    write(dir, THIRD, 'const alpha = 1;\n');
    commitAll(dir, 'base spec');
    git(dir, ['update-ref', 'refs/remotes/origin/main', git(dir, ['rev-parse', 'HEAD'])]);
    git(dir, ['switch', '-q', '-c', 'side']);
    write(dir, 'src/m.ts', 'export const m = 2;\n');
    commitAll(dir, 'main moves');
    const tip = git(dir, ['rev-parse', 'HEAD']);
    git(dir, ['switch', '-q', 'issue-1']);
    write(dir, SPEC, RENAMED_TEXT);
    commitAll(dir, withTrailer('rename'));
    git(dir, ['update-ref', 'refs/remotes/origin/main', tip]);
    git(dir, ['merge', '-q', '--no-ff', '--no-commit', 'side']);
    write(dir, THIRD, 'const alpha = 2;\n');
    commitAll(dir, 'merge main');
    const merge = git(dir, ['rev-parse', 'HEAD']);
    const result = await run([baseSha, '--committed'], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain(merge.slice(0, SHORT));
    expect(result.text).toContain(FAILURE);
    expect(result.text).toContain(THIRD);
  });

  it('[FT-47] [regression] a repository without a remote main ref ignores the trailers (exceptional)', async () => {
    const { dir, baseSha } = localScene();
    write(dir, SPEC, RENAMED_TEXT);
    commitAll(dir, withTrailer('rename'));
    const result = await run([baseSha, '--committed'], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain(`frozen paths changed since ${baseSha.slice(0, SHORT)}:`);
    expect(result.text).toContain(SPEC);
  });
});
