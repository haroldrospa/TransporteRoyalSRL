export function getLocalTodayYMD(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalOffsetYMD(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidYMD(fecha: string): boolean {
  if (!fecha || typeof fecha !== 'string') return false;
  const clean = fecha.trim().split('T')[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  const d = new Date(clean + 'T00:00:00');
  return !isNaN(d.getTime());
}

/**
 * Dates more than 7 days in the future (e.g. typos like 2031, 2034)
 * are considered anomalous future dates and sorted to the bottom.
 */
export function isAnomalousFutureDate(fecha: string): boolean {
  if (!isValidYMD(fecha)) return false;
  const clean = fecha.trim().split('T')[0];
  const maxNormalYMD = getLocalOffsetYMD(7);
  return clean > maxNormalYMD;
}

/**
 * Smart date comparator:
 * 1. Normal dates (<= today + 7 days) first, sorted newest to oldest (today/recent at top)
 * 2. Anomalous far-future dates (> today + 7 days, e.g. 2034/2031) after normal dates
 * 3. Invalid/empty dates last
 */
export function compareFechasSmart(a: string, b: string): number {
  const validA = isValidYMD(a);
  const validB = isValidYMD(b);
  if (!validA && !validB) return b.localeCompare(a);
  if (!validA) return 1;
  if (!validB) return -1;

  const cleanA = a.trim().split('T')[0];
  const cleanB = b.trim().split('T')[0];
  const futureA = isAnomalousFutureDate(cleanA);
  const futureB = isAnomalousFutureDate(cleanB);

  if (futureA !== futureB) {
    return futureA ? 1 : -1;
  }

  return cleanB.localeCompare(cleanA);
}

export function sortFechasSmart(fechas: string[]): string[] {
  return [...fechas].sort(compareFechasSmart);
}
