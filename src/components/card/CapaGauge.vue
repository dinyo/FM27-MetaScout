<script setup lang="ts">
import { computed } from 'vue';
import { metricValueColorClass, type RankPopulation } from '../../lib/rankings';

const props = withDefaults(defineProps<{
  ca?: number | null;
  pa?: number | null;
  hidden?: boolean;
  population?: RankPopulation;
}>(), { population: 'players' });
const has = computed(() => props.ca != null || props.pa != null);
const width = (v?: number | null) => `${Math.min(100, Math.max(0, (v ?? 0) / 2))}%`;
const caClass = computed(() => metricValueColorClass('ca', props.ca, props.population));
const paClass = computed(() => metricValueColorClass('pa', props.pa, props.population));
</script>

<template>
  <div
    v-if="has && !hidden"
    class="player-capa"
  >
    <div class="player-capa__numbers">
        <span><span class="player-capa__label">CA</span> <b class="player-capa__ca" :class="caClass">{{ ca ?? '–' }}</b></span>
        <span><span class="player-capa__label">PA</span> <b class="player-capa__pa" :class="paClass">{{ pa ?? '–' }}</b></span>
    </div>
    <div class="player-capa__track">
      <div class="player-capa__pa-fill" :style="{ width: width(pa) }" />
      <div class="player-capa__ca-fill" :style="{ width: width(ca) }" />
    </div>
  </div>
</template>

<style scoped>
.player-capa {
  margin: 10px 0 8px;
}

.player-capa__numbers {
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
  color: #dbe4ee;
  font-size: 12px;
  line-height: 1.2;
}

.player-capa__label {
  margin-right: 5px;
  color: #8294a8;
  font-weight: 400;
}

.player-capa__ca {
  color: #4aa3ff;
}

.player-capa__pa {
  color: #7ddc9e;
}

.player-capa__track {
  position: relative;
  height: 8px;
  overflow: hidden;
  background: #232d3a;
  border-radius: 4px;
}

.player-capa__pa-fill,
.player-capa__ca-fill {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 4px;
}

.player-capa__pa-fill {
  background: rgba(56, 178, 106, 0.3);
}

.player-capa__ca-fill {
  background: linear-gradient(90deg, #2f7fd4, #4aa3ff);
}
</style>
