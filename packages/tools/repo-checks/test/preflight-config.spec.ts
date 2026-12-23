import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { preflightSettingsOf } from '@better-effect/tools-preflight/settings';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const CONFIG_FILE = 'tools/config/preflight/preflight.json';
const PROJECT_FILE = 'packages/tools/preflight/project.json';
const ROOT_MANIFEST = 'package.json';

function settings() {
  return preflightSettingsOf(path.join(REPO_ROOT, CONFIG_FILE));
}

describe('[preflight-config] the preflight groups of this repository', () => {
  it('[PF-15] lists the four command groups and never skips the Nx cache', () => {
    const groups = settings()?.groups ?? [];
    expect(groups.map((group) => group.name)).toEqual([
      'build-lint',
      'affected',
      'repository',
      'no-stubs',
    ]);
    for (const group of groups) {
      expect(group.command).toBe('pnpm');
      expect(group.args).not.toContain('--skip-nx-cache');
      expect(group.args[0]).toBe('nx');
    }
  });

  it('[PF-16] compares the affected projects with origin/main on the CI targets', () => {
    const affected = settings()?.groups.find((group) => group.name === 'affected')?.args ?? [];
    expect(affected).toContain('--base=origin/main');
    expect(affected).toContain('lint,typecheck,test,e2e,build,size,dist-scan,api-report');
  });

  it('[PF-17] runs the stub check in error mode only', () => {
    const groups = settings()?.groups ?? [];
    expect(groups.find((group) => group.name === 'no-stubs')?.env).toEqual({ STUBS: 'error' });
    const others = groups.filter((group) => group.name !== 'no-stubs');
    expect(others.every((group) => group.env['STUBS'] === undefined)).toBe(true);
  });

  it('[PF-18] the run target passes the config file and the root script calls the target', () => {
    const project = readFileSync(path.join(REPO_ROOT, PROJECT_FILE), 'utf8');
    expect(project).toContain(`--config ${CONFIG_FILE}`);
    const manifest = readFileSync(path.join(REPO_ROOT, ROOT_MANIFEST), 'utf8');
    expect(manifest).toContain('"preflight": "nx run tools-preflight:run"');
  });

  it('[PF-19] the repository group runs generated-paths and every target of the action repository-gates', () => {
    const repository = settings()?.groups.find((group) => group.name === 'repository');
    expect(repository).toBeDefined();
    const args = repository?.args ?? [];
    const targetIndex = args.indexOf('-t');
    const configured = args[targetIndex + 1]?.split(',') ?? [];
    const guide = readFileSync(
      path.join(REPO_ROOT, 'ai-sdlc/repository/setup/build.md'),
      'utf8',
    );
    const match = /^- `repository-gates`: `pnpm nx run-many -t ([\w,-]+) -p tools`[^\n]*$/m.exec(
      guide,
    );
    expect(match).not.toBeNull();
    const documented = match?.[1]?.split(',') ?? [];
    const message = `configured: ${configured.join(',')}; documented: ${documented.join(',')}`;
    expect(configured, message).toEqual(
      expect.arrayContaining([
        ...documented,
        'generated-paths',
        'lint-api',
        'docs-samples',
      ]),
    );
  });
});
