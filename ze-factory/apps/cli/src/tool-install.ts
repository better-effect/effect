import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { ranOf } from '@better-effect/zf-ports';
import type { Tool } from './tool-names.ts';

export interface Installation {
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly home: string;
  readonly locate: (name: string) => string | undefined;
  readonly active?: string | undefined;
  readonly npmRoot?: string | undefined;
}

export interface InstallPlan {
  readonly command: readonly string[];
  readonly detail: string;
}
type Mode = 'install' | 'update';

const PACKAGES = Object.freeze({
  claude: '@anthropic-ai/claude-code',
  codex: '@openai/codex',
  grok: '@xai-official/grok',
  opencode: '@opencode/cli',
} as const);
const PROBE_LIMIT_MS = 5000;

function fileAt(file: string): string | undefined {
  const found = settleSync(() => {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile() ? realpathSync(file) : undefined;
  });
  return found.kind === 'ok' ? found.value : undefined;
}

function locate(name: string): string | undefined {
  const files =
    process.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`] : [name];
  for (const folder of (process.env['PATH'] ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(folder) || folder.endsWith(path.join('node_modules', '.bin'))) continue;
    for (const file of files) {
      const match = fileAt(path.join(folder, file));
      if (match !== undefined) return match;
    }
  }
  return undefined;
}

function activeTool(tool: Tool): string | undefined {
  if (tool !== 'herdr') return locate(tool);
  const onPath = locate('herdr-app');
  if (onPath !== undefined || process.platform !== 'darwin') return onPath;
  const app = 'Applications/Herdr.app/Contents/MacOS/Herdr';
  return fileAt(path.join(homedir(), app)) ?? fileAt(`/${app}`);
}

export function toolPresent(tool: Tool): Op<boolean> {
  return op('machine-tool-present')(async () => Promise.resolve(activeTool(tool) !== undefined));
}

function manual(tool: Tool, source: string): InstallPlan {
  return {
    command: [],
    detail: `Use the original installer for ${tool}, then run pnpm contribute --doctor. See ${source}`,
  };
}

function supportsHerdr(tool: 'herdr' | 'hc', { platform, arch }: Installation): boolean {
  if (!['darwin', 'linux', 'win32'].includes(platform) || !['x64', 'arm64'].includes(arch))
    return false;
  if (platform === 'win32') return arch === 'x64';
  return platform !== 'darwin' || tool === 'hc' || arch === 'arm64';
}

function updateCore(active: string, home: string, fallback: InstallPlan): InstallPlan {
  const local =
    active === path.join(home, '.local/bin/herdr-core') ||
    active.startsWith(path.join(home, '.local/share/herdr-core') + path.sep) ||
    active.endsWith('\\Programs\\herdr-core\\hc.exe');
  return local
    ? { command: [active, 'update'], detail: 'Herdr core · vendor updater, latest user release' }
    : fallback;
}

function localApp(active: string, home: string): boolean {
  return (
    active.startsWith(path.join(home, 'Applications/Herdr.app') + path.sep) ||
    active.startsWith(path.join(home, '.local/share/herdr-app') + path.sep) ||
    active.endsWith('\\Programs\\herdr-app\\herdr-app.exe')
  );
}

function herdrPlan(tool: 'herdr' | 'hc', mode: Mode, host: Installation): InstallPlan {
  const part = tool === 'hc' ? 'core' : 'app';
  const fallback = manual(tool, `https://github.com/herdrdev/herdr-${part}#install`);
  if (!supportsHerdr(tool, host)) return fallback;
  if (mode === 'update') {
    const { active, home } = host;
    if (active === undefined) return fallback;
    if (tool === 'hc') return updateCore(active, home, fallback);
    if (!localApp(active, home)) return fallback;
  }
  return {
    command: [
      process.execPath,
      '--conditions=@better-effect/source',
      path.join(import.meta.dirname, 'tool-install-herdr.ts'),
      tool,
    ],
    detail: `https://releases.herdr.dev/${part}/ · SHA-256 pinned installer, latest user release${tool === 'herdr' ? ' (requires herdr-core)' : ''}`,
  };
}

function wingetPlan(
  tool: 'gh' | 'git',
  host: Installation,
  action: string,
): InstallPlan | undefined {
  const winget = host.locate('winget');
  if (host.platform === 'win32' && winget !== undefined) {
    return {
      command: [
        winget,
        action,
        '--exact',
        '--source',
        'winget',
        '--id',
        tool === 'git' ? 'Git.Git' : 'GitHub.cli',
      ],
      detail: 'WinGet · latest registered package, may require Windows approval',
    };
  }
  return undefined;
}

function systemPlan(tool: 'git' | 'gh', mode: Mode, host: Installation): InstallPlan {
  const source = tool === 'git' ? 'https://git-scm.com/downloads' : 'https://cli.github.com/';
  const action = mode === 'update' ? 'upgrade' : 'install';
  const windows = wingetPlan(tool, host, action);
  if (windows !== undefined) return windows;
  const brew = host.locate('brew');
  if (brew !== undefined && (mode === 'install' || host.active?.includes(`/Cellar/${tool}/`))) {
    return {
      command: [brew, action, tool],
      detail: 'Homebrew · latest formula in the active prefix',
    };
  }
  return linuxPlan(tool, mode, host, action) ?? manual(tool, source);
}

function linuxPlan(
  tool: 'git' | 'gh',
  mode: Mode,
  host: Installation,
  action: string,
): InstallPlan | undefined {
  if (host.platform === 'linux' && (mode === 'install' || host.active === `/usr/bin/${tool}`)) {
    const apt = host.locate('apt-get');
    if (apt !== undefined)
      return {
        command: [apt, 'install', ...(mode === 'update' ? ['--only-upgrade'] : []), tool],
        detail: 'APT · configured repositories, system package, requires administrator access',
      };
    const dnf = host.locate('dnf');
    if (dnf !== undefined)
      return {
        command: [dnf, action, tool],
        detail: 'DNF · configured repositories, system package, requires administrator access',
      };
  }
  return undefined;
}

function npmCommand(host: Installation): readonly string[] {
  const npm = host.locate('npm');
  if (npm === undefined) return [];
  if (host.platform !== 'win32') return [npm];
  const cli = fileAt(path.join(path.dirname(npm), 'node_modules/npm/bin/npm-cli.js'));
  return cli !== undefined ? [process.execPath, cli] : [];
}

export function planFor(tool: Tool, mode: Mode, host: Installation): InstallPlan {
  if (tool === 'git' || tool === 'gh') return systemPlan(tool, mode, host);
  if (tool === 'herdr' || tool === 'hc') return herdrPlan(tool, mode, host);
  return harnessPlan(tool, mode, host);
}

function npmOwns(tool: keyof typeof PACKAGES, active: string, host: Installation): boolean {
  const { npmRoot } = host;
  if (npmRoot === undefined || !path.isAbsolute(npmRoot)) return false;
  const folder = path.join(npmRoot, PACKAGES[tool]);
  return (
    active.startsWith(folder + path.sep) ||
    (host.platform === 'win32' &&
      active === path.join(path.dirname(npmRoot), `${tool}.cmd`) &&
      fileAt(path.join(folder, 'package.json')) !== undefined)
  );
}

function nativeHarness(tool: keyof typeof PACKAGES, active: string, home: string): boolean {
  const relative = path.relative(home, active).split(path.sep).join('/');
  switch (tool) {
    case 'claude':
      return relative.startsWith('.local/share/claude/versions/');
    case 'codex':
      return relative.startsWith('.codex/packages/standalone/releases/');
    case 'grok':
      return relative.startsWith('.grok/downloads/grok-');
    case 'opencode':
      return relative === '.opencode/bin/opencode';
  }
}

function harnessPlan(tool: keyof typeof PACKAGES, mode: Mode, host: Installation): InstallPlan {
  const npm = npmCommand(host);
  const name = PACKAGES[tool];
  const { active } = host;
  const fallback = manual(tool, `https://www.npmjs.com/package/${name}`);
  if (mode === 'update') {
    if (active === undefined) return fallback;
    if (nativeHarness(tool, active, host.home)) {
      return {
        command: [active, tool === 'opencode' ? 'upgrade' : 'update'],
        detail: `${tool} · latest native user release`,
      };
    }
    const brew = host.locate('brew');
    const cask = tool === 'claude' ? 'claude-code' : tool;
    if (brew !== undefined && active.includes(`/Caskroom/${cask}/`)) {
      return {
        command: [brew, 'upgrade', '--cask', cask],
        detail: 'Homebrew · latest installed cask',
      };
    }
    if (!npmOwns(tool, active, host)) return fallback;
  }
  if (npm.length === 0) return fallback;
  return {
    command: [...npm, 'install', '-g', `${name}@latest`],
    detail: `npm · ${name}@latest, global prefix, package install scripts may run`,
  };
}

export function installPlan(tool: Tool, mode: Mode): Op<InstallPlan> {
  return op('machine-install-plan')(async (ctx) => {
    const host: Installation = {
      platform: process.platform,
      arch: process.arch,
      home: homedir(),
      locate,
      active: activeTool(tool),
    };
    if (mode === 'install' || !Object.hasOwn(PACKAGES, tool)) return planFor(tool, mode, host);
    const [command, ...args] = npmCommand(host);
    if (command === undefined) return planFor(tool, mode, host);
    const root = await ctx.use(
      ranOf(
        execOf(process.env)({ command, args: [...args, 'root', '-g'], timeout: PROBE_LIMIT_MS }),
      ),
    );
    const npmRoot =
      root.kind === 'ran' && root.output.code === 0 ? root.output.stdout.trim() : undefined;
    return planFor(tool, mode, { ...host, npmRoot });
  });
}
