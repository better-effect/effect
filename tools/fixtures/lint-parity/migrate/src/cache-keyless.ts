declare const queryRows: () => string;

const cache = Cache.makeWith(() => queryRows(), { capacity: 1 });
export const rows = Cache.get(cache, 'active');
