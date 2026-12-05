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

export function defaultTools(root: string): Tools {
  throw notImplemented(root);
}

export function main(
  args: readonly string[],
  root: string,
  tools: Tools,
  env: Environment,
): Promise<number> {
  throw notImplemented(args, root, tools, env);
}
