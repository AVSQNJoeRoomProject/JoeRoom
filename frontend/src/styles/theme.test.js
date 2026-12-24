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

  test('maps automatic mode to the local Easter long weekend boundaries', () => {
    expect(resolveSeasonalTheme('auto', new Date(2026, 3, 2))).toBe('standard');
    expect(resolveSeasonalTheme('auto', new Date(2026, 3, 3))).toBe('easter');
    expect(resolveSeasonalTheme('auto', new Date(2026, 3, 6))).toBe('easter');
    expect(resolveSeasonalTheme('auto', new Date(2026, 3, 7))).toBe('standard');

    expect(resolveSeasonalTheme('auto', new Date(2027, 2, 25))).toBe('standard');
    expect(resolveSeasonalTheme('auto', new Date(2027, 2, 26))).toBe('easter');
    expect(resolveSeasonalTheme('auto', new Date(2027, 2, 29))).toBe('easter');
    expect(resolveSeasonalTheme('auto', new Date(2027, 2, 30))).toBe('standard');
  });

  test('keeps manual Easter and Standard selections independent of the calendar', () => {
    expect(resolveSeasonalTheme('easter', new Date(2026, 0, 1))).toBe('easter');
    expect(resolveSeasonalTheme('standard', new Date(2026, 3, 3))).toBe('standard');
  });
});
