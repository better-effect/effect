import { ZE_FACTORY_ROOT } from './ze-factory-tags.ts';
import { readPackages, readSource, sourceFilesOf, specifiersOf } from './ze-factory-scan.ts';
import type { ZfPackage } from './ze-factory-scan.ts';

const PACKAGE_PREFIX = '@better-effect/zf-';
const DOMAIN_GROUP = 'domain';
const DIRECTOR_FOLDER = 'domain/director';
const DOMAIN_ORDER: readonly string[] = Object.freeze([
  'heavy-queue',
  'process-rules',
  'state',
  'run-report',
  'eligibility',
  'claims',
  'worktrees',
  'gates',
  'work-order',
  'effects',
  'sessions',
  'team-log',
  'jobs',
  'director',
]);
const SIBLING_GROUPS: readonly string[] = Object.freeze(['harnesses', 'adapters', 'jobs']);
const DIRECTOR_FORBIDDEN_GROUPS: readonly string[] = Object.freeze([
  'adapters',
  'harnesses',
  'apps',
  'jobs',
]);
const CONTRACT_GROUP = 'contracts';
const CONTRACT_FORBIDDEN_GROUPS: readonly string[] = Object.freeze([
  'support',
  'domain',
  'adapters',
  'apps',
  'harnesses',
  'jobs',
]);
const TOOLS_PREFIX = '@better-effect/tools-';
const NODE_IO = /^(?:node:)?(?:fs|child_process|net)(?:\/.*)?$/u;

function groupOfName(packages: readonly ZfPackage[], name: string): string | undefined {
  return packages.find((found) => found.name === name)?.group;
}

export function domainOrderProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  const packages = readPackages(root);
  return packages
    .filter((found) => found.group === DOMAIN_GROUP)
    .flatMap((found) => {
      const rank = DOMAIN_ORDER.indexOf(found.short);
      if (rank === -1)
        return [`ze-factory/${found.folder}: the package is not in the domain order`];
      const missing = found.hasDependencies
        ? []
        : [`ze-factory/${found.folder}: package.json has no dependencies field`];
      const later = found.dependencies
        .filter((name) => name.startsWith(PACKAGE_PREFIX))
        .map((name) => name.slice(PACKAGE_PREFIX.length))
        .filter((short) => DOMAIN_ORDER.indexOf(short) >= rank)
        .filter((short) => groupOfName(packages, `${PACKAGE_PREFIX}${short}`) === DOMAIN_GROUP)
        .map(
          (short) =>
            `ze-factory/${found.folder}: depends on zf-${short}, which is not earlier in the domain order`,
        );
      return [...missing, ...later];
    });
}

export function siblingProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  const packages = readPackages(root);
  return packages
    .filter((found) => SIBLING_GROUPS.includes(found.group))
    .flatMap((found) =>
      found.dependencies
        .filter((name) => groupOfName(packages, name) === found.group && name !== found.name)
        .map(
          (name) =>
            `ze-factory/${found.folder}: a ${found.group} package depends on the same-group package ${name}`,
        ),
    );
}

const JOB_GROUP = 'jobs';
const RUNTIME_FOLDER = 'domain/jobs';
const RUNTIME_NAME = `${PACKAGE_PREFIX}jobs`;

export function jobRuntimeProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  const jobs = readPackages(root).filter((found) => found.group === JOB_GROUP);
  const linked = jobs
    .filter((found) => found.runtimeDependencies.includes(RUNTIME_NAME))
    .map((found) => `ze-factory/${found.folder}: depends on ${RUNTIME_NAME} at run time`);
  const names = jobs.map((found) => found.folder.slice(JOB_GROUP.length + 1));
  const named = sourceFilesOf(root, RUNTIME_FOLDER)
    .filter((file) => !file.includes('/src/testkit/'))
    .flatMap((file) => {
      const source = readSource(root, file);
      if (source.kind === 'unreadable') return [`ze-factory/${file}: the file cannot be read`];
      return names
        .filter((name) => source.text.includes(`'${name}'`))
        .map((name) => `ze-factory/${file}: names the job ${name}`);
    });
  return [...linked, ...named];
}

export function directorProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  const packages = readPackages(root);
  const director = packages.find((found) => found.folder === DIRECTOR_FOLDER);
  if (director === undefined) return [`ze-factory/${DIRECTOR_FOLDER}: the package is missing`];
  const forbidden = director.dependencies
    .filter((name) => DIRECTOR_FORBIDDEN_GROUPS.includes(groupOfName(packages, name) ?? ''))
    .map(
      (name) =>
        `ze-factory/${DIRECTOR_FOLDER}: depends on ${name}, a ${groupOfName(packages, name) ?? ''} package`,
    );
  const imports = sourceFilesOf(root, DIRECTOR_FOLDER).flatMap((file) => {
    const source = readSource(root, file);
    if (source.kind === 'unreadable') return [`ze-factory/${file}: the file cannot be read`];
    return specifiersOf(source.text)
      .filter((specifier) => NODE_IO.test(specifier))
      .map((specifier) => `ze-factory/${file}: imports ${specifier}`);
  });
  return [...forbidden, ...imports];
}

export function contractDependencyProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  const packages = readPackages(root);
  return packages
    .filter((found) => found.group === CONTRACT_GROUP)
    .flatMap((found) =>
      found.runtimeDependencies
        .filter((name) => {
          const group = groupOfName(packages, name);
          return name.startsWith(TOOLS_PREFIX) || CONTRACT_FORBIDDEN_GROUPS.includes(group ?? '');
        })
        .map((name) => {
          const group = groupOfName(packages, name) ?? 'tools';
          return `ze-factory/${found.folder}: depends on ${name}, a ${group} package, at run time`;
        }),
    );
}
