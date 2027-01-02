export const lines = (...rows: string[]): string => rows.join('\n');
export const CORE = "import { airlock, NamedError } from '@better-effect/core';";
export const CORE_NS = "import * as core from '@better-effect/core';";
export const lock = (name: string, classify: string): string =>
  `export const ${name} = airlock({ classify: ${classify} });`;
