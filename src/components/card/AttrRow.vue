<script setup lang="ts">
import { computed } from 'vue';
import { abilityColorClass } from '../../lib/models';

const props = defineProps<{
  label: string;
  value: number | null | undefined;
  contribution?: number | null;
  inverse?: boolean;
  odd?: boolean;
}>();

const color = computed(() => abilityColorClass(props.value, props.inverse));
</script>

<template>
  <div
    class="flex items-center justify-between gap-2 rounded px-2 py-[3px] text-[12px]"
    :class="odd ? 'bg-slate-800/40' : ''"
  >
    <span class="attr-row__label">{{ label }}</span>
    <span v-if="contribution != null" class="attr-row__contribution" :class="contribution >= 0 ? 'attr-row__contribution--positive' : 'attr-row__contribution--negative'">
      {{ contribution >= 0 ? '+' : '' }}{{ contribution.toFixed(2) }}
    </span>
    <span class="attr-row__value" :class="color">{{ value ?? '–' }}</span>
  </div>
</template>

<style scoped>
.attr-row {
  min-width: 0;
  padding: 2.5px 6px;
  border-radius: 3px;
  font-size: 12px;
  line-height: 1.25;
}

.attr-row.bg-slate-800\/40 {
  background: rgba(255, 255, 255, 0.035);
}

.attr-row__label {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  color: #dbe4ee;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.attr-row__contribution {
  flex: 0 0 34px;
  font-size: 9px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  opacity: 0.8;
}

.attr-row__contribution--positive {
  color: #46c46e;
}

.attr-row__contribution--negative {
  color: #e07070;
}

.attr-row__value {
  min-width: 16px;
  flex: 0 0 auto;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
</style>
