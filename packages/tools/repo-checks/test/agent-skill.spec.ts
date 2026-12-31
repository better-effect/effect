import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { renderAgentSkill, syncAgentSkill } from '../src/agent-skill.ts';
import { REPOSITORY_ROOT } from '../src/index.ts';

const GUIDE = path.join(REPOSITORY_ROOT, 'docs/agent-guide/agent-guide.md');
const SKILL = path.join(REPOSITORY_ROOT, 'packages/cli/skills/better-effect/SKILL.md');
const SMALL_GUIDE = [
  '# Agent guide',
  '',
  'See [one](../a.md) and [two](../b/c.md).',
  '',
  '## QG-10 audit',
  '',
  'Audit rows.',
  '',
].join('\r\n');
const DOCS = 'https://github.com/better-effect/effect/blob/main/docs/';
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { force: true, recursive: true });
});

describe('agent skill', () => {
  it('[ASG-01] [regression] the committed skill matches the agent guide', () => {
    const result = syncAgentSkill(GUIDE, SKILL, 'check');
    expect(result.kind === 'failure' ? result.error.message : result.kind).toBe('ok');
  });

  it('[ASG-02] [regression] the skill has front matter, one section, absolute links and no audit @DL-31', () => {
    const result = renderAgentSkill(SMALL_GUIDE, 'guide.md');
    const text = result.kind === 'ok' ? result.value : result.kind;
    const lines = text.split('\n');
    const start = lines.indexOf('<!-- better-effect:start -->');
    expect(lines.slice(0, 2)).toStrictEqual(['---', 'name: better-effect']);
    expect(lines[2]?.startsWith('description: ')).toBe(true);
    expect(lines.slice(3, start).filter((line) => line !== '')).toStrictEqual(['---']);
    expect(lines.slice(start)).toStrictEqual([
      '<!-- better-effect:start -->',
      '',
      '# Agent guide',
      '',
      `See [one](${DOCS}a.md) and [two](${DOCS}b/c.md).`,
      '',
      '<!-- better-effect:end -->',
      '',
    ]);
  });

  it('[ASG-03] [regression] a guide with no audit heading is an error that names the file', () => {
    const result = renderAgentSkill('# Agent guide\n', 'guide.md');
    expect(result.kind === 'failure' ? result.error.message : result.kind).toBe(
      'guide.md: the heading ## QG-10 audit is missing',
    );
  });

  it('[ASG-04] [regression] a stale skill is an error that names the command', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'agent skill '));
    folders.push(folder);
    const skill = path.join(folder, 'SKILL.md');
    writeFileSync(skill, 'stale');
    const result = syncAgentSkill(GUIDE, skill, 'check');
    expect(result.kind === 'failure' ? result.error.message : result.kind).toBe(
      `${skill} differs; run pnpm nx run cli:agent-skill`,
    );
    expect(readFileSync(skill, 'utf8')).toBe('stale');
  });
});
