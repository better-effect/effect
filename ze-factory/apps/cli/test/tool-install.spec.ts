import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { planFor } from '../src/tool-install.ts';
import type { Installation } from '../src/tool-install.ts';
import { installHerdr } from '../src/tool-install-herdr.ts';
import type { Exec } from '@better-effect/zf-ports';

const linux: Installation = {
  platform: 'linux',
  arch: 'x64',
  home: '/home/user',
  locate: (name) => (name === 'npm' ? '/usr/bin/npm' : undefined),
};

describe('machine tool installation plans', () => {
  it('uses the official npm packages without evaluating a shell', () => {
    for (const [tool, name] of [
      ['claude', '@anthropic-ai/claude-code'],
      ['codex', '@openai/codex'],
      ['grok', '@xai-official/grok'],
      ['opencode', '@opencode/cli'],
    ] as const) {
      expect(planFor(tool, 'install', linux).command).toEqual([
        '/usr/bin/npm',
        'install',
        '-g',
        `${name}@latest`,
      ]);
    }
  });

  it('avoids installing Windows npm shims that the host cannot launch', () => {
    const plan = planFor('codex', 'install', { ...linux, platform: 'win32' });
    expect(plan.command).toEqual([]);
    expect(plan.detail).toContain('codex.exe');
  });

  it('updates only a recognized installation and keeps the original channel', () => {
    expect(
      planFor('codex', 'update', { ...linux, active: '/home/user/bin/codex' }).command,
    ).toEqual([]);
    const owned = {
      ...linux,
      npmRoot: '/opt/lib/node_modules',
      active: '/opt/lib/node_modules/@openai/codex/bin/codex.js',
    };
    expect(planFor('codex', 'update', owned).command).toContain('@openai/codex@latest');
    expect(
      planFor('codex', 'update', {
        ...owned,
        active: '/opt/lib/node_modules/@openai/codex-extra/bin/codex.js',
      }).command,
    ).toEqual([]);
    expect(
      planFor('codex', 'update', { ...owned, npmRoot: '/usr/lib/node_modules' }).command,
    ).toEqual([]);
  });

  it('leaves native user installations with their own updater', () => {
    for (const [tool, binary, action] of [
      ['claude', '.local/share/claude/versions/1', 'update'],
      ['codex', '.codex/packages/standalone/releases/1/bin/codex', 'update'],
      ['grok', '.grok/downloads/grok-1', 'update'],
      ['opencode', '.opencode/bin/opencode', 'upgrade'],
    ] as const) {
      const active = `${linux.home}/${binary}`;
      expect(planFor(tool, 'update', { ...linux, active }).command).toEqual([active, action]);
    }
  });

  it('routes official Herdr installs through the pinned installer and updates hc in place', () => {
    for (const tool of ['hc', 'herdr'] as const) {
      expect(planFor(tool, 'install', linux).command.at(-1)).toBe(tool);
    }
    const active = '/home/user/.local/bin/herdr-core';
    expect(planFor('hc', 'update', { ...linux, active }).command).toEqual([active, 'update']);
    expect(planFor('hc', 'update', { ...linux, active: '/usr/bin/hc' }).command).toEqual([]);
    expect(planFor('herdr', 'install', { ...linux, platform: 'darwin' }).command).toEqual([]);
  });

  it('never runs a downloaded script whose digest has changed', async () => {
    const commands: string[] = [];
    const exec: Exec = (input) =>
      op('test-fetch')(async () => {
        commands.push(input.command);
        return Promise.resolve({ code: 0, stdout: 'echo modified', stderr: '' });
      });
    const result = await run(installHerdr('hc', exec));
    expect(result.kind).toBe('failure');
    expect(commands).toHaveLength(1);
  });

  it('offers platform tools without requesting elevated privileges', () => {
    const locate = (name: string) => `/tools/${name}`;
    expect(planFor('gh', 'install', { ...linux, platform: 'darwin', locate }).command).toEqual([
      '/tools/brew',
      'install',
      'gh',
    ]);
    expect(planFor('git', 'install', { ...linux, platform: 'win32', locate }).command).toContain(
      'Git.Git',
    );
    expect(planFor('git', 'install', linux).command).toEqual([]);
  });
});
