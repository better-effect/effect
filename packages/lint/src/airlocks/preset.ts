import { err, NamedError, unwrap } from '@better-effect/kernel';

class UnknownPresetError extends NamedError('UnknownPresetError')<{
  readonly message: string;
}> {}

export function refuseUnknownPreset(rowId: string, name: string): never {
  const message = `catalogue row "${rowId}" names unknown preset "${name}"`;
  return unwrap<never, UnknownPresetError>(err(new UnknownPresetError({ message })));
}
