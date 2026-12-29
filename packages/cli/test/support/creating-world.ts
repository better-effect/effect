import { NamedError } from '@better-effect/core';
import type { Fs } from '../../src/ports.ts';
import type { FakeWorld } from './fake-ports.ts';

class TakenError extends NamedError('TakenError')<{
  readonly message: string;
  readonly code: string;
}> {}

function creatingFs(fs: Fs): Fs {
  return {
    ...fs,
    createText: async (path, content) =>
      (await fs.exists(path))
        ? Promise.reject(new TakenError({ message: `EEXIST: ${path}`, code: 'EEXIST' }))
        : fs.writeText(path, content),
    createDir: async (path) => !(await fs.exists(path)),
  };
}

export function creatingWorld(world: FakeWorld): FakeWorld {
  const { ports } = world;
  return { ...world, ports: { ...ports, fs: creatingFs(ports.fs) } };
}
