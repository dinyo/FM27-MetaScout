<script setup lang="ts">
import UiButton from '../ui/UiButton.vue';
import UiIcon from '../ui/UiIcon.vue';
import { computed } from 'vue';
import { fmtMeta, remainingByPosition, type Player, type ScoreIndex } from '../../lib/bestxi';
import { metricValueColorClass } from '../../lib/rankings';

const props = withDefaults(defineProps<{
  players: Player[];
  scores: ScoreIndex;
  threshold?: number;
  label?: string;
  scoreLabel?: string;
  scoreKey?: 'meta' | 'metapa';
}>(), { threshold: 15, label: 'Remaining players', scoreLabel: 'Meta', scoreKey: 'meta' });

const emit = defineEmits<{
  ignore: [id: number | string];
  select: [player: Player];
}>();

const groups = computed(() => remainingByPosition(props.players, props.scores, props.threshold));
const total = computed(() => new Set(groups.value.flatMap((g) => g.rows.map((r) => r.player.id))).size);

function scoreClass(score: number | null, pos: string): string {
  if (score == null) return 'text-[#94a3b8]';
  const ranked = metricValueColorClass(props.scoreKey, score, 'players', pos);
  if (ranked) return ranked;
  if (score >= 16) return 'text-emerald-300';
  if (score >= 13) return 'text-lime-300';
  if (score >= 10) return 'text-amber-300';
  if (score >= 8) return 'text-orange-300';
  return 'text-rose-300';
}
</script>

<template>
  <section class="remaining-players-card rounded-xl border border-[#1f2c44] bg-[#111a2b]">
    <header class="remaining-players-header flex items-center justify-between border-b border-[#1f2c44] px-4 py-2.5">
      <h3 class="text-sm font-semibold text-slate-100">{{ label }}</h3>
      <span class="rounded-full bg-[#0b1220] px-2 py-0.5 text-xs text-[#94a3b8]">{{ total }}</span>
    </header>
    <div class="grid grid-cols-[1fr_54px_74px_24px] gap-2 border-b border-[#1f2c44] px-4 py-1.5 text-[10px] uppercase tracking-wide text-[#94a3b8]">
      <span>Name</span><span class="text-center leading-tight">Min position proficiency</span><span class="text-right">{{ scoreLabel }}</span><span></span>
    </div>
    <div v-if="!groups.length" class="px-4 py-6 text-center text-xs text-[#94a3b8]">No players left to show.</div>
    <div v-else class="remaining-players-list max-h-[420px] overflow-y-auto px-4 py-2">
      <section v-for="group in groups" :key="group.pos" class="remaining-position-group mb-3 last:mb-0">
        <h4 class="remaining-position-heading mb-1 flex items-center justify-between text-[11px] font-semibold text-accent">
          {{ group.pos }} <span class="font-normal text-[#94a3b8]">{{ group.rows.length }}</span>
        </h4>
        <div v-for="row in group.rows" :key="`${group.pos}-${row.player.id}`"
             class="remaining-player-row grid grid-cols-[1fr_54px_74px_24px] items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-white/5">
          <UiButton type="button" class="truncate text-left text-slate-200 hover:text-accent" :title="row.player.name"
                  @click="emit('select', row.player)">{{ row.player.name }}</UiButton>
          <span class="text-center tabular-nums text-[#94a3b8]">{{ row.proficiency ?? '–' }}</span>
           <span class="text-right font-medium tabular-nums" :class="scoreClass(row.score, group.pos)">
            {{ fmtMeta(row.score) }}
          </span>
          <UiButton type="button" class="rounded border border-rose-400/30 px-1 text-[10px] text-rose-300 hover:bg-rose-400/20"
                  :aria-label="`Ignore ${row.player.name}`" :title="`Ignore ${row.player.name}`"
                  @click="emit('ignore', row.player.id)"><UiIcon name="x" /></UiButton>
        </div>
      </section>
    </div>
  </section>
</template>
