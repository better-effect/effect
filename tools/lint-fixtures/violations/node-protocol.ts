import { join } from 'path';

export const inside = (folder: string, name: string): string => join(folder, name);
