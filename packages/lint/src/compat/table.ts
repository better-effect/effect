import { notImplemented } from '@better-effect/kernel';

export interface CompatPiece {
  readonly id: string;
  readonly ruleId: string;
  readonly written: string;
  readonly message: string;
  readonly docPage: string;
  readonly emitter: string;
  readonly reportText: string;
  readonly decisions: readonly string[];
}

export const compatTable = (): readonly CompatPiece[] => {
  return notImplemented();
};

export const compatDeprecatedText = (): string => {
  return notImplemented();
};

export const compatMarker: (id: string) => string | undefined = notImplemented;
