import { isFunction, propertyOf } from '../guards.ts';
import { panic } from '../panic.ts';

const NO_PROCESS_MESSAGE = 'runMain: this runtime has no process object';

export interface HostProcess {
  exitCode?: number | string | null | undefined;
  on: (event: string, listener: () => void) => unknown;
  off: (event: string, listener: () => void) => unknown;
  exit: (code?: number) => unknown;
}

function isHostProcess(value: unknown): value is HostProcess {
  return (
    propertyOf(value, 'on', isFunction) !== undefined &&
    propertyOf(value, 'off', isFunction) !== undefined &&
    propertyOf(value, 'exit', isFunction) !== undefined
  );
}

export function currentHost(): HostProcess {
  const candidate: unknown = Reflect.get(globalThis, 'process');
  if (!isHostProcess(candidate)) {
    return panic(new TypeError(NO_PROCESS_MESSAGE));
  }
  return candidate;
}
