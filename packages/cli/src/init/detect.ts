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

export function detectLayout(snapshot: ProjectSnapshot): Detection {
  throw notImplemented(snapshot);
}

export function detectPlatform(snapshot: ProjectSnapshot): Detection {
  throw notImplemented(snapshot);
}

export function detectReact(snapshot: ProjectSnapshot): Detection {
  throw notImplemented(snapshot);
}
