import type { PackageOptions } from './package-options.ts';
import { rootPrefix, toJSON } from './templates.ts';

export function project(options: PackageOptions): string {
  const { layout } = options;
  const plugin = options.kind === 'plugin';
  const kit = options.kind === 'kit';
  const libraryTags = kit ? ['scope:kit', 'type:kit'] : ['scope:lib', `type:${options.kind}`];
  const tags = plugin ? ['scope:tooling', 'type:plugin'] : libraryTags;
  const base = {
    build: {
      executor: 'nx:run-commands',
      options: { command: 'rslib build', cwd: '{projectRoot}' },
    },
    test: {
      executor: 'nx:run-commands',
      options: { command: 'rstest run', cwd: '{projectRoot}' },
    },
    lint: {
      executor: 'nx:run-commands',
      options: {
        commands: ['oxlint {projectRoot}', 'eslint {projectRoot}'],
        parallel: false,
      },
    },
  };
  const sizeCheck = `node --conditions=@better-effect/source ${layout.sizeCheckScript} ${options.name}`;
  const size = kit
    ? {
        executor: 'nx:run-commands',
        options: { command: sizeCheck },
        dependsOn: ['build', '^build'],
        inputs: ['production', '^production', 'sizeCheckFiles'],
      }
    : { executor: 'nx:run-commands', options: { command: sizeCheck } };
  const apiReport = `node --conditions=@better-effect/source ${layout.apiReportScript} ${options.name}`;
  const reportTargets = {
    'api-report': { executor: 'nx:run-commands', options: { command: apiReport } },
    'api-report-write': {
      executor: 'nx:run-commands',
      options: { command: `${apiReport} --write` },
    },
  };
  const distScan = {
    executor: 'nx:run-commands',
    options: { command: `node ${layout.distScanScript} ${options.name}` },
  };
  return toJSON({
    name: options.name,
    $schema: `${rootPrefix(layout)}node_modules/nx/schemas/project-schema.json`,
    projectType: 'library',
    sourceRoot: `${layout.packagesFolder}/${options.name}/src`,
    tags,
    implicitDependencies: ['!tools'],
    targets: {
      ...base,
      ...(plugin ? {} : { size }),
      ...(kit ? {} : reportTargets),
      'dist-scan': distScan,
    },
  });
}
