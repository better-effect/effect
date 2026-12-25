import { CLI_VERSION } from './upgrade/run.ts';

const VERSION_LINE = Object.freeze(/^\/\/ better-effect template ([\w.+-]+)[ \t\r]*$/m);

export function withVersionLine(text: string): string {
  return `// better-effect template ${CLI_VERSION}\n${text}`;
}

export function templateVersionOf(source: string): string | undefined {
  return VERSION_LINE.exec(source.startsWith('\uFEFF') ? source.slice(1) : source)?.[1];
}
