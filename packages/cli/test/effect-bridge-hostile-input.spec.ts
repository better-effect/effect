import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { op, panic, run } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { bridgeMajorOf, DEFAULT_BRIDGE_FILE, generateBridge } from '../src/bridge.ts';
import type { BridgeRequest } from '../src/bridge.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';
import type { Fs, Ports } from '../src/ports.ts';
import type { ProjectInfo } from '../src/types.ts';

afterAll(cleanupProjects);

function recordPorts(): { readonly ports: Ports; readonly calls: string[] } {
  const calls: string[] = [];
  const fs: Fs = {
    ...realPorts.fs,
    exists: async (path) => {
      calls.push(`exists:${path}`);
      await Promise.resolve();
      return false;
    },
    writeText: async (path) => {
      calls.push(`write:${path}`);
      await Promise.resolve();
    },
  };
  return { ports: { ...realPorts, fs }, calls };
}

async function defectOf(
  project: ProjectInfo,
  request: BridgeRequest,
  ports: Ports,
): Promise<unknown> {
  const result = await run(generateBridge(project, request, ports));
  return result.kind === 'defect' ? result.defect : new Error(`unexpected result: ${result.kind}`);
}

describe('cli/effect-bridge-hostile-input', () => {
  it('[EBR-26] a throwing request file getter escapes unchanged before any port call', async () => {
    const dir = await makeProject({});
    const expected = new Error('request file');
    const request: BridgeRequest = { major: 3 };
    Object.defineProperty(request, 'file', { get: () => panic(expected) });
    const recorded = recordPorts();
    expect(await defectOf(await projectInfo(dir), request, recorded.ports)).toBe(expected);
    expect(recorded.calls).toStrictEqual([]);
  });

  it('[EBR-27] a throwing request major getter escapes unchanged before any port call', async () => {
    const dir = await makeProject({});
    const expected = new Error('request major');
    const request: BridgeRequest = { major: 3 };
    Object.defineProperty(request, 'major', { get: () => panic(expected) });
    const recorded = recordPorts();
    expect(await defectOf(await projectInfo(dir), request, recorded.ports)).toBe(expected);
    expect(recorded.calls).toStrictEqual([]);
  });

  it('[EBR-28] a throwing project cwd getter escapes unchanged before any port call', async () => {
    const dir = await makeProject({});
    const expected = new Error('project cwd');
    const project = await projectInfo(dir);
    Object.defineProperty(project, 'cwd', { get: () => panic(expected) });
    const recorded = recordPorts();
    expect(await defectOf(project, { major: 3 }, recorded.ports)).toBe(expected);
    expect(recorded.calls).toStrictEqual([]);
  });

  it('[EBR-29] a changing request major is read once and the first value is used', async () => {
    const dir = await makeProject({});
    let reads = 0;
    const request: BridgeRequest = { major: 3 };
    Object.defineProperty(request, 'major', {
      get: () => {
        reads += 1;
        return reads === 1 ? 3 : 4;
      },
    });
    const result = await run(generateBridge(await projectInfo(dir), request, realPorts));
    expect(reads).toBe(1);
    expect(result.kind).toBe('ok');
    expect(result.kind === 'ok' ? result.value.major : undefined).toBe(3);
  });

  it('[EBR-30] a request proxy reads each key at most once', async () => {
    const dir = await makeProject({});
    const reads = new Map<PropertyKey, number>();
    const request = new Proxy<BridgeRequest>(
      { major: 3, file: 'custom.ts' },
      {
        get(_target, key) {
          reads.set(key, (reads.get(key) ?? 0) + 1);
          if (key === 'major') return 3;
          if (key === 'file') return 'custom.ts';
          return undefined;
        },
      },
    );
    const result = await run(generateBridge(await projectInfo(dir), request, realPorts));
    expect(result.kind).toBe('ok');
    expect([...reads.values()].every((count) => count <= 1)).toBe(true);
  });

  it('[EBR-31] a throwing package dependencies getter escapes unchanged', async () => {
    const expected = new Error('dependencies');
    const manifest: Readonly<Record<string, unknown>> = {};
    Object.defineProperty(manifest, 'dependencies', { get: () => panic(expected) });
    const result = await run(
      op('requireBridgeMajor')(async () => {
        await Promise.resolve();
        return requireBridgeMajor(manifest);
      }),
    );
    expect(result.kind).toBe('defect');
    if (result.kind === 'defect') expect(result.defect).toBe(expected);
  });

  it('[EBR-32] a changing effect entry is read once and selects its first major', () => {
    let reads = 0;
    const dependencies: Readonly<Record<string, unknown>> = {};
    Object.defineProperty(dependencies, 'effect', {
      get: () => {
        reads += 1;
        return reads === 1 ? '^3.0.0' : '^4.0.0';
      },
    });
    expect(requireBridgeMajor({ dependencies })).toBe(3);
    expect(reads).toBe(1);
  });

  it('[EBR-33] a package proxy reads each dependency field at most once', () => {
    const reads = new Map<PropertyKey, number>();
    const manifest = new Proxy<Readonly<Record<string, unknown>>>(
      {},
      {
        get(_target, key) {
          reads.set(key, (reads.get(key) ?? 0) + 1);
          return undefined;
        },
      },
    );
    requireBridgeMajor(manifest);
    expect([...reads.values()].every((count) => count <= 1)).toBe(true);
  });

  it('[EBR-34] a request proxy trap escapes unchanged before any port call', async () => {
    const dir = await makeProject({});
    const expected = new Error('request trap');
    const request = new Proxy<BridgeRequest>(
      { major: 3 },
      {
        get(_target, key) {
          if (key === 'file') return panic(expected);
          return key === 'major' ? 3 : undefined;
        },
      },
    );
    const recorded = recordPorts();
    expect(await defectOf(await projectInfo(dir), request, recorded.ports)).toBe(expected);
    expect(recorded.calls).toStrictEqual([]);
  });

  it('[EBR-35] a project proxy trap escapes unchanged before any port call', async () => {
    const dir = await makeProject({});
    const expected = new Error('project trap');
    const project = new Proxy(await projectInfo(dir), {
      get(_target, key) {
        if (key === 'importStyle') return panic(expected);
        if (key === 'cwd') return dir;
        if (key === 'tsconfig') return 'tsconfig.json';
        if (key === 'packageJson') return {};
        if (key === 'bundlerEntries') return [];
        if (key === 'extension') return '.ts';
        return undefined;
      },
    });
    const recorded = recordPorts();
    expect(await defectOf(project, { major: 3 }, recorded.ports)).toBe(expected);
    expect(recorded.calls).toStrictEqual([]);
  });

  it('[EBR-36] a project proxy reads cwd, import style and extension at most once', async () => {
    const dir = await makeProject({});
    const reads = new Map<PropertyKey, number>();
    const project = new Proxy(await projectInfo(dir), {
      get(_target, key) {
        reads.set(key, (reads.get(key) ?? 0) + 1);
        if (key === 'cwd') return dir;
        if (key === 'tsconfig') return 'tsconfig.json';
        if (key === 'packageJson') return {};
        if (key === 'bundlerEntries') return [];
        if (key === 'importStyle') return 'packages';
        if (key === 'extension') return '.ts';
        return undefined;
      },
    });
    const result = await run(generateBridge(project, { major: 3 }, realPorts));
    expect(result.kind).toBe('ok');
    expect(['cwd', 'importStyle', 'extension'].every((key) => (reads.get(key) ?? 0) <= 1)).toBe(
      true,
    );
  });

  it('[EBR-37] a changing project cwd writes only under the first directory', async () => {
    const first = await makeProject({});
    const second = await makeProject({});
    let reads = 0;
    const project = await projectInfo(first);
    Object.defineProperty(project, 'cwd', {
      get: () => {
        reads += 1;
        return reads === 1 ? first : second;
      },
    });
    const result = await run(generateBridge(project, { major: 3 }, realPorts));
    expect(result.kind).toBe('ok');
    expect(reads).toBe(1);
    expect((await lstat(join(first, DEFAULT_BRIDGE_FILE))).isFile()).toBe(true);
    await expect(lstat(join(second, DEFAULT_BRIDGE_FILE))).rejects.toThrow();
  });

  it('[EBR-38] a throwing later dependency field getter escapes unchanged', async () => {
    const expected = new Error('devDependencies');
    const manifest: Readonly<Record<string, unknown>> = { dependencies: {} };
    Object.defineProperty(manifest, 'devDependencies', { get: () => panic(expected) });
    const result = await run(
      op('requireBridgeMajor')(async () => {
        await Promise.resolve();
        return requireBridgeMajor(manifest);
      }),
    );
    expect(result.kind).toBe('defect');
    if (result.kind === 'defect') expect(result.defect).toBe(expected);
  });

  it('[EBR-39] a changing dependencies object is read once', () => {
    let reads = 0;
    const manifest: Readonly<Record<string, unknown>> = {};
    Object.defineProperty(manifest, 'dependencies', {
      get: () => {
        reads += 1;
        return { effect: reads === 1 ? '^3.0.0' : '^4.0.0' };
      },
    });
    expect(requireBridgeMajor(manifest)).toBe(3);
    expect(reads).toBe(1);
  });

  it('[EBR-40] a throwing filesystem getter escapes unchanged before any port call', async () => {
    const dir = await makeProject({});
    const expected = new Error('fs getter');
    const ports: Ports = { ...realPorts };
    Object.defineProperty(ports, 'fs', { get: () => panic(expected) });
    expect(await defectOf(await projectInfo(dir), { major: 3 }, ports)).toBe(expected);
  });

  it('[EBR-48] a filesystem proxy trap escapes unchanged before any file operation', async () => {
    const dir = await makeProject({});
    const expected = new Error('fs proxy');
    const recorded = recordPorts();
    const ports = new Proxy<Ports>(recorded.ports, {
      get(target, key) {
        if (key === 'fs') return panic(expected);
        if (key === 'exec') return target.exec;
        if (key === 'git') return target.git;
        return undefined;
      },
    });
    expect(await defectOf(await projectInfo(dir), { major: 3 }, ports)).toBe(expected);
    expect(recorded.calls).toStrictEqual([]);
  });

  it('[EBR-49] a changing filesystem getter uses its first port only', async () => {
    const dir = await makeProject({});
    const first = recordPorts();
    const second = recordPorts();
    let reads = 0;
    const ports: Ports = { ...realPorts };
    Object.defineProperty(ports, 'fs', {
      get: () => {
        reads += 1;
        return reads === 1 ? first.ports.fs : second.ports.fs;
      },
    });
    const result = await run(generateBridge(await projectInfo(dir), { major: 3 }, ports));
    expect(result.kind).toBe('ok');
    expect(reads).toBe(1);
    expect(first.calls.length).toBeGreaterThan(0);
    expect(second.calls).toStrictEqual([]);
  });

  it('[EBR-50] a ports proxy reads fs once and never reads exec or git', async () => {
    const dir = await makeProject({});
    const reads = new Map<PropertyKey, number>();
    const ports = new Proxy<Ports>(realPorts, {
      get(_target, key) {
        reads.set(key, (reads.get(key) ?? 0) + 1);
        if (key === 'fs') return realPorts.fs;
        if (key === 'exec') return realPorts.exec;
        if (key === 'git') return realPorts.git;
        return undefined;
      },
    });
    const result = await run(generateBridge(await projectInfo(dir), { major: 3 }, ports));
    expect(result.kind).toBe('ok');
    expect(reads.get('fs')).toBe(1);
    expect(reads.get('exec') ?? 0).toBe(0);
    expect(reads.get('git') ?? 0).toBe(0);
  });
});

function requireBridgeMajor(manifest: Readonly<Record<string, unknown>>): number | undefined {
  return bridgeMajorOf(manifest);
}
