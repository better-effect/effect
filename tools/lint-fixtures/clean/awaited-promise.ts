const fetchCount = async (): Promise<number> => Promise.resolve(1);

export async function sumCounts(): Promise<number> {
  const first = await fetchCount();
  const second = await fetchCount();
  return first + second;
}

export const nextCount = async (): Promise<number> => fetchCount();
