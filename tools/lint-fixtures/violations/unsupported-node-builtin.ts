import { matchesGlob } from 'node:path';

export const isSource = (file: string): boolean => matchesGlob(file, '**/*.ts');
