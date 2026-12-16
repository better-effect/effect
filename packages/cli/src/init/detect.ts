import { isRecord } from '@better-effect/kernel/guards';

export type DetectionId = 'layout' | 'platform' | 'react';

export interface Detection {
  readonly id: DetectionId;
  readonly value: string;
  readonly evidence: string;
  readonly source: 'detected' | 'override';
}

export interface ProjectSnapshot {
  readonly files: readonly string[];
  readonly manifest: Readonly<Record<string, unknown>>;
}

export const NOT_DETECTED = 'not detected';

export const LAYOUT_VALUES: readonly string[] = Object.freeze(['monorepo', 'single-app']);

export const PLATFORM_VALUES: readonly string[] = Object.freeze(['fastly', 'akamai', 'none']);

export const REACT_VALUES: readonly string[] = Object.freeze(['tanstack-query', 'plain', 'none']);

export const MONOREPO_FILES: readonly string[] = Object.freeze([
  // oxlint-disable-next-line @better-effect/no-repo-paths -- a marker file that the user project may hold, not a file of this repository
  'pnpm-workspace.yaml',
  // oxlint-disable-next-line @better-effect/no-repo-paths -- a marker file that the user project may hold, not a file of this repository
  'nx.json',
  'turbo.json',
]);

export const WORKSPACES_MARKER = 'a workspaces field in package.json';

export const FASTLY_FILE = 'fastly.toml';

export const FASTLY_PACKAGE = '@fastly/js-compute';

export const AKAMAI_FILE = 'bundle.json';

export const REACT_PACKAGE = 'react';

export const QUERY_PACKAGE = '@tanstack/react-query';

export const DEPENDENCY_FIELDS: readonly string[] = Object.freeze([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
]);

export function dependencyNames(manifest: ProjectSnapshot['manifest']): readonly string[] {
  return DEPENDENCY_FIELDS.flatMap((field) => {
    const held = manifest[field];
    return isRecord(held) ? Object.keys(held) : [];
  });
}

function detection(id: DetectionId, value: string, evidence: string): Detection {
  return { id, value, evidence, source: 'detected' };
}

function presentIn(names: readonly string[], markers: readonly string[]): readonly string[] {
  return markers.filter((marker) => names.includes(marker));
}

export function detectLayout(snapshot: ProjectSnapshot): Detection {
  const workspaces = snapshot.manifest['workspaces'];
  const field = Array.isArray(workspaces) || isRecord(workspaces) ? [WORKSPACES_MARKER] : [];
  const found = [...presentIn(snapshot.files, MONOREPO_FILES), ...field];
  if (found.length > 0) return detection('layout', 'monorepo', found.join(', '));
  const looked = [...MONOREPO_FILES, WORKSPACES_MARKER].join(', ');
  return detection('layout', 'single-app', `none of ${looked}`);
}

export function detectPlatform(snapshot: ProjectSnapshot): Detection {
  const fastly = [
    ...presentIn(snapshot.files, [FASTLY_FILE]),
    ...presentIn(dependencyNames(snapshot.manifest), [FASTLY_PACKAGE]),
  ];
  const akamai = presentIn(snapshot.files, [AKAMAI_FILE]);
  const found = [...fastly, ...akamai].join(', ');
  if (fastly.length > 0) return detection('platform', 'fastly', found);
  if (akamai.length > 0) return detection('platform', 'akamai', found);
  const looked = [FASTLY_FILE, FASTLY_PACKAGE, AKAMAI_FILE].join(', ');
  return detection('platform', NOT_DETECTED, `none of ${looked}`);
}

export function detectReact(snapshot: ProjectSnapshot): Detection {
  const names = dependencyNames(snapshot.manifest);
  if (!names.includes(REACT_PACKAGE)) {
    return detection('react', NOT_DETECTED, `no ${REACT_PACKAGE} dependency`);
  }
  if (!names.includes(QUERY_PACKAGE)) return detection('react', 'plain', REACT_PACKAGE);
  return detection('react', 'tanstack-query', `${REACT_PACKAGE}, ${QUERY_PACKAGE}`);
}
