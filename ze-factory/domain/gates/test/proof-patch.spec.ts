import { describe, expect, it } from '@rstest/core';
import { PROOF_PATCH_LIMIT, readPatch, safePatchOf } from '../src/proof-patch.ts';

function part(file: string, line = '+one', head = ''): string {
  return `diff --git a/${file} b/${file}\n${head}--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n${line}\n`;
}

const HOME = '/Users/ann';
const PLANNED = part('packages/a/src/a.ts');
const SPEC = part('packages/a/test/a.spec.ts');
const OTHER = part('notes/scratch.md', '+private words');
const wanted = (file: string): boolean => file.startsWith('packages/a/');
const rules = { wanted, homes: [HOME] };

function whyOf(patch: string): string {
  const safe = safePatchOf(patch, rules);
  return 'why' in safe ? safe.why : 'published';
}

describe('the safe part of a proof patch: unit tests generated from this BDD description: Given a patch of a model, When the runner wants to publish it, Then only the files of the plan and the test files stay (PRP-01), and the whole patch is refused for a path outside the worktree (PRP-02), a file of credentials (PRP-03), a binary file, a link or a submodule (PRP-04), a size over the limit (PRP-05), a secret or a home folder of this machine (PRP-06), a head that names a second file or cannot be read (PRP-07), and when nothing stays (PRP-08)', () => {
  it('[PRP-01] the parts of wanted files stay whole, and the others are named and left out (valid)', () => {
    expect(safePatchOf(`text before\n${PLANNED}${OTHER}${SPEC}`, rules)).toStrictEqual({
      patch: `${PLANNED}${SPEC}`,
      files: ['packages/a/src/a.ts', 'packages/a/test/a.spec.ts'],
      left: ['notes/scratch.md'],
    });
  });

  it.each(['../x.ts', 'a/../../x.ts', '/etc/passwd', './x.ts', 'a//x.ts'])(
    '[PRP-02] a path outside the worktree is refused: %s (invalid)',
    (file) => {
      expect(whyOf(`${PLANNED}${part(file)}`)).toContain('outside the worktree');
    },
  );

  it.each([
    '.env',
    'packages/a/.env.local',
    'packages/a/x.pem',
    'packages/a/X.KEY',
    '.npmrc',
    '.netrc',
    'gh/hosts.yml',
    '.git/config',
    'packages/a/.git/hooks/x',
    'packages/a/session-env/x',
    'packages/a/id_ed25519',
  ])('[PRP-03] a file of credentials is refused, also a planned one: %s (invalid)', (file) => {
    expect(whyOf(`${PLANNED}${part(file)}`)).toContain('a file of credentials');
  });

  it('[PRP-04] a binary file, a link and a submodule are refused (invalid)', () => {
    const name = 'packages/a/x.bin';
    const head = `diff --git a/${name} b/${name}\n`;
    expect(whyOf(`${head}GIT binary patch\nliteral 1\nIc\n`)).toContain('a binary file');
    expect(whyOf(`${head}Binary files a/${name} and b/${name} differ\n`)).toContain('binary file');
    expect(whyOf(`${PLANNED}+\0\n`)).toContain('a binary file');
    for (const mode of ['120000', '160000']) {
      expect(whyOf(part(name, '+x', `new file mode ${mode}\n`))).toContain('a link or a submodule');
    }
    expect(whyOf(part(name, '+x', 'new file mode 100755\n'))).toBe('published');
  });

  it('[PRP-05] a patch over the limit is refused by its bytes (exceptional)', () => {
    const long = part('packages/a/src/a.ts', `+${'é'.repeat(PROOF_PATCH_LIMIT / 2)}`);
    expect(long.length).toBeLessThan(PROOF_PATCH_LIMIT);
    expect(whyOf(long)).toContain('is larger than');
  });

  it('[PRP-06] a secret or a home folder of this machine refuses the whole patch, also in a part that is left out, and the reason holds no value (invalid)', () => {
    const token = `ghp_${'a1'.repeat(18)}`;
    const found = whyOf(`${PLANNED}${part('notes/x.md', `+${token}`)}`);
    expect(found).toBe('the patch holds a GitHub token');
    expect(whyOf(part('packages/a/src/a.ts', `+${HOME}/work`))).toContain('a home folder');
    expect(whyOf(part('packages/a/src/a.ts', '+/Users/someone/work'))).toBe('published');
  });

  it('[PRP-07] a second file in one part, a quoted name and a text with no diff line are refused (exceptional)', () => {
    const two = 'diff --git a/packages/a/x.ts b/packages/a/x.ts\n--- a/y.ts\n+++ b/y.ts\n';
    expect(whyOf(two)).toContain('two files in one part');
    const renamed =
      'diff --git a/.env b/packages/a/x.ts\nrename from .env\nrename to packages/a/x.ts\n';
    expect(whyOf(renamed)).toContain('a file of credentials');
    expect(whyOf('diff --git "a/x y" "b/x y"\n+x\n')).toContain('cannot read');
    expect(readPatch('--- a/x\n+++ b/x\n')).toMatchObject({ kind: 'refused' });
    expect(readPatch('')).toMatchObject({ kind: 'refused' });
  });

  it('[PRP-08] a patch with no wanted file is refused (invalid)', () => {
    expect(whyOf(OTHER)).toBe('the patch changes no file of the plan and no test file');
  });
});
