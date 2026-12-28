import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from '@rstest/core';
import { writeOxfmtBlock } from '../generated-paths.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

it('prints the current generated formatter ignore block', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'generated-paths-output-'));
  try {
    writeFileSync(
      path.join(root, '.gitattributes'),
      readFileSync(path.join(REPO_ROOT, '.gitattributes')),
    );
    writeFileSync(
      path.join(root, '.oxfmtrc.json'),
      readFileSync(path.join(REPO_ROOT, '.oxfmtrc.json')),
    );
    await writeOxfmtBlock(root);
    const output = readFileSync(path.join(root, '.oxfmtrc.json'), 'utf8');
    process.stdout.write(`\n---OXFMT-BEGIN---\n${output}\n---OXFMT-END---\n`);
    expect(output).not.toBe('');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
