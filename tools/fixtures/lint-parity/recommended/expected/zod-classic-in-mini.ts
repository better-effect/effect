import { z } from 'zod/mini';

export const name = z.string().min(1);
