import { describe, expect, it } from '@rstest/core';
import { NOT_DETECTED, detectLayout, detectPlatform, detectReact } from '../src/init/detect.ts';
import type { Detection, DetectionId, ProjectSnapshot } from '../src/init/detect.ts';

type Manifest = ProjectSnapshot['manifest'];

const snapshot = (files: readonly string[], manifest: Manifest = {}): ProjectSnapshot => ({
  files: [...files, 'package.json'],
  manifest,
});

function expectDetected(
  found: Detection,
  id: DetectionId,
  value: string,
  evidence: readonly string[],
): void {
  expect(found).toMatchObject({ id, value, source: 'detected' });
  for (const marker of evidence) {
    expect(found.evidence).toContain(marker);
  }
}

const react = { react: '19.0.0' };
const query = { '@tanstack/react-query': '5.0.0' };
const compute = { '@fastly/js-compute': '3.0.0' };

describe('[init-detect] layout', () => {
  it('[IN-01] a pnpm-workspace.yaml makes the layout a monorepo and names the file', () => {
    const found = detectLayout(snapshot(['pnpm-workspace.yaml']));
    expectDetected(found, 'layout', 'monorepo', ['pnpm-workspace.yaml']);
  });

  it('[IN-02] nx.json makes it a monorepo', () => {
    expectDetected(detectLayout(snapshot(['nx.json'])), 'layout', 'monorepo', ['nx.json']);
  });

  it('[IN-03] turbo.json makes it a monorepo', () => {
    expectDetected(detectLayout(snapshot(['turbo.json'])), 'layout', 'monorepo', ['turbo.json']);
  });

  it('[IN-04] a workspaces array makes it a monorepo', () => {
    const found = detectLayout(snapshot([], { workspaces: ['apps/*'] }));
    expectDetected(found, 'layout', 'monorepo', ['workspaces']);
  });

  it('[IN-05] a workspaces object with packages makes it a monorepo', () => {
    const found = detectLayout(snapshot([], { workspaces: { packages: ['apps/*'] } }));
    expectDetected(found, 'layout', 'monorepo', ['workspaces']);
  });

  it('[IN-06] no marker gives single-app', () => {
    expectDetected(detectLayout(snapshot([], { name: 'app' })), 'layout', 'single-app', []);
  });

  it('[IN-27] a workspaces field that is not an array or object does not make a monorepo', () => {
    for (const workspaces of ['apps/*', 3, true, null]) {
      const found = detectLayout(snapshot([], { workspaces }));
      expectDetected(found, 'layout', 'single-app', []);
    }
  });
});

describe('[init-detect] platform', () => {
  it('[IN-07] fastly.toml gives fastly', () => {
    const found = detectPlatform(snapshot(['fastly.toml']));
    expectDetected(found, 'platform', 'fastly', ['fastly.toml']);
  });

  it('[IN-08] @fastly/js-compute in devDependencies gives fastly', () => {
    const found = detectPlatform(snapshot([], { devDependencies: compute }));
    expectDetected(found, 'platform', 'fastly', ['@fastly/js-compute']);
  });

  it('[IN-09] bundle.json gives akamai', () => {
    const found = detectPlatform(snapshot(['bundle.json']));
    expectDetected(found, 'platform', 'akamai', ['bundle.json']);
  });

  it('[IN-10] no marker gives platform not detected', () => {
    const found = detectPlatform(snapshot(['nx.json'], { dependencies: react }));
    expectDetected(found, 'platform', NOT_DETECTED, []);
  });

  it('[IN-26] fastly wins when fastly and akamai markers both exist and the line lists both', () => {
    const found = detectPlatform(snapshot(['fastly.toml', 'bundle.json']));
    expectDetected(found, 'platform', 'fastly', ['fastly.toml', 'bundle.json']);
  });
});

describe('[init-detect] react', () => {
  it('[IN-11] react plus @tanstack/react-query gives tanstack-query', () => {
    const found = detectReact(snapshot([], { dependencies: { ...react, ...query } }));
    expectDetected(found, 'react', 'tanstack-query', ['@tanstack/react-query']);
  });

  it('[IN-12] react alone gives plain', () => {
    const found = detectReact(snapshot([], { dependencies: react }));
    expectDetected(found, 'react', 'plain', ['react']);
  });

  it('[IN-13] the query library without react gives not detected', () => {
    const found = detectReact(snapshot([], { dependencies: query }));
    expectDetected(found, 'react', NOT_DETECTED, []);
  });

  it('[IN-14] a dependency in peerDependencies counts', () => {
    for (const field of ['peerDependencies', 'optionalDependencies']) {
      const found = detectReact(snapshot([], { [field]: react }));
      expectDetected(found, 'react', 'plain', ['react']);
    }
  });
});
