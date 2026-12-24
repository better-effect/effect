import { describe, expect, it } from '@rstest/core';
import {
  CODEX_DISCOVERY_LIMIT,
  CODEX_SKILL_PATH_LIMIT,
  isMCPID,
  isSkillFile,
  mcpIDsOf,
  mcpOffWords,
  skillFilesOf,
  skillRootsOf,
  skillsOffWords,
} from '../src/bare-items.ts';

const HOME = '/home/kit';
const ROOTS = skillRootsOf(HOME, undefined);
const CODEX_SKILLS = `${HOME}/.codex/skills`;
const AGENT_SKILLS = `${HOME}/.agents/skills`;

function listOf(names: readonly (string | number | null)[]): string {
  return JSON.stringify(
    names.map((name) => ({
      name,
      enabled: true,
      transport: { type: 'http', url: 'https://example.test/mcp' },
    })),
  );
}

function promptOf(
  roots: Readonly<Record<string, string>>,
  lines: readonly string[],
  tail = '',
): string {
  const text = [
    '<skills_instructions>',
    '## Skills',
    '### Skill roots',
    ...Object.entries(roots).map(([alias, folder]) => `- \`${alias}\` = \`${folder}\``),
    '### Available skills',
    ...lines,
    '</skills_instructions>',
  ].join('\n');
  return JSON.stringify([
    { type: 'additional_tools', id: 'a', tools: [] },
    { type: 'message', role: 'developer', content: [{ type: 'input_text', text: tail }] },
    { type: 'message', role: 'developer', content: [{ type: 'input_text', text }] },
  ]);
}

const TABLE = {
  r0: CODEX_SKILLS,
  r1: AGENT_SKILLS,
  r2: `${CODEX_SKILLS}/.system`,
  r3: '/work/repo/.agents/skills',
  r4: `${HOME}/work/repo/.agents/skills`,
};

describe('codex bare items: unit tests generated from this BDD description: Given the JSON of the server list and the JSON of the prompt list that Codex prints, When the director picks the server ids and the user skill files, Then only ids of the form letters, digits, dash and underscore stay, already disabled servers are skipped and the rest is sorted and unique (CBI-01), hostile ids are dropped and counted and no other field of a server entry is read (CBI-02), text that is no list gives no result and an empty list gives no item (CBI-03), more than 200 items are cut to the first 200 in sorted order and counted (CBI-04), only skill files under the user skill roots are picked and the skills of the repo stay (CBI-05), hostile skill paths with a quote, a backtick, a dollar, a backslash, a control character, a dotted segment, a wrong file name or a long path are dropped and counted (CBI-06), a prompt with no skills section, no root table or an unknown root alias gives no skill (CBI-07), the user skill roots follow the home and an absolute CODEX_HOME (CBI-08), and the start words are one -c word for each server and one -c word for all skills (CBI-09)', () => {
  it('[CBI-01] the ids are sorted and unique and a server that is already disabled is skipped (valid)', () => {
    const stdout = JSON.stringify([
      { name: 'zeta', enabled: true },
      { name: 'node_repl', enabled: true },
      { name: 'off-one', enabled: false },
      { name: 'zeta', enabled: true },
      { name: 'Alpha-9' },
    ]);
    expect(mcpIDsOf(stdout)).toStrictEqual({
      items: ['Alpha-9', 'node_repl', 'zeta'],
      dropped: 0,
      capped: 0,
    });
    expect(isMCPID('a'.repeat(64))).toBe(true);
  });

  it('[CBI-02] hostile ids are dropped and counted and the transport of an entry is never read (invalid)', () => {
    const hostile = [
      'a.b',
      'a b',
      "a'b",
      'a"b',
      '$(x)',
      '`x`',
      '../x',
      'a\nb',
      '',
      'a'.repeat(65),
      'é',
      null,
      7,
    ];
    const stdout = listOf(['good', ...hostile]);
    const picked = mcpIDsOf(stdout);
    expect(picked).toStrictEqual({ items: ['good'], dropped: hostile.length, capped: 0 });
    expect(JSON.stringify(picked)).not.toContain('example.test');
    expect(mcpIDsOf('[1,"x",null,{"enabled":true}]')).toStrictEqual({
      items: [],
      dropped: 4,
      capped: 0,
    });
  });

  it('[CBI-03] text that is no list gives no result and an empty list gives no item (exceptional)', () => {
    expect(mcpIDsOf('')).toBeUndefined();
    expect(mcpIDsOf('not json')).toBeUndefined();
    expect(mcpIDsOf('{"name":"a"}')).toBeUndefined();
    expect(mcpIDsOf('[]')).toStrictEqual({ items: [], dropped: 0, capped: 0 });
    expect(skillFilesOf('', ROOTS)).toBeUndefined();
    expect(skillFilesOf('{}', ROOTS)).toBeUndefined();
  });

  it('[CBI-04] more than 200 items are cut to the first 200 in sorted order and counted (exceptional)', () => {
    const names = Array.from({ length: 250 }, (_, at) => `s${String(at).padStart(3, '0')}`);
    const picked = mcpIDsOf(listOf([...names].toReversed()));
    expect(picked?.items).toHaveLength(CODEX_DISCOVERY_LIMIT);
    expect(picked?.items[0]).toBe('s000');
    expect(picked?.items.at(-1)).toBe('s199');
    expect(picked?.capped).toBe(50);
    const lines = names.map((name) => `- ${name}: (file: r0/${name}/SKILL.md)`);
    const skills = skillFilesOf(promptOf(TABLE, lines), ROOTS);
    expect(skills?.items).toHaveLength(CODEX_DISCOVERY_LIMIT);
    expect(skills?.capped).toBe(50);
  });

  it('[CBI-05] only the files under the user skill roots are picked and the skills of the repo stay (valid)', () => {
    const lines = [
      '- tdd: (file: r1/tdd/SKILL.md)',
      '- wrangler: Deploy workers (file: r0/wrangler/SKILL.md)',
      '- imagegen: (file: r2/imagegen/SKILL.md)',
      '- repo-skill: (file: r3/repo-skill/SKILL.md)',
      '- home-repo-skill: (file: r4/home-repo-skill/SKILL.md)',
      '- tdd: (file: r1/tdd/SKILL.md)',
      '- with space: a (b) note (file: r0/with space (1)/SKILL.md)',
    ];
    expect(skillFilesOf(promptOf(TABLE, lines), ROOTS)).toStrictEqual({
      items: [
        `${AGENT_SKILLS}/tdd/SKILL.md`,
        `${CODEX_SKILLS}/.system/imagegen/SKILL.md`,
        `${CODEX_SKILLS}/with space (1)/SKILL.md`,
        `${CODEX_SKILLS}/wrangler/SKILL.md`,
      ],
      dropped: 0,
      capped: 0,
    });
  });

  it('[CBI-06] hostile skill paths are dropped and counted (invalid)', () => {
    const bad = [
      'a"b/SKILL.md',
      "a'b/SKILL.md",
      'a`b/SKILL.md',
      'a$b/SKILL.md',
      'a\\b/SKILL.md',
      'a\u0007b/SKILL.md',
      'a b/SKILL.md',
      '../escape/SKILL.md',
      'a/../b/SKILL.md',
      'a//b/SKILL.md',
      'a/./b/SKILL.md',
      'notes/README.md',
      `${'d'.repeat(CODEX_SKILL_PATH_LIMIT)}/SKILL.md`,
    ];
    const lines = [
      '- good: (file: r0/good/SKILL.md)',
      ...bad.map((rel) => `- x: (file: r0/${rel})`),
    ];
    const picked = skillFilesOf(promptOf(TABLE, lines), ROOTS);
    expect(picked?.items).toStrictEqual([`${CODEX_SKILLS}/good/SKILL.md`]);
    expect(picked?.dropped).toBe(bad.length);
    expect(isSkillFile(`${CODEX_SKILLS}/a/SKILL.md`, ROOTS)).toBe(true);
    expect(isSkillFile('/etc/passwd/SKILL.md', ROOTS)).toBe(false);
    expect(isSkillFile('relative/SKILL.md', ROOTS)).toBe(false);
    expect(isSkillFile(`${CODEX_SKILLS}/SKILL.md`, ['/other'])).toBe(false);
  });

  it('[CBI-07] a prompt with no skills section, no root table or an unknown root alias gives no skill (exceptional)', () => {
    const none = JSON.stringify([
      { type: 'message', content: [{ type: 'input_text', text: 'hello' }] },
      { type: 'message', content: 'plain' },
      { type: 'other' },
      'text',
    ]);
    expect(skillFilesOf(none, ROOTS)).toStrictEqual({ items: [], dropped: 0, capped: 0 });
    expect(skillFilesOf(promptOf({}, ['- a: (file: r0/a/SKILL.md)']), ROOTS)?.items).toStrictEqual(
      [],
    );
    expect(
      skillFilesOf(promptOf(TABLE, ['- a: (file: r9/a/SKILL.md)', '- b: no file']), ROOTS)?.items,
    ).toStrictEqual([]);
    expect(skillFilesOf(promptOf(TABLE, ['- a: (file: r0/a/SKILL.md)']), [])?.items).toStrictEqual(
      [],
    );
  });

  it('[CBI-08] the user skill roots follow the home and an absolute CODEX_HOME (valid, invalid)', () => {
    expect(skillRootsOf(HOME, undefined)).toStrictEqual([CODEX_SKILLS, AGENT_SKILLS]);
    expect(skillRootsOf(HOME, '/data/codex')).toStrictEqual([
      CODEX_SKILLS,
      AGENT_SKILLS,
      '/data/codex/skills',
    ]);
    expect(skillRootsOf(HOME, 'relative')).toStrictEqual([CODEX_SKILLS, AGENT_SKILLS]);
    expect(skillRootsOf('', undefined)).toStrictEqual([]);
    expect(skillRootsOf('home', '/data/codex')).toStrictEqual(['/data/codex/skills']);
  });

  it('[CBI-09] the start words are one -c word for each server and one -c word for all skills (valid, exceptional)', () => {
    expect(mcpOffWords(['a', 'b-1'])).toStrictEqual([
      '-c',
      'mcp_servers.a.enabled=false',
      '-c',
      'mcp_servers.b-1.enabled=false',
    ]);
    expect(mcpOffWords([])).toStrictEqual([]);
    expect(skillsOffWords([])).toStrictEqual([]);
    expect(skillsOffWords(['/h/a/SKILL.md', '/h/b/SKILL.md'])).toStrictEqual([
      '-c',
      'skills.config=[{path="/h/a/SKILL.md",enabled=false},{path="/h/b/SKILL.md",enabled=false}]',
    ]);
  });
});
