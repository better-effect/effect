import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  PACKAGES_STYLE,
  TIMEOUT,
  fsTemplate,
} from '../../../../cli/test/support/templates-fs-shared.ts';

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const PAGE = 'docs/migration/file-system-airlocks.md';
const GUIDE = 'docs/migration/effect-to-better-effect.md';
const pageProse = async (): Promise<string> => {
  const page = await readFile(path.join(REPOSITORY_ROOT, PAGE), 'utf8');
  return page.replaceAll(/```[\s\S]*?```/gu, '').replaceAll(/\s+/gu, ' ');
};

describe('the file-system recipe airlocks/fs.ts', () => {
  it(
    '[FS-12] the page shows the generated module and the guide links to the page',
    TIMEOUT,
    async () => {
      const page = await readFile(path.join(REPOSITORY_ROOT, PAGE), 'utf8');
      expect(page).toContain(
        `\`\`\`ts reference\n${fsTemplate().text(PACKAGES_STYLE).trimEnd()}\n\`\`\``,
      );
      const guide = await readFile(path.join(REPOSITORY_ROOT, GUIDE), 'utf8');
      expect(guide).toMatch(/\]\((?:\.\/)?file-system-airlocks\.md[)#]/u);
    },
  );

  it(
    '[FS-13] the resolveWithin section states what is rejected and where a listing can reach',
    TIMEOUT,
    async () => {
      const section = (await pageProse()).split('## resolveWithin')[1] ?? '';
      for (const term of ['PathOutsideRoot', 'does not exist', 'relative to `root`', '`..`']) {
        expect(section).toContain(term);
      }
      expect(section).toContain('absolute pattern');
      expect(section).toContain('listByPattern');
      expect(section).toContain('untrusted');
    },
  );

  it(
    '[FS-14] the page says that the recipe does not bound the reads of Node',
    TIMEOUT,
    async () => {
      const prose = await pageProse();
      for (const term of ['not limit or cancel', 'between', 'D-60', '16', 'sibling']) {
        expect(prose).toContain(term);
      }
    },
  );
});
