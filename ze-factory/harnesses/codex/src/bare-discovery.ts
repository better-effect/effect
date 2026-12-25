import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import type { BareFound, HarnessHost, HarnessStartInput } from '@better-effect/zf-harness-contract';
import { CODEX_BINARY, CODEX_HOME_VARIABLE } from './binary.ts';
import { CODEX_DISABLED_FEATURES } from './features.ts';
import {
  CODEX_DISCOVERY_LIMIT,
  mcpIDsOf,
  mcpOffWords,
  skillFilesOf,
  skillRootsOf,
  skillsOffWords,
} from './bare-items.ts';
import type { PickedItems } from './bare-items.ts';

export const CODEX_DISCOVERY_LIMIT_MS = 5_000;
export const CODEX_DISCOVERY_WHY_MAX = 200;
const FEATURE_WORDS: readonly string[] = Object.freeze(
  CODEX_DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
);

export type CodexDiscoveryHost = Pick<HarnessHost, 'exec' | 'userHome' | 'env'>;
type Ran =
  | { readonly ok: true; readonly stdout: string }
  | { readonly ok: false; readonly why: string };

export function codexMCPListWords(): readonly string[] {
  return ['mcp', 'list', '--json', ...FEATURE_WORDS];
}

export function codexPromptWords(
  bareWords: readonly string[],
  extra: readonly string[],
): readonly string[] {
  return ['debug', 'prompt-input', ...FEATURE_WORDS, ...bareWords, ...extra];
}

function whyOf(text: string): string {
  const line = text.split('\n').find((candidate) => candidate.trim() !== '') ?? 'no reason';
  return line.trim().slice(0, CODEX_DISCOVERY_WHY_MAX);
}

function ran(exec: Exec, label: string, args: readonly string[], cwd: string): Op<Ran> {
  return op('codex-discovery-run')(async (ctx): Promise<Ran> => {
    const asked = await ctx.use(
      tried(exec({ command: CODEX_BINARY, args, cwd, timeout: CODEX_DISCOVERY_LIMIT_MS })),
    );
    if (!asked.ok) return { ok: false, why: whyOf(asked.error.message) };
    return asked.value.code === 0
      ? { ok: true, stdout: asked.value.stdout }
      : { ok: false, why: `${label} exited with code ${String(asked.value.code)}` };
  });
}

function failedWith(why: string): BareFound {
  return { words: [], counts: {}, failed: why };
}

export type SkillsRead =
  | { readonly ok: true; readonly skills: PickedItems }
  | { readonly ok: false; readonly why: string };

export function codexSkillsRead(
  host: CodexDiscoveryHost,
  words: readonly string[],
  cwd: string,
  limit = CODEX_DISCOVERY_LIMIT,
): Op<SkillsRead> {
  return op('codex-skills-read')(async (ctx): Promise<SkillsRead> => {
    const shown = await ctx.use(ran(host.exec, 'codex debug prompt-input', words, cwd));
    if (!shown.ok) return shown;
    const roots = skillRootsOf(host.userHome, host.env[CODEX_HOME_VARIABLE]);
    const skills = skillFilesOf(shown.stdout, roots, limit);
    return skills === undefined
      ? { ok: false, why: 'codex debug prompt-input printed no prompt list' }
      : { ok: true, skills };
  });
}

export function codexDiscovery(
  host: CodexDiscoveryHost,
  bareWords: (input: HarnessStartInput) => readonly string[],
): (input: HarnessStartInput) => Op<BareFound> {
  return (input) =>
    op('codex-bare-discovery')(async (ctx): Promise<BareFound> => {
      const listed = await ctx.use(
        ran(host.exec, 'codex mcp list', codexMCPListWords(), host.userHome),
      );
      if (!listed.ok) return failedWith(listed.why);
      const servers = mcpIDsOf(listed.stdout);
      if (servers === undefined) return failedWith('codex mcp list printed no list of servers');
      const mcpWords = mcpOffWords(servers.items);
      const words = codexPromptWords(bareWords(input), mcpWords);
      const read = await ctx.use(codexSkillsRead(host, words, input.place.root));
      if (!read.ok) return failedWith(read.why);
      const { skills } = read;
      return {
        words: [...mcpWords, ...skillsOffWords(skills.items)],
        counts: {
          mcpOff: servers.items.length,
          skillsOff: skills.items.length,
          dropped: servers.dropped + skills.dropped,
          capped: servers.capped + skills.capped,
        },
        failed: undefined,
      };
    });
}
