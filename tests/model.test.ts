import { expect, test } from 'vitest';
import { cityStats, daysOpen, formatDuration, today, type Pothole } from '../src/model';

const hole = (over: Partial<Pothole>): Pothole => ({
  id: 'x', lat: -22.3, lng: -49, severity: 'leve', since: '2026-01-01', street: null, district: null, note: null,
  photo_path: null, fixed_on: null, pending_fixes: 0, created_at: '2026-01-01T12:00:00Z', ...over,
});

test('hoje segue o fuso de Bauru', () => {
  expect(today(new Date('2026-12-23T01:00:00Z'))).toBe('2026-12-22');
});

test('duração em dias, meses e anos', () => {
  expect(formatDuration('2026-12-22', '2026-12-22')).toBe('menos de 1 dia');
  expect(formatDuration('2026-12-21', '2026-12-22')).toBe('1 dia');
  expect(formatDuration('2026-01-31', '2026-02-28')).toBe('28 dias');
  expect(formatDuration('2026-10-22', '2026-12-22')).toBe('2 meses');
  expect(formatDuration('2025-11-20', '2026-12-22')).toBe('1 ano e 1 mês');
  expect(formatDuration('2024-12-22', '2026-12-22')).toBe('2 anos');
});

test('o tempo para de contar no conserto', () => {
  expect(daysOpen(hole({}), '2026-01-31')).toBe(30);
  expect(daysOpen(hole({ fixed_on: '2026-01-11' }), '2026-01-31')).toBe(10);
});

test('painel da cidade', () => {
  const stats = cityStats([
    hole({ id: 'a', district: 'Centro', severity: 'perigoso' }),
    hole({ id: 'b', district: 'centro ', since: '2025-01-01' }),
    hole({ id: 'c' }),
    hole({ id: 'd', fixed_on: '2026-01-11', district: 'Centro' }),
    hole({ id: 'e', fixed_on: '2026-01-21' }),
  ]);
  expect(stats).toMatchObject({ open: 3, fixed: 2, averageDaysToFix: 15, withoutDistrict: 1 });
  expect(stats.oldest?.id).toBe('b');
  expect(stats.byDistrict).toEqual([{ name: 'Centro', count: 2 }]);
  expect(cityStats([]).averageDaysToFix).toBeNull();
});
