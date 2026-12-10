export const compile = (body: string): unknown => new Function('input', body);
