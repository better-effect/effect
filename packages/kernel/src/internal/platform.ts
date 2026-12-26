import { isFunction, isRecordOrArray } from '../guards.ts';
import { panic } from '../panic.ts';

type PlatformFeature =
  | 'AbortController'
  | 'AbortSignal.any'
  | 'AbortSignal.prototype.throwIfAborted';

function memberOf(owner: unknown, name: string): unknown {
  return isFunction(owner) || isRecordOrArray(owner) ? Reflect.get(owner, name) : undefined;
}

function platformValue(feature: PlatformFeature): unknown {
  let value: unknown = globalThis;
  for (const name of feature.split('.')) value = memberOf(value, name);
  return value;
}

export function requireFeature(feature: PlatformFeature, neededBy: string): void {
  if (isFunction(platformValue(feature))) return;
  panic(
    new TypeError(
      `${neededBy} needs ${feature}, which this platform does not have. Fix: add import '@better-effect/core/shim' as the first import of the entry file`,
    ),
  );
}
