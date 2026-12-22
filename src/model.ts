export type Severity = 'leve' | 'medio' | 'perigoso';

export const SEVERITIES: { id: Severity; label: string; hint: string }[] = [
  { id: 'leve', label: 'Leve', hint: 'Dá para passar devagar' },
  { id: 'medio', label: 'Médio', hint: 'Melhor desviar' },
  { id: 'perigoso', label: 'Perigoso', hint: 'Pode causar acidente' },
];

export const severityLabel = (s: Severity) => SEVERITIES.find((x) => x.id === s)!.label;

/** Datas sem hora são sempre texto AAAA-MM-DD, no fuso de Bauru. */
export interface Pothole {
  id: string;
  lat: number;
  lng: number;
  severity: Severity;
  since: string;
  street: string | null;
  district: string | null;
  note: string | null;
  photo_path: string | null;
  fixed_on: string | null;
  pending_fixes: number;
  created_at: string;
}

export interface FixRequest {
  id: string;
  pothole_id: string;
  fixed_on: string;
  photo_path: string | null;
  created_at: string;
}

export const BAURU = { lng: -49.0606, lat: -22.3147 };
export const BOUNDS = { west: -49.35, south: -22.6, east: -48.85, north: -22.1 };
/** A partir de quantos avisos um conserto ganha destaque para o administrador. */
export const TRUSTED_FIX_COUNT = 3;

export const inBauru = (lng: number, lat: number) =>
  lng >= BOUNDS.west && lng <= BOUNDS.east && lat >= BOUNDS.south && lat <= BOUNDS.north;

export const today = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Dias que o buraco ficou aberto: até hoje ou até o conserto. */
export const daysOpen = (p: Pothole, now = today()) =>
  Math.max(0, daysBetween(p.since, p.fixed_on ?? now));

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function formatDuration(from: string, to: string): string {
  const days = Math.max(0, daysBetween(from, to));
  if (days === 0) return 'menos de 1 dia';
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months--;
  if (months < 1) return plural(days, 'dia', 'dias');
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [];
  if (years) parts.push(plural(years, 'ano', 'anos'));
  if (rest) parts.push(plural(rest, 'mês', 'meses'));
  return parts.join(' e ');
}

export const formatDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

export function cityStats(list: Pothole[], now = today()) {
  const open = list.filter((p) => !p.fixed_on);
  const fixed = list.filter((p) => p.fixed_on);
  const oldest = open.reduce<Pothole | null>((a, p) => (!a || p.since < a.since ? p : a), null);
  const districts = new Map<string, { name: string; count: number }>();
  for (const p of open) {
    const name = p.district?.trim();
    if (!name) continue;
    const key = name.toLocaleLowerCase('pt-BR');
    const entry = districts.get(key) ?? { name, count: 0 };
    entry.count++;
    districts.set(key, entry);
  }
  return {
    open: open.length,
    fixed: fixed.length,
    averageDaysToFix: fixed.length
      ? Math.round(fixed.reduce((sum, p) => sum + daysOpen(p, now), 0) / fixed.length)
      : null,
    oldest,
    bySeverity: SEVERITIES.map((s) => ({ ...s, count: open.filter((p) => p.severity === s.id).length })),
    byDistrict: [...districts.values()]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR')).slice(0, 8),
    withoutDistrict: open.filter((p) => !p.district?.trim()).length,
  };
}
