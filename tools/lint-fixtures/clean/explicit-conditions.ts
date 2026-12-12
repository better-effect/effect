export const describeName = (name: string | undefined): string => {
  if (name !== undefined && name !== '') {
    return name;
  }
  return 'none';
};

export const hasItems = (count: number): boolean => count > 0;

export const isEnabled = (flag: boolean | undefined): boolean => flag === true;

export const firstWord = (words: { readonly text: string } | undefined): string => {
  if (words) {
    return words.text;
  }
  return '';
};
