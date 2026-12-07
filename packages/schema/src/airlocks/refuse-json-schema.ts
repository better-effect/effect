import { err, unwrap } from '@better-effect/core';

function refuse(message: string): never {
  return unwrap<never, TypeError>(err(new TypeError(message)));
}

export function refuseTarget(target: string): never {
  return refuse(`jsonSchema: unsupported target '${target}'`);
}

export function refuseNoJsonSchema(vendor: string): never {
  return refuse(`jsonSchema: the '${vendor}' validator does not implement Standard JSON Schema`);
}
