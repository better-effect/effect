import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import { readText, ToolIoError, writeFile } from '@better-effect/tools-io';
import { invalid } from './catalogue-tables-render.ts';
import type { Answer } from './catalogue-tables-render.ts';
import { REPOSITORY_ROOT } from './index.ts';
import { runSyncMain } from './sync-main.ts';

const COMMAND = 'pnpm nx run cli:agent-skill';
const AUDIT_HEADING = Object.freeze(/^## QG-10 audit$/mu);
const DOCS_URL = 'https://github.com/better-effect/effect/blob/main/docs/';
const FRONT_MATTER: readonly string[] = Object.freeze([
  '---',
  'name: better-effect',
  'description: How to write operations, typed failures and airlocks with better-effect. Use it when you write or change code that uses @better-effect packages.',
  '---',
  '',
]);

function renderAgentSkill(guide: string, file: string): Answer<string> {
  const text = guide.replaceAll('\r\n', '\n');
  const audit = AUDIT_HEADING.exec(text);
  if (audit === null) return invalid(file, 'the heading ## QG-10 audit is missing');
  const body = text.slice(0, audit.index).trim().replaceAll('](../', `](${DOCS_URL}`);
  return ok(
    [
      ...FRONT_MATTER,
      '<!-- better-effect:start -->',
      '',
      body,
      '',
      '<!-- better-effect:end -->',
      '',
    ].join('\n'),
  );
}

function syncAgentSkill(
  guideFile: string,
  skillFile: string,
  mode: 'check' | 'write',
): Answer<void> {
  const guide = readText(guideFile);
  if (guide.kind !== 'ok') return guide;
  const skill = renderAgentSkill(guide.value, guideFile);
  if (skill.kind !== 'ok') return skill;
  if (mode === 'write') return writeFile(skillFile, skill.value);
  const current = readText(skillFile);
  if (current.kind !== 'ok') return current;
  if (current.value === skill.value) return ok(undefined);
  return err(
    new ToolIoError({ code: 'STALE_SKILL', message: `${skillFile} differs; run ${COMMAND}` }),
  );
}

runSyncMain(import.meta.url, () =>
  syncAgentSkill(
    path.join(REPOSITORY_ROOT, 'docs/agent-guide/agent-guide.md'),
    path.join(REPOSITORY_ROOT, 'packages/cli/skills/better-effect/SKILL.md'),
    'write',
  ),
);

export { renderAgentSkill, syncAgentSkill };
