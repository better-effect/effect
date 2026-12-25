import type { HarnessBare } from '@better-effect/zf-harness-contract';

export const GROK_BARE_NOTICE =
  'Grok starts with the Claude and Cursor skills, rules, instruction files, MCP servers and hooks, and its cross-session memory and prompt suggestions, turned off. It still loads what lives in its own home and cannot be turned off from a start: the skills of ~/.grok/skills, the hooks and mcp_servers of ~/.grok/config.toml, the plugins that ~/.claude/settings.json enables, and the permission rules of the ~/.claude settings files.';
export const GROK_NO_MEMORY = '--no-memory';

const VENDORS: readonly string[] = Object.freeze(['CLAUDE', 'CURSOR']);
const SURFACES: readonly string[] = Object.freeze(['SKILLS', 'HOOKS', 'MCPS', 'RULES', 'AGENTS']);

export const GROK_BARE_ENV: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries([
    ...VENDORS.flatMap((vendor) =>
      SURFACES.map((surface) => [`GROK_${vendor}_${surface}_ENABLED`, 'false'] as const),
    ),
    ['GROK_PROMPT_SUGGESTIONS', 'false'] as const,
  ]),
);

export const grokBare: HarnessBare = Object.freeze({
  args: (): readonly string[] => [GROK_NO_MEMORY],
  env: GROK_BARE_ENV,
  kept: GROK_BARE_NOTICE,
});
