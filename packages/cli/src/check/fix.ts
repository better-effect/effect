import type { Ports } from '../ports.ts';

export interface FileEdit {
  readonly file: string;
  readonly text: string;
}

export interface FixContext {
  readonly cwd: string;
  readonly ports: Ports;
  readonly read: (file: string) => Promise<string | undefined>;
}

export interface FixGenerator {
  readonly id: string;
  readonly generate: (context: FixContext) => Promise<readonly FileEdit[]>;
}

export interface CheckInteraction {
  readonly interactive: boolean;
  readonly ask: (question: string) => Promise<string>;
}

export interface CheckFixHooks {
  readonly interaction?: CheckInteraction;
  readonly generators?: readonly FixGenerator[];
}

export interface MechanicalFixes {
  readonly texts: ReadonlyMap<string, string>;
  readonly producers: ReadonlyMap<string, readonly string[]>;
  readonly originals: ReadonlyMap<string, string | undefined>;
  readonly targets: ReadonlyMap<string, string>;
}

export type AppliedFixes =
  | { readonly written: true; readonly lines: readonly string[] }
  | { readonly written: false; readonly changed: readonly string[] };

export const collectMechanicalFixes: (
  cwd: string,
  ports: Ports,
  generators: readonly FixGenerator[],
) => Promise<MechanicalFixes> = () => {
  throw new Error('not implemented');
};

export const applyMechanicalFixes: (
  cwd: string,
  ports: Ports,
  fixes: MechanicalFixes,
) => Promise<AppliedFixes> = () => {
  throw new Error('not implemented');
};
