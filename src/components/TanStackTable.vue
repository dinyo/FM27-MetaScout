<script lang="ts">
export interface TanStackTableColumn<T = Record<string, unknown>> {
  key: string;
  label: string;
  value?: (row: T) => unknown;
  format?: (value: unknown, row: T) => string;
  cellClass?: (value: unknown, row: T) => string;
  align?: 'left' | 'right';
  width?: number;
}
</script>

<script setup lang="ts" generic="T extends Record<string, any>">
import { computed, ref } from 'vue';
import {
  createSortedRowModel,
  rowSortingFeature,
  tableFeatures as createTableFeatures,
  useTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/vue-table';
import UiIcon from './ui/UiIcon.vue';

const props = withDefaults(
  defineProps<{
    columns: TanStackTableColumn<T>[];
    rows: T[];
    sortKey?: string;
    sortDir?: 1 | -1;
    emptyText?: string;
    rowKey?: (row: T, index: number) => string | number;
  }>(),
  {
    sortKey: '',
    sortDir: 1,
    emptyText: 'No rows to show.',
    rowKey: undefined,
  },
);

const emit = defineEmits<{
  sort: [key: string];
  rowClick: [row: T];
}>();

function valueOf(column: TanStackTableColumn<T>, row: T): unknown {
  try {
    return column.value ? column.value(row) : row[column.key];
  } catch {
    return null;
  }
}

function textOf(column: TanStackTableColumn<T>, row: T): string {
  const value = valueOf(column, row);
  if (column.format) return column.format(value, row);
  if (value == null || value === '') return '–';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function compareValues(a: unknown, b: unknown): number {
  if (a == null || a === '') return b == null || b === '' ? 0 : 1;
  if (b == null || b === '') return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

const sorting = computed<SortingState>(() =>
  props.sortKey ? [{ id: props.sortKey, desc: props.sortDir < 0 }] : [],
);
const tableFeatureConfig = createTableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() });

const columnDefs = computed<ColumnDef<typeof tableFeatureConfig, T>[]>(() =>
  props.columns.map((column) => ({
    id: column.key,
    accessorFn: (row) => valueOf(column, row),
    sortFn: (rowA, rowB, id) => compareValues(rowA.getValue(id), rowB.getValue(id)),
    header: column.label,
    enableSorting: true,
  })),
);

const table = useTable<typeof tableFeatureConfig, T>({
  features: tableFeatureConfig,
  data: computed(() => props.rows),
  columns: columnDefs,
  state: computed(() => ({ sorting: sorting.value })),
  onSortingChange: (updater) => {
    const next = typeof updater === 'function' ? updater(sorting.value) : updater;
    const active = next[0];
    if (active) emit('sort', active.id);
  },
});

const tableRows = computed(() => table.getRowModel().rows);
const tableWidth = computed(() => props.columns.reduce((total, column) => total + (column.width ?? 120), 0));
const activeColumn = ref('');

function rowKey(row: T, index: number): string | number {
  return props.rowKey?.(row, index) ?? index;
}

function clickHeader(column: TanStackTableColumn<T>): void {
  activeColumn.value = column.key;
  emit('sort', column.key);
}
</script>

<template>
  <div class="tanstack-table" role="table" :aria-rowcount="rows.length">
    <div class="tanstack-table__head" role="row">
      <div
        v-for="column in columns"
        :key="column.key"
        role="columnheader"
        class="tanstack-table__cell tanstack-table__header"
        :class="[column.align === 'right' ? 'text-right' : '', activeColumn === column.key ? 'text-accent' : '']"
        :style="{ width: `${column.width ?? 120}px` }"
        tabindex="0"
        @click="clickHeader(column)"
        @keydown.enter="clickHeader(column)"
      >
        <span>{{ column.label }}</span>
        <UiIcon
          v-if="sortKey === column.key"
          :name="sortDir < 0 ? 'chevron-down' : 'chevron-up'"
          size="0.8em"
        />
      </div>
    </div>

    <div v-if="tableRows.length" class="tanstack-table__body">
      <div
        v-for="(tableRow, index) in tableRows"
        :key="rowKey(tableRow.original, index)"
        class="tanstack-table__row"
        role="row"
        @click="emit('rowClick', tableRow.original)"
      >
        <div
          v-for="column in columns"
          :key="column.key"
          role="cell"
          class="tanstack-table__cell"
          :class="[column.align === 'right' ? 'text-right tabular-nums' : '', column.cellClass?.(valueOf(column, tableRow.original), tableRow.original)]"
          :style="{ width: `${column.width ?? 120}px` }"
        >
          {{ textOf(column, tableRow.original) }}
        </div>
      </div>
    </div>
    <div v-else class="tanstack-table__empty">{{ emptyText }}</div>
  </div>
</template>

<style scoped>
.tanstack-table {
  min-width: 0;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  background: rgb(25 28 30 / 75%);
  font-size: 0.75rem;
}

.tanstack-table__head,
.tanstack-table__row {
  display: flex;
  min-width: max-content;
}

.tanstack-table__head {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #222729;
  color: var(--muted);
  font-size: 0.6875rem;
}

.tanstack-table__row {
  border-top: 1px solid rgb(44 50 52 / 70%);
  color: var(--text);
  cursor: pointer;
}

.tanstack-table__row:hover {
  background: rgb(255 255 255 / 5%);
}

.tanstack-table__cell {
  box-sizing: border-box;
  flex: 0 0 auto;
  overflow: hidden;
  padding: 0.4rem 0.5rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tanstack-table__header {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  cursor: pointer;
  font-weight: 500;
  outline: none;
}

.tanstack-table__header:hover,
.tanstack-table__header:focus-visible {
  color: var(--accent);
}

.tanstack-table__empty {
  padding: 1.25rem;
  color: var(--muted);
  text-align: center;
}
</style>
