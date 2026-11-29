<script setup lang="ts">
import UiButton from './ui/UiButton.vue';
import UiInput from './ui/UiInput.vue';
import UiSelect from './ui/UiSelect.vue';
import { computed } from 'vue';
import type { ClubColumn, ClubFilters, ClubRange } from '../lib/analysis';

const props = defineProps<{
  nations: string[];
  divisions: string[];
  columns: ClubColumn[];
}>();

const filters = defineModel<ClubFilters>({ required: true });

const rangeColumns = computed(() =>
  props.columns.filter((column) => (column.num || column.money) && column.key !== 'bestXi'),
);
const nationOptions = computed(() => [{ value: '', label: 'All nations' }, ...props.nations.map((value) => ({ value, label: value }))]);
const divisionOptions = computed(() => [{ value: '', label: 'All divisions' }, ...props.divisions.map((value) => ({ value, label: value }))]);

function rangeFor(key: string): ClubRange {
  return filters.value.ranges[key] || (filters.value.ranges[key] = { min: '', max: '' });
}

function clear(): void {
  filters.value.name = '';
  filters.value.nation = '';
  filters.value.division = '';
  filters.value.ranges = {};
}
</script>

<template>
  <aside class="club-filter-sidebar filter-sidebar flex h-full min-h-0 w-full flex-col gap-3 overflow-y-auto rounded-md border border-line bg-panel p-3 text-[12px]">
    <section class="flex flex-col gap-1.5">
      <h3 class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Search</h3>
      <UiInput
        v-model="filters.name"
        class="filter-input w-full"
        type="search"
        placeholder="Search clubs"
      />
    </section>

    <section class="flex flex-col gap-1.5">
      <h3 class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Origin</h3>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Nation
        <UiSelect v-model="filters.nation" :options="nationOptions" class="filter-input w-full" aria-label="Nation" />
      </label>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Division
        <UiSelect v-model="filters.division" :options="divisionOptions" class="filter-input w-full" aria-label="Division" />
      </label>
    </section>

    <details v-if="rangeColumns.length" class="flex flex-col gap-1.5">
      <summary class="cursor-pointer text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Club ranges
      </summary>
      <div class="mt-1 flex flex-col gap-2">
        <label v-for="column in rangeColumns" :key="column.key" class="flex flex-col gap-1 text-[11px] text-slate-400">
          {{ column.label }}
          <span class="flex items-center gap-1">
            <UiInput
              v-model="rangeFor(column.key).min"
              class="filter-input min-w-0 flex-1"
              type="number"
              placeholder="Min"
              :aria-label="`${column.label} minimum`"
            />
            <span class="text-slate-600">–</span>
            <UiInput
              v-model="rangeFor(column.key).max"
              class="filter-input min-w-0 flex-1"
              type="number"
              placeholder="Max"
              :aria-label="`${column.label} maximum`"
            />
          </span>
        </label>
      </div>
    </details>

    <UiButton
      type="button"
      class="mt-1 rounded border border-line px-2 py-1.5 text-[11px] text-slate-300 hover:bg-white/5"
      @click="clear"
    >
      Clear filters
    </UiButton>
  </aside>
</template>

<style scoped>
.filter-input {
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--bg);
  color: var(--text);
  font-size: 12px;
  padding: 4px 8px;
  outline: none;
}

.filter-input::placeholder {
  color: #64748b;
}

.filter-input:focus {
  border-color: var(--accent);
}

.club-filter-sidebar h3 {
  user-select: none;
}

.club-filter-sidebar summary::marker {
  color: #64748b;
}
</style>
