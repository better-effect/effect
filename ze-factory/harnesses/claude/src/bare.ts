import path from 'node:path';
import { readOnlyOf } from '@better-effect/zf-harness-contract';
import type {
  HarnessBare,
  HarnessHost,
  HarnessPlace,
  HarnessStartInput,
} from '@better-effect/zf-harness-contract';
import { claudeConfigDir } from './settings-path.ts';

export const CLAUDE_BARE_NOTICE =
  'Claude Code starts with its skills, slash commands, hooks, MCP servers, claude.ai connectors, auto memory, prompt suggestions and the CLAUDE.md of your home turned off. It still loads the plugins that your user settings enable (their agents and language servers), the permission rules and the env block of your user settings, and the bypass mode that you accepted there. A session of an order with a text reply may read the main clone with no question. It cannot write outside its run folder and its worktree, also when your user settings allow every write, and a tool call that would ask a person is refused. A start with no user settings would ask for that bypass mode again.';
export const CLAUDE_USER_SOURCES = 'user';
export const CLAUDE_USER_AND_PROJECT_SOURCES = 'user,project';

function memoryFile(): string {
  return ['CLAUDE', 'md'].join('.');
}

type Home = Pick<HarnessHost, 'env' | 'userHome'>;

function homesOf(host: Home): readonly string[] {
  return [...new Set([claudeConfigDir(host), path.join(host.userHome, '.claude')])];
}

export function claudeReadRules(place: HarnessPlace | undefined): readonly string[] {
  if (place?.textReply !== true || !place.confine) return [];
  return readOnlyOf(place).map((folder) => `Read(/${folder}/**)`);
}

function permissionsOf(place: HarnessPlace | undefined): Readonly<Record<string, unknown>> {
  if (place?.textReply !== true || !place.confine) return {};
  const allow = claudeReadRules(place);
  return {
    permissions: {
      blockWritesOutsideWorkingDirectories: true,
      denyInsteadOfPrompting: true,
      ...(allow.length === 0 ? {} : { allow }),
    },
  };
}

export function claudeBareSettings(host: Home, place?: HarnessPlace): string {
  return JSON.stringify({
    disableAllHooks: true,
    autoMemoryEnabled: false,
    promptSuggestionEnabled: false,
    disableClaudeAiConnectors: true,
    syncClaudeAiPlugins: false,
    syncClaudeAiSkills: false,
    claudeMdExcludes: homesOf(host).flatMap((home) => [
      path.join(home, memoryFile()),
      path.join(home, 'rules', '**'),
    ]),
    ...permissionsOf(place),
  });
}

export function claudeBare(host: Home): HarnessBare {
  return {
    args: ({ place }: HarnessStartInput) => [
      '--setting-sources',
      place.textReply === true ? CLAUDE_USER_SOURCES : CLAUDE_USER_AND_PROJECT_SOURCES,
      '--settings',
      claudeBareSettings(host, place),
      '--disable-slash-commands',
      '--strict-mcp-config',
    ],
    env: {},
    kept: CLAUDE_BARE_NOTICE,
  };
}
