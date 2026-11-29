<script setup lang="ts">
import { computed } from 'vue';
import { Tooltip } from '@vase-ui/vue/tooltip';
import { state } from '../../stores/state';
import { metaScoreWithSynergy, synergyBonus } from '../../lib/presets';
import { META_POSITIONS, metaPaScore, metaScoresByPosition, normalizeMetaPosition } from '../../lib/models';
import { metricValueColorClass } from '../../lib/rankings';
import TanStackTable from '../TanStackTable.vue';
import type { TanStackTableColumn } from '../TanStackTable.vue';
import UiIcon from '../ui/UiIcon.vue';
import UiSelect from '../ui/UiSelect.vue';

const props = withDefaults(defineProps<{ player: any; compact?: boolean }>(), { compact: false });

const items: Record<string, string> = {
  best: 'Best position',
  ...Object.fromEntries(META_POSITIONS.map((p) => [p, p])),
};
const positionOptions = Object.entries(items).map(([value, label]) => ({ value, label }));

const viewPos = computed({
  get: () => state.metaViewPos || 'best',
  set: (v: string) => {
    state.metaViewPos = v === 'best' ? null : normalizeMetaPosition(v);
    try { localStorage.setItem('fm27ms_metaviewpos', state.metaViewPos || ''); } catch { /* storage unavailable */ }
    // metaScore caches per player; drop the cache so the new view position is used at once.
    for (const p of state.players) p._meta = undefined;
  },
});

const score = computed(() => metaScoreWithSynergy(props.player));
const bonus = computed(() => synergyBonus(props.player));
const positionScores = computed(() => metaScoresByPosition(props.player, props.player?.attrs ?? null));
const paScore = computed(() => (state.hideCapa ? null : metaPaScore(props.player)));
const fmt = (v: number | null) => (v == null ? '–' : (v >= 0 ? '+' : '') + v.toFixed(2));

const tableColumns: TanStackTableColumn<any>[] = [
  { key: 'pos', label: 'Pos', width: 70 },
  {
    key: 'prof',
    label: 'Prof',
    width: 60,
    align: 'right',
    format: (value) => String(value ?? '–'),
    cellClass: (value) => value == null ? 'text-slate-500' : 'text-slate-300',
  },
  {
    key: 'meta',
    label: 'Meta',
    width: 70,
    align: 'right',
    format: (value) => fmt(value as number | null),
    cellClass: (value, row) => metricValueColorClass(
      'meta',
      value == null ? null : Number(value),
      'players',
      row?.pos,
    ),
  },
  {
    key: 'effectiveMeta',
    label: 'Eff',
    width: 70,
    align: 'right',
    format: (value) => fmt(value as number | null),
    cellClass: (value, row) => metricValueColorClass(
      'meta',
      value == null ? null : Number(value),
      'players',
      row?.pos,
    ),
  },
];
</script>

<template>
  <section class="meta-panel" :class="{ 'meta-panel--compact': compact }">
    <div v-if="!compact" class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        <h3 class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Meta score</h3>
        <Tooltip.Provider>
          <Tooltip.Root>
            <Tooltip.Trigger class="rounded-full border border-slate-600 px-1.5 text-[10px] text-slate-400 hover:text-slate-200">
              <UiIcon name="info-circle" />
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Positioner :side-offset="6">
                <Tooltip.Popup class="z-50 max-w-[240px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] leading-relaxed text-slate-300 shadow-xl">
                  Points above an all-8 baseline for the selected position, including proficiency and any synergy bonus from the active preset.
                </Tooltip.Popup>
              </Tooltip.Positioner>
            </Tooltip.Portal>
          </Tooltip.Root>
        </Tooltip.Provider>
      </div>
      <UiSelect v-model="viewPos" :options="positionOptions" aria-label="Meta position" />
    </div>

    <div v-if="!compact" class="mt-2 flex items-baseline gap-3">
       <span
         class="text-2xl font-bold tabular-nums"
         :class="metricValueColorClass('meta', score)"
       >{{ fmt(score) }}</span>
      <span v-if="bonus > 0" class="text-[11px] text-sky-300">+{{ bonus.toFixed(2) }} synergy</span>
    </div>

    <div v-if="!compact && paScore != null" class="mt-2 text-[11px]">
      <span class="text-slate-400">PA-meta</span>
       <span class="ml-2 tabular-nums" :class="metricValueColorClass('metapa', paScore)">{{ fmt(paScore) }}</span>
    </div>

    <div v-if="positionScores.length" class="meta-panel__table-wrap">
      <TanStackTable :rows="positionScores" :columns="tableColumns" empty-text="" />
    </div>
  </section>
</template>

<style scoped>
.meta-panel {
  min-width: 0;
  margin-top: 3px;
}

.meta-panel--compact {
  margin-top: 1px;
}

.meta-panel__table-wrap {
  min-width: 0;
  overflow-x: auto;
}

</style>
