export const Platform = {
  OS: 'web' as const,
  select<T>(specifics: { web?: T; ios?: T; android?: T; default?: T }): T | undefined {
    return specifics.web ?? specifics.default;
  },
};

export function useColorScheme(): 'light' | 'dark' | null {
  return 'light';
}
