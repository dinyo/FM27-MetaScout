<script setup lang="ts">
import Pitch from './Pitch.vue';
import { fmtMeta } from '../../lib/bestxi';
import type { Player } from '../../lib/bestxi';
import type { Club, ClubBestXi } from '../../lib/analysis';
import { metricValueColorClass } from '../../lib/rankings';

const props = defineProps<{
  club: Club;
  result: ClubBestXi | null;
}>();
const emit = defineEmits<{ select: [player: Player] }>();
</script>

<template>
  <section class="rounded-xl border border-[#1f2c44] bg-[#111a2b] p-4">
    <div class="text-[10px] font-semibold uppercase tracking-wider text-accent">Club best XI</div>
    <h2 class="mt-1 text-xl font-semibold text-slate-100">{{ club.name || 'Unknown club' }}</h2>
    <p class="text-xs text-[#94a3b8]">{{ [club.div || club.league, club.nation].filter(Boolean).join(' · ') }}</p>
    <div class="mt-3 grid grid-cols-2 gap-3">
      <div class="rounded-lg border border-[#1f2c44] bg-[#0b1220] px-3 py-2">
        <div class="text-[10px] uppercase tracking-wide text-[#94a3b8]">Formation</div>
        <div class="text-sm font-semibold text-slate-100">{{ result?.formation || 'Not calculated' }}</div>
      </div>
      <div class="rounded-lg border border-[#1f2c44] bg-[#0b1220] px-3 py-2">
        <div class="text-[10px] uppercase tracking-wide text-[#94a3b8]">Average meta</div>
         <div class="text-sm font-semibold" :class="metricValueColorClass('meta', result?.average)">
           {{ result?.average == null ? '–' : fmtMeta(result.average) }}
         </div>
      </div>
    </div>
    <template v-if="result">
      <Pitch class="mt-4" :lineup="result.lineup" :title="club.name" :interactive="false" compact @select="emit('select', $event)" />
      <p class="mt-2 text-xs text-[#94a3b8]">{{ result.filled }} of 11 positions filled.</p>
    </template>
    <p v-else class="mt-4 rounded-lg border border-dashed border-[#1f2c44] px-3 py-6 text-center text-xs text-[#94a3b8]">
      Calculate best XIs to see this club's lineup.
    </p>
  </section>
</template>
