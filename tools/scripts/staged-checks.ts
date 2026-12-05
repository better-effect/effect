/* eslint-disable @better-effect/no-generic-error, @typescript-eslint/no-unused-vars -- RED stub: GREEN replaces every body (docs/process.md, RED scope) */
export type Environment = Readonly<Record<string, string | undefined>>;

export type ToolRun =
  | { readonly kind: 'done'; readonly status: number }
  | { readonly kind: 'missing'; readonly detail: string };

export type TextRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'missing'; readonly detail: string };

export interface Tools {
  readonly format: (files: readonly string[]) => Promise<ToolRun>;
  readonly formatText: (file: string, text: string) => Promise<TextRun>;
  readonly oxlint: (files: readonly string[]) => Promise<ToolRun>;
  readonly rslint: (files: readonly string[]) => Promise<ToolRun>;
}

export function defaultTools(_root: string): Tools {
  throw new Error('not implemented');
}

export function main(
  _args: readonly string[],
  _root: string,
  _tools: Tools,
  _env: Environment,
): Promise<number> {
  throw new Error('not implemented');
}
