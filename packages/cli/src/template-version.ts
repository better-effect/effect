import { CLI_VERSION } from './upgrade/run.ts';
import type { GeneratedModuleId } from './types.ts';

const VERSION_LINE = Object.freeze(
  /^\/\/ better-effect template (?:airlocks|src)\/[\w-]+\.ts ([\w.+-]+)[ \t\r]*$/m,
);

export function hasVersionLine(id: GeneratedModuleId): boolean {
  return !id.startsWith('src/migrated/');
}

export function withVersionLine(recipe: GeneratedModuleId, text: string): string {
  return `// better-effect template ${recipe} ${CLI_VERSION}\n${text}`;
}

export function templateVersionOf(source: string): string | undefined {
  return VERSION_LINE.exec(source.startsWith('\uFEFF') ? source.slice(1) : source)?.[1];
}
