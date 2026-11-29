import { ref } from 'vue';
import { state } from '../stores/state';
import {
  metaPaScore,
  metaRevision,
  metaScore,
  normalizeMetaPosition,
} from './models';

export type RankedMetric = 'ca' | 'pa' | 'meta' | 'metapa';
export type RankPopulation = 'players' | 'staff';

type RankCache = {
  revision: number;
  classes: Map<number, string>;
  values: number[];
};

const cache = new WeakMap<object, Map<string, RankCache>>();
const pending = new WeakMap<object, Set<string>>();
const rankVersion = ref(0);
const HEAVY_METRICS = new Set<RankedMetric>(['meta', 'metapa']);

const rankClass = (rank: number, total: number): string => {
  // The first item remains "top 5%" even when a small dataset has no literal
  // five-percent bucket. The remaining boundaries are percentile boundaries.
  const percentile = ((rank - 1) / total) * 100;
  if (percentile < 5) return 'metric-rank-top-5';
  if (percentile < 10) return 'metric-rank-top-10';
  if (percentile < 20) return 'metric-rank-top-20';
  if (percentile < 30) return 'metric-rank-top-30';
  if (percentile < 40) return 'metric-rank-top-40';
  if (percentile < 50) return 'metric-rank-top-50';
  return 'metric-rank-bottom';
};

const colorByClass: Record<string, string> = {
  'metric-rank-top-5': '#86efac',
  'metric-rank-top-10': '#22c55e',
  'metric-rank-top-20': '#15803d',
  'metric-rank-top-30': '#fde047',
  'metric-rank-top-40': '#ca8a04',
  'metric-rank-top-50': '#f8fafc',
  'metric-rank-bottom': '#94a3b8',
};

function rowsFor(population: RankPopulation): any[] {
  if (population === 'staff') return state.staff;
  return state.allPlayers.length ? state.allPlayers : state.players;
}

function positionKey(position?: string | null): string {
  if (position === undefined || position === null || position === '') {
    return `view:${normalizeMetaPosition(state.metaViewPos) || ''}`;
  }
  return `pos:${normalizeMetaPosition(position) || String(position)}`;
}

function valueFor(metric: RankedMetric, row: any, position?: string | null): number | null {
  let value: unknown;
  switch (metric) {
    case 'ca':
      value = row?.ca;
      break;
    case 'pa':
      value = row?.pa;
      break;
    case 'meta':
      value = metaScore(row, position);
      break;
    case 'metapa':
      value = metaPaScore(row, position);
      break;
  }
  const number = Number(value);
  return value == null || value === '' || !Number.isFinite(number) ? null : number;
}

function rankData(
  metric: RankedMetric,
  population: RankPopulation,
  position?: string | null,
): RankCache {
  const rows = rowsFor(population);
  let byKey = cache.get(rows);
  if (!byKey) {
    byKey = new Map();
    cache.set(rows, byKey);
  }

  const key = `${metric}:${positionKey(position)}`;
  const existing = byKey.get(key);
  if (existing?.revision === metaRevision) return existing;

  const values = rows
    .map((row) => valueFor(metric, row, position))
    .filter((value): value is number => value != null)
    .sort((a, b) => b - a);
  const classes = new Map<number, string>();
  values.forEach((value, index) => {
    if (!classes.has(value)) classes.set(value, rankClass(index + 1, values.length));
  });
  const result = { revision: metaRevision, classes, values };
  byKey.set(key, result);
  return result;
}

function cacheInfo(
  metric: RankedMetric,
  population: RankPopulation,
  position?: string | null,
): { rows: any[]; byKey: Map<string, RankCache>; key: string; existing?: RankCache } {
  const rows = rowsFor(population);
  let byKey = cache.get(rows);
  if (!byKey) {
    byKey = new Map();
    cache.set(rows, byKey);
  }
  const key = `${metric}:${positionKey(position)}`;
  return { rows, byKey, key, existing: byKey.get(key) };
}

/**
 * Meta scores are intentionally computed in chunks. A synchronous rank build
 * would block Electron's renderer for several seconds on a full-world dump,
 * even though only the first ~30 table rows are visible.
 */
function scheduleHeavyRank(
  metric: RankedMetric,
  population: RankPopulation,
  position: string | null | undefined,
): void {
  const info = cacheInfo(metric, population, position);
  if (info.existing?.revision === metaRevision) return;

  let keys = pending.get(info.rows);
  if (!keys) {
    keys = new Set();
    pending.set(info.rows, keys);
  }
  if (keys.has(info.key)) return;
  keys.add(info.key);

  const rows = info.rows;
  const revision = metaRevision;
  const values: number[] = [];
  let index = 0;
  const step = () => {
    // A new dump replaces the population. Stop spending CPU on the old one.
    if (rowsFor(population) !== rows) {
      keys?.delete(info.key);
      return;
    }
    // Keep each slice short enough that typing and scrolling remain responsive.
    const end = Math.min(rows.length, index + 350);
    for (; index < end; index++) {
      const value = valueFor(metric, rows[index], position);
      if (value != null) values.push(value);
    }
    if (index < rows.length) {
      window.setTimeout(step, 0);
      return;
    }

    keys?.delete(info.key);
    if (revision !== metaRevision) {
      // A preset changed while the build was running; do not publish a mixed
      // cache. The next render will schedule the current revision.
      return;
    }
    values.sort((a, b) => b - a);
    const classes = new Map<number, string>();
    values.forEach((value, valueIndex) => {
      if (!classes.has(value)) classes.set(value, rankClass(valueIndex + 1, values.length));
    });
    info.byKey.set(info.key, { revision, classes, values });
    rankVersion.value++;
  };
  window.setTimeout(step, 0);
}

/** CSS class for a value ranked against the complete player/staff population. */
export function metricValueColorClass(
  metric: RankedMetric,
  value: number | null | undefined,
  population: RankPopulation = 'players',
  position?: string | null,
): string {
  // Reading this ref makes the components that use this helper redraw when a
  // background rank build finishes.
  rankVersion.value;
  const number = Number(value);
  if (value == null || !Number.isFinite(number)) return '';
  const info = cacheInfo(metric, population, position);
  if (HEAVY_METRICS.has(metric) && info.existing?.revision !== metaRevision) {
    scheduleHeavyRank(metric, population, position);
    return '';
  }
  const data = info.existing?.revision === metaRevision
    ? info.existing
    : rankData(metric, population, position);
  const exact = data.classes.get(number);
  if (exact) return exact;
  let greater = 0;
  while (greater < data.values.length && data.values[greater] > number) greater++;
  return data.values.length ? rankClass(greater + 1, data.values.length) : '';
}

/** CSS class for a row's CA, PA, Meta or Meta PA value. */
export function metricColorClass(
  metric: RankedMetric,
  row: any,
  population: RankPopulation = 'players',
  position?: string | null,
): string {
  return metricValueColorClass(metric, valueFor(metric, row, position), population, position);
}

/** Same palette for canvas-based player cards. */
export function metricRankColor(
  metric: RankedMetric,
  value: number | null | undefined,
  population: RankPopulation = 'players',
  position?: string | null,
): string | null {
  const className = metricValueColorClass(metric, value, population, position);
  return colorByClass[className] || null;
}
