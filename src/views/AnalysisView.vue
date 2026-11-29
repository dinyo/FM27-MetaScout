<script setup lang="ts">
import UiButton from '../components/ui/UiButton.vue';
import UiInput from '../components/ui/UiInput.vue';
import { computed } from 'vue';
import { Popover } from '@vase-ui/vue/popover';
import { Checkbox } from '@vase-ui/vue/checkbox';
import TeamGroupFilters from '../components/analysis/TeamGroupFilters.vue';
import CompareTable from '../components/analysis/CompareTable.vue';
import type { CompareColumn } from '../components/analysis/CompareTable.vue';
import { state } from '../stores/state';
import {
  meetsProficiency, metricColumns, metricStats, metricText, playersByExactPosition, positionSlots,
} from '../lib/analysis';
import { XI_FORMATIONS, isValidFormation, matchesTeamFilter, selectedTeamGroups, type Player, type Slot } from '../lib/bestxi';
import { fmtMoney, fmtWage, fmtDate } from '../lib/format';
import {
  caGrowth, clubLabel, divisionLabel, footLabel, fmtMeta, getAge, isEu, metaPaScore, metaScore,
  natsLabel, positionLabel, statusFlags, valueBefore,
} from '../lib/models';
import { metricValueColorClass, type RankedMetric } from '../lib/rankings';

const myClub = computed(() => String(state.meta?.myClub || '').trim().toLowerCase());
const squad = computed<Player[]>(() =>
  myClub.value
    ? (state.players || []).filter((p) => String(p.club || '').toLowerCase() === myClub.value)
    : [],
);
const squadIds = computed(() => new Set(squad.value.map((p) => p.id)));
const shortlistIds = computed<Set<unknown>>(() => {
  const value = state.shortlist as unknown;
  return value instanceof Set ? value : new Set(Array.isArray(value) ? value : []);
});
const shortlist = computed<Player[]>(() =>
  (state.players || []).filter((p) => shortlistIds.value.has(p.id) && !squadIds.value.has(p.id)),
);

const cardGroups = computed(() => selectedTeamGroups(state.anTeamFilter));
const compareGroups = computed(() => selectedTeamGroups(state.vsTeamFilter));
const threshold = computed(() => Math.max(1, Math.min(20, Number(state.anProfThreshold) || 15)));
const compareThreshold = computed(() => Math.max(1, Math.min(20, Number(state.vsProfThreshold) || 15)));
const positions = computed(() => {
  const custom = state.xiCustomFormations[state.bestXiFormation];
  const formation: Slot[] = isValidFormation(custom)
    ? custom
    : XI_FORMATIONS[state.bestXiFormation] || XI_FORMATIONS['4-3-3 DM Wide'];
  return positionSlots(formation);
});

const hideCapa = computed(() => Boolean((state as unknown as { hideCapa?: boolean }).hideCapa));
const hideMeta = computed(() => Boolean((state as unknown as { hideMeta?: boolean }).hideMeta));

function metricColor(key: string, value: number | null | undefined, position?: string): string {
  if (key !== 'ca' && key !== 'pa' && key !== 'meta' && key !== 'metapa') return '';
  return metricValueColorClass(key as RankedMetric, value, 'players', position);
}

const filteredSquad = computed(() => squad.value.filter((p) => matchesTeamFilter(p, cardGroups.value)));
const summary = computed(() => ({
  size: filteredSquad.value.length,
  ca: metricStats(filteredSquad.value, (p) => (Number(p.ca) > 0 ? Number(p.ca) : null))?.average ?? null,
  age: metricStats(filteredSquad.value, (p) => {
    const age = getAge(p);
    return age != null && age > 0 ? age : null;
  })?.average ?? null,
}));

const squadByPosition = computed(() =>
  playersByExactPosition(squad.value, positions.value, threshold.value, cardGroups.value),
);
const positionCards = computed(() =>
  positions.value.map((pos) => {
    const players = squadByPosition.value.get(pos) || [];
    const metrics = metricColumns(pos, hideCapa.value, hideMeta.value);
    const stats = new Map(metrics.map((metric) => [metric.key, metricStats(players, metric.get)]));
    return { pos, players, metrics, stats };
  }),
);

function cardSort(key: string): void {
  const current = (state.anCardSort || {}) as { key?: string; dir?: number };
  state.anCardSort = {
    key,
    dir: current.key === key ? -(current.dir ?? -1) : key === 'name' ? 1 : -1,
  } as never;
}
function cardSortState(): { key: string; dir: number } {
  const sort = state.anCardSort as { key?: string; dir?: number } | null | undefined;
  return { key: sort?.key || 'age', dir: sort?.dir === 1 ? 1 : -1 };
}

function compareSort(kind: 'club' | 'shortlist', key: string): void {
  const all = (state.vsSorts || {}) as Record<string, { key?: string; dir?: number }>;
  const current = all[kind];
  all[kind] = {
    key,
    dir: current?.key === key ? -(current.dir ?? -1) : key === 'name' ? 1 : -1,
  };
  state.vsSorts = all as never;
}
function compareSortState(kind: 'club' | 'shortlist'): { key: string; dir: number } {
  const sort = (state.vsSorts as Record<string, { key?: string; dir?: number }> | null)?.[kind];
  return { key: sort?.key || 'meta', dir: sort?.dir === 1 ? 1 : -1 };
}

function comparisonColumnDefinitions(pos: string): CompareColumn[] {
  const numberText = (value: unknown): string =>
    typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value)) : '–';
  const moneyText = (value: unknown): string =>
    typeof value === 'number' && Number.isFinite(value) ? fmtMoney(value) : '–';

  const all: CompareColumn[] = [
    { key: 'name', label: 'Name', get: (p) => p.name || '', width: 160 },
    { key: 'age', label: 'Age', get: (p) => getAge(p) ?? null, align: 'right', width: 54, format: numberText },
    { key: 'pos', label: 'Position', get: (p) => positionLabel(p), width: 95 },
    { key: 'club', label: 'Club', get: (p) => clubLabel(p), width: 175 },
    {
      key: 'div',
      label: 'Division',
      get: (p) => divisionLabel(p),
      width: 190,
      defaultHidden: true,
      format: (value) => value ? String(value) : '–',
    },
    { key: 'nat', label: 'Nationality', get: (p) => natsLabel(p), width: 115 },
    {
      key: 'eu',
      label: 'EU',
      get: (p) => isEu(p),
      align: 'right',
      width: 42,
      format: (value) => value ? 'Yes' : '–',
    },
    {
      key: 'ca',
      label: 'CA',
      get: (p) => (Number(p.ca) > 0 ? Number(p.ca) : null),
      align: 'right',
      width: 56,
      format: numberText,
      cellClass: (value) => metricValueColorClass('ca', typeof value === 'number' ? value : null),
    },
    {
      key: 'pa',
      label: 'PA',
      get: (p) => (Number(p.pa) > 0 ? Number(p.pa) : null),
      align: 'right',
      width: 56,
      format: numberText,
      cellClass: (value) => metricValueColorClass('pa', typeof value === 'number' ? value : null),
    },
    {
      key: 'growth',
      label: 'Growth',
      get: (p) => caGrowth(p),
      align: 'right',
      width: 74,
      format: (value) => typeof value === 'number' ? `${value > 0 ? '+' : ''}${value}` : '–',
    },
    {
      key: 'meta',
      label: 'Meta',
      get: (p) => metaScore(p, pos),
      align: 'right',
      width: 64,
      format: (value) => fmtMeta(typeof value === 'number' ? value : null),
      cellClass: (value, _player, position) =>
        metricValueColorClass('meta', typeof value === 'number' ? value : null, 'players', position),
    },
    {
      key: 'metapa',
      label: 'Meta PA',
      get: (p) => metaPaScore(p, pos),
      align: 'right',
      width: 68,
      format: (value) => fmtMeta(typeof value === 'number' ? value : null),
      cellClass: (value, _player, position) =>
        metricValueColorClass('metapa', typeof value === 'number' ? value : null, 'players', position),
    },
    {
      key: 'valueBefore',
      label: 'Value before',
      get: (p) => valueBefore(p),
      align: 'right',
      width: 115,
      format: moneyText,
    },
    {
      key: 'value',
      label: 'Value',
      get: (p) => (typeof p.value === 'number' ? p.value : null),
      align: 'right',
      width: 155,
      format: moneyText,
    },
    {
      key: 'fee',
      label: 'AI Min Bid / Asking Price',
      get: (p) => (typeof p.fee === 'number' ? p.fee : null),
      align: 'right',
      width: 175,
      format: moneyText,
    },
    {
      key: 'wage',
      label: 'Wage',
      get: (p) => (typeof p.wage === 'number' ? p.wage : null),
      align: 'right',
      width: 100,
      format: (value) => typeof value === 'number' && Number.isFinite(value) ? fmtWage(value) : '–',
    },
    {
      key: 'playingTimeHappiness',
      label: 'Playing time',
      get: (p) => p.playingTimeHappiness ?? null,
      width: 170,
      format: (_value, p) =>
        p.playingTimeHappiness == null ? '–' : String(p.playingTimeHappinessStatus || p.playingTimeHappiness),
    },
    {
      key: 'expires',
      label: 'Expires',
      get: (p) => p.expires || null,
      width: 110,
      format: (value) => fmtDate(typeof value === 'string' ? value : null),
    },
    {
      key: 'interest',
      label: 'Interest',
      get: (p) => p.gameInterest || null,
      width: 160,
      format: (value) => value ? String(value) : '–',
    },
    {
      key: 'status',
      label: 'Status',
      get: (p) => statusFlags(p).join(', '),
      width: 110,
      format: (value) => value ? String(value) : '–',
    },
    {
      key: 'clubRep',
      label: 'Club Rep',
      get: (p) => p.clubRep ?? null,
      align: 'right',
      width: 85,
      defaultHidden: true,
      format: numberText,
    },
    {
      key: 'worldRep',
      label: 'World Rep',
      get: (p) => p.worldRep ?? null,
      align: 'right',
      width: 85,
      defaultHidden: true,
      format: numberText,
    },
    {
      key: 'height',
      label: 'Height',
      get: (p) => p.height ?? null,
      align: 'right',
      width: 70,
      defaultHidden: true,
      format: (value) => typeof value === 'number' && value > 0 ? `${value} cm` : '–',
    },
    {
      key: 'foot',
      label: 'Foot',
      get: (p) => footLabel(p),
      width: 75,
      defaultHidden: true,
    },
  ];

  return all.filter((column) => {
    if (hideCapa.value && (column.key === 'ca' || column.key === 'pa')) return false;
    if (hideMeta.value && (column.key === 'meta' || column.key === 'metapa')) return false;
    return true;
  });
}

function comparisonColumnsFor(pos: string): CompareColumn[] {
  const visibleByPreference = comparisonColumnDefinitions(pos);
  const cfg = state.vsColCfg as { order?: string[]; hidden?: string[] } | null | undefined;
  if (!cfg || !Array.isArray(cfg.order)) return visibleByPreference.filter((column) => !column.defaultHidden);
  const byKey = new Map(visibleByPreference.map((column) => [column.key, column]));
  const ordered = cfg.order.map((key) => byKey.get(key)).filter((column): column is CompareColumn => !!column);
  for (const column of visibleByPreference) if (!ordered.includes(column)) ordered.push(column);
  const hidden = new Set(cfg.hidden || []);
  const visible = ordered.filter((column) => column.key === 'name' || !hidden.has(column.key));
  const name = visible.find((column) => column.key === 'name');
  return name ? [name, ...visible.filter((column) => column.key !== 'name')] : visible;
}

function isComparisonColumnVisible(column: CompareColumn): boolean {
  if (column.key === 'name') return true;
  const cfg = state.vsColCfg as { order?: string[]; hidden?: string[] } | null | undefined;
  if (!cfg || !Array.isArray(cfg.order)) return !column.defaultHidden;
  return !(cfg.hidden || []).includes(column.key);
}
function toggleColumn(key: string, checked: boolean): void {
  if (key === 'name') return;
  const all = comparisonColumnDefinitions(positions.value[0] || 'ST').map((column) => column.key);
  const existing = state.vsColCfg as { order?: string[]; hidden?: string[] } | null | undefined;
  const cfg = existing && Array.isArray(existing.order)
    ? { order: [...existing.order], hidden: [...(existing.hidden || [])] }
    : {
        order: all,
        hidden: comparisonColumnDefinitions(positions.value[0] || 'ST')
          .filter((column) => column.defaultHidden)
          .map((column) => column.key),
      };
  const hidden = new Set(cfg.hidden);
  if (checked) hidden.delete(key);
  else hidden.add(key);
  state.vsColCfg = { ...cfg, hidden: [...hidden] } as never;
}

const layout = computed({
  get: () => (state.vsLayout === 'stack' ? 'stack' : 'side'),
  set: (value: string) => { state.vsLayout = value; },
});
const widths = computed(() => (state.vsColW || {}) as Record<string, number>);
function resizeColumn(key: string, width: number): void {
  state.vsColW = { ...widths.value, [key]: width } as never;
}
function setCompareCount(kind: 'club' | 'shortlist', pos: string, value: unknown): void {
  const counts = kind === 'club' ? state.vsClubCounts : state.vsShortlistCounts;
  counts[pos] = Math.max(0, Math.min(99, Math.floor(Number(value) || 0)));
}
function reorderColumn(from: string, to: string): void {
  const all = comparisonColumnDefinitions(positions.value[0] || 'ST').map((column) => column.key);
  const configured = state.vsColCfg as { order?: string[]; hidden?: string[] } | null;
  const order = configured?.order ? [...configured.order] : all;
  const source = order.indexOf(from);
  const target = order.indexOf(to);
  if (source < 0 || target < 0 || from === 'name' || to === 'name') return;
  order.splice(target, 0, order.splice(source, 1)[0]);
  state.vsColCfg = { order, hidden: configured?.hidden || [] } as never;
}

const compareSquad = computed(() => squad.value.filter((p) => matchesTeamFilter(p, compareGroups.value)));
const compareShortlist = computed(() =>
  shortlist.value.filter((p) => matchesTeamFilter(p, compareGroups.value)),
);
function eligible(players: Player[], pos: string): Player[] {
  return players.filter((p) => meetsProficiency(p, pos, compareThreshold.value));
}

function openPlayer(player: Player): void {
  (window as unknown as { showDetail?: (p: Player) => void }).showDetail?.(player);
}
</script>

<template>
  <div class="space-y-4">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-lg font-semibold text-slate-100">Squad needs analysis</h1>
      <div class="flex flex-wrap items-center gap-4">
        <TeamGroupFilters v-model="state.anTeamFilter" />
        <label class="inline-flex items-center gap-2 text-xs text-slate-400">
          Min proficiency
           <UiInput v-model.number="state.anProfThreshold" type="number" min="1" max="20" step="1"
                 class="w-14 rounded border border-line bg-ink px-2 py-1 text-right text-slate-100" />
        </label>
      </div>
    </header>

     <div v-if="!myClub" class="rounded-lg border border-line bg-panel px-4 py-6 text-sm text-slate-400">
      Select your club to view squad needs analysis.
    </div>

    <div v-else class="space-y-6">
    <div class="flex flex-wrap gap-3">
       <div class="rounded-lg border border-line bg-panel px-4 py-3">
        <div class="text-2xl font-semibold text-slate-100">{{ summary.size }}</div>
         <div class="text-[10px] uppercase tracking-wide text-slate-400">Squad players</div>
      </div>
       <div v-if="!hideCapa" class="rounded-lg border border-line bg-panel px-4 py-3">
         <div class="text-2xl font-semibold" :class="metricColor('ca', summary.ca)">{{ metricText('ca', summary.ca) }}</div>
         <div class="text-[10px] uppercase tracking-wide text-slate-400">Average CA</div>
      </div>
       <div class="rounded-lg border border-line bg-panel px-4 py-3">
        <div class="text-2xl font-semibold text-slate-100">{{ metricText('age', summary.age) }}</div>
         <div class="text-[10px] uppercase tracking-wide text-slate-400">Average age</div>
      </div>
    </div>

       <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
           <article v-for="card in positionCards" :key="card.pos" class="rounded-lg border border-line bg-panel p-3">
            <div class="mb-2 flex items-center justify-between">
               <h2 class="text-sm font-semibold text-accent">{{ card.pos }}</h2>
               <span class="text-xs text-slate-400">{{ card.players.length }} players</span>
            </div>
             <div class="mb-2 grid grid-cols-4 gap-1 text-[10px] uppercase tracking-wide text-slate-400">
              <span></span><span class="text-right">Avg</span><span class="text-right">Min</span><span class="text-right">Max</span>
            </div>
            <div v-for="metric in card.metrics" :key="metric.key"
                 class="grid grid-cols-4 gap-1 py-1 text-xs">
               <span class="text-slate-400">{{ metric.label }}</span>
               <span class="text-right tabular-nums" :class="metricColor(metric.key, card.stats.get(metric.key)?.average, card.pos)">
                 {{ metricText(metric.key, card.stats.get(metric.key)?.average, true) }}
               </span>
               <span class="text-right tabular-nums" :class="metricColor(metric.key, card.stats.get(metric.key)?.min, card.pos)">
                 {{ metricText(metric.key, card.stats.get(metric.key)?.min, false) }}
               </span>
               <span class="text-right tabular-nums" :class="metricColor(metric.key, card.stats.get(metric.key)?.max, card.pos)">
                 {{ metricText(metric.key, card.stats.get(metric.key)?.max, false) }}
               </span>
            </div>
            <div class="mt-3">
              <CompareTable :players="card.players" :pos="card.pos"
                            :metrics="card.metrics"
                            :sort-key="cardSortState().key" :sort-dir="cardSortState().dir" :limit="card.players.length"
                            :widths="widths" title="" @sort="cardSort" @select="openPlayer" @resize="resizeColumn" @reorder="reorderColumn" />
            </div>
          </article>
      </div>

      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-semibold text-slate-100">Shortlist comparison</h2>
             <p class="text-xs text-slate-400">Compare your club players with the shortlist at each exact position.</p>
             <p class="mt-1 text-xs text-slate-400">Formation: <span class="font-semibold text-slate-100">{{ state.bestXiFormation }}</span> · Positions follow the Best XI formation.</p>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <TeamGroupFilters v-model="state.vsTeamFilter" />
             <label class="inline-flex items-center gap-2 text-xs text-slate-400">
              Min proficiency
               <UiInput v-model.number="state.vsProfThreshold" type="number" min="1" max="20" step="1"
                      class="w-14 rounded border border-line bg-ink px-2 py-1 text-right text-slate-100" />
            </label>
             <UiButton type="button" class="rounded border border-line px-2 py-1 text-xs text-slate-200 hover:border-accent"
                    @click="layout = layout === 'side' ? 'stack' : 'side'">
              {{ layout === 'side' ? 'Stack tables' : 'Side by side' }}
            </UiButton>
            <Popover.Root>
               <Popover.Trigger class="rounded border border-line px-2 py-1 text-xs text-slate-200 hover:border-accent">Columns</Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner side="bottom" align="end">
                   <Popover.Popup class="z-50 w-48 rounded-lg border border-line bg-panel p-2 shadow-xl">
                     <div class="mb-1 text-[10px] uppercase tracking-wide text-slate-400">Visible columns</div>
                   <label v-for="column in comparisonColumnDefinitions(positions[0] || 'ST')" :key="column.key"
                          v-show="column.key !== 'name'"
                           class="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-200 hover:bg-white/5">
                       <Checkbox :model-value="isComparisonColumnVisible(column)"
                                  class="h-3.5 w-3.5 accent-accent"
                                 @update:model-value="(value) => toggleColumn(column.key, !!value)" />
                       {{ column.label }}
                   </label>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          </div>
        </div>
         <div v-for="pos in positions" :key="pos" class="rounded-lg border border-line bg-panel p-3">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-sm font-semibold text-accent">{{ pos }}</h2>
             <div class="flex items-center gap-3 text-xs text-slate-400">
              <label class="inline-flex items-center gap-1">Club
                 <UiInput :model-value="state.vsClubCounts[pos] ?? 5" type="number" min="0" max="99"
                        class="w-14 rounded border border-line bg-ink px-2 py-1 text-right text-slate-100"
                        @update:model-value="setCompareCount('club', pos, String($event))" />
              </label>
              <label class="inline-flex items-center gap-1">Shortlist
                 <UiInput :model-value="state.vsShortlistCounts[pos] ?? 5" type="number" min="0" max="99"
                        class="w-14 rounded border border-line bg-ink px-2 py-1 text-right text-slate-100"
                        @update:model-value="setCompareCount('shortlist', pos, String($event))" />
              </label>
            </div>
           </div>
           <div class="grid gap-3" :class="layout === 'side' ? 'md:grid-cols-2' : ''">
             <div class="min-w-0">
                <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-accent">Club</h3>
               <CompareTable :players="eligible(compareSquad, pos)" :pos="pos" :columns="comparisonColumnsFor(pos)"
                           :sort-key="compareSortState('club').key" :sort-dir="compareSortState('club').dir"
                            :limit="state.vsClubCounts[pos] ?? 5" :widths="widths" @sort="(key) => compareSort('club', key)" @select="openPlayer" @resize="resizeColumn" @reorder="reorderColumn" />
             </div>
             <div class="min-w-0">
                <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-accent">Shortlist</h3>
               <CompareTable :players="eligible(compareShortlist, pos)" :pos="pos" :columns="comparisonColumnsFor(pos)"
                           :sort-key="compareSortState('shortlist').key" :sort-dir="compareSortState('shortlist').dir"
                            :limit="state.vsShortlistCounts[pos] ?? 5" :widths="widths" @sort="(key) => compareSort('shortlist', key)" @select="openPlayer" @resize="resizeColumn" @reorder="reorderColumn" />
             </div>
           </div>
        </div>
      </section>
    </div>
  </div>
</template>
