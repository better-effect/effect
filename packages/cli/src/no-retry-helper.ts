import { notImplemented } from '@better-effect/kernel';
import type { SourceFile } from 'typescript';

export const isUsableHelper: (text: string) => boolean = notImplemented;

export const helperNamesIn: (file: SourceFile) => ReadonlySet<string> = notImplemented;
