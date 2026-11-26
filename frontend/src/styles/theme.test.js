import { resolveSeasonalTheme } from './theme';

describe('resolveSeasonalTheme', () => {
  test('keeps an explicitly selected theme', () => {
    expect(resolveSeasonalTheme('halloween', new Date(2026, 11, 1))).toBe('halloween');
  });

  test('maps automatic mode to the JoeRoom holiday calendar', () => {
    expect(resolveSeasonalTheme('auto', new Date(2026, 11, 1))).toBe('christmas');
    expect(resolveSeasonalTheme('auto', new Date(2027, 0, 1))).toBe('christmas');
    expect(resolveSeasonalTheme('auto', new Date(2026, 9, 1))).toBe('halloween');
    expect(resolveSeasonalTheme('auto', new Date(2026, 5, 1))).toBe('matariki');
    expect(resolveSeasonalTheme('auto', new Date(2026, 3, 1))).toBe('standard');
  });
});
