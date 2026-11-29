<script setup lang="ts">
import UiButton from '../components/ui/UiButton.vue';
import UiInput from '../components/ui/UiInput.vue';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { state, applyFilters, loadGameShortlist, saveShortlist } from '../stores/state';
import DataTable from '../components/DataTable.vue';
import type { Column } from '../components/DataTable.vue';
import FilterSidebar from '../components/FilterSidebar.vue';
import EmptyState from '../components/EmptyState.vue';
import { fmtMoney, fmtWage, fmtDate } from '../lib/format';
import {
  natsLabel,
  positionLabel,
  divisionLabel,
  footLabel,
  fmtMeta,
  clubLabel,
  statusFlags,
  getAge,
  metaScore,
  metaPaScore,
  isEu,
  caGrowth,
  valueBefore,
} from '../lib/models';

onMounted(() => {
  state.mode = 'shortlist';
  applyFilters();
});

const columns: Column[] = [
  { key: 'sl', label: 'Shortlist', width: 34, star: true },
  { key: 'name', label: 'Name', width: 180, sticky: true },
  { key: 'age', label: 'Age', width: 50, align: 'right', format: (_v, row) => String(getAge(row) ?? '–') },
  { key: 'pos', label: 'Position', width: 95, format: (_v, row) => positionLabel(row) },
  { key: 'club', label: 'Club', width: 175, format: (_v, row) => clubLabel(row) },
  { key: 'div', label: 'Division', width: 190, defHidden: true, format: (_v, row) => divisionLabel(row) || '–' },
  { key: 'nat', label: 'Nationality', width: 115, format: (_v, row) => natsLabel(row) },
  { key: 'eu', label: 'EU', width: 42, format: (_v, row) => (isEu(row) ? 'Yes' : '–') },
  { key: 'ca', label: 'CA', width: 56, align: 'right', format: (v) => (v == null ? '–' : String(v)) },
  { key: 'pa', label: 'PA', width: 56, align: 'right', format: (v) => (v == null ? '–' : String(v)) },
  {
    key: 'growth',
    label: 'Growth',
    width: 74,
    align: 'right',
    format: (_v, row) => {
      const g = caGrowth(row);
      return g == null ? '–' : (g > 0 ? '+' : '') + String(g);
    },
  },
  {
    key: 'meta',
    label: 'Meta',
    width: 64,
    align: 'right',
    format: (_v, row) => {
      const m = metaScore(row);
      return fmtMeta(m);
    },
  },
  {
    key: 'metapa',
    label: 'Meta PA',
    width: 68,
    align: 'right',
    format: (_v, row) => {
      const m = metaPaScore(row);
      return fmtMeta(m);
    },
  },
  { key: 'valueBefore', label: 'Value before', width: 115, align: 'right', format: (_v, row) => fmtMoney(valueBefore(row)) },
  { key: 'value', label: 'Value', width: 155, align: 'right', format: (_v, row) => fmtMoney(row.value) },
  { key: 'fee', label: 'AI Min Bid / Asking Price', width: 175, align: 'right', format: (_v, row) => fmtMoney(row.fee) },
  { key: 'wage', label: 'Wage', width: 100, align: 'right', format: (_v, row) => fmtWage(row.wage) },
  {
    key: 'playingTimeHappiness',
    label: 'Playing time',
    width: 170,
    format: (_v, row) =>
      row.playingTimeHappiness == null
        ? '–'
        : String(row.playingTimeHappinessStatus || row.playingTimeHappiness),
  },
  { key: 'expires', label: 'Expires', width: 110, format: (_v, row) => fmtDate(row.expires) },
  { key: 'interest', label: 'Interest', width: 160, format: (_v, row) => row.gameInterest || '–' },
  { key: 'status', label: 'Status', width: 110, format: (_v, row) => statusFlags(row).join(', ') || '–' },
  { key: 'clubRep', label: 'Club Rep', width: 85, align: 'right', defHidden: true },
  { key: 'worldRep', label: 'World Rep', width: 85, align: 'right', defHidden: true },
  { key: 'height', label: 'Height', width: 70, align: 'right', defHidden: true, format: (v) => (v ? v + ' cm' : '–') },
  { key: 'foot', label: 'Foot', width: 75, defHidden: true, format: (_v, row) => footLabel(row) },
];

const rows = computed(() => ((state.filtered as any[]) ?? []).filter((p) => state.shortlist.has(p.id)));
const selectedIds = ref<Set<number>>(new Set());
const shortlistName = ref('FM27 MetaScout');
const notice = ref('');
const loadingGameShortlist = ref(false);
let noticeTimer = 0;

function flash(message: string) {
  notice.value = message;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (notice.value = ''), 3500);
}

function exportIds(): number[] {
  return selectedIds.value.size ? [...selectedIds.value] : [...state.shortlist];
}

async function exportFmf(ids?: number[]) {
  const targets = ids ?? exportIds();
  if (!targets.length) return flash('No players to export.');
  const name = shortlistName.value.trim() || 'FM27 MetaScout';
  try {
      await window.api.exportFmf(name, targets);
    flash(`Exported ${targets.length} player(s) to ${name}.fmf.`);
  } catch (error) {
    flash(`Export failed: ${String(error)}`);
  }
}

async function importFmf() {
  try {
    const result = await window.api.importFmf();
    result.ids.forEach((id) => state.shortlist.add(id));
    saveShortlist();
    flash(`Imported ${result.ids.length} player(s) from ${result.name}.`);
  } catch (error) {
    flash(`Import failed: ${String(error)}`);
  }
}

async function loadFromGame() {
  if (loadingGameShortlist.value) return;
  loadingGameShortlist.value = true;
  try {
    const count = await loadGameShortlist();
    flash(`Loaded ${count} player(s) from the game shortlist.`);
  } catch (error) {
    flash(`Game shortlist load failed: ${String(error)}`);
  } finally {
    loadingGameShortlist.value = false;
  }
}

function removeSelected() {
  if (!selectedIds.value.size) return flash('Select players first.');
  selectedIds.value.forEach((id) => state.shortlist.delete(id));
  saveShortlist();
  selectedIds.value = new Set();
  flash('Removed selected players from the shortlist.');
}

function clearAll(): void {
  if (!state.shortlist.size) return;
  if (!window.confirm(`Remove all ${state.shortlist.size} players from the shortlist?`)) return;
  state.shortlist.clear();
  selectedIds.value = new Set();
  saveShortlist();
  flash('Shortlist cleared.');
}

onUnmounted(() => window.clearTimeout(noticeTimer));
</script>

<template>
  <section class="flex h-full min-h-0 flex-col gap-2">
    <div class="flex flex-wrap items-center gap-2 rounded-md border border-line bg-panel p-2 text-[11px]">
       <UiInput v-model="shortlistName" class="name-input" aria-label="Shortlist name" placeholder="Shortlist name" />
      <UiButton class="action" :disabled="!selectedIds.size" @click="exportFmf()">Export selected</UiButton>
      <UiButton class="action" :disabled="!state.shortlist.size" @click="exportFmf([...state.shortlist])">Export all</UiButton>
      <UiButton class="action" @click="importFmf">Import .fmf</UiButton>
      <UiButton class="action" :disabled="loadingGameShortlist" @click="loadFromGame">
        {{ loadingGameShortlist ? 'Loading game shortlist…' : 'Load from game' }}
      </UiButton>
      <UiButton class="action danger" :disabled="!selectedIds.size" @click="removeSelected">Remove selected</UiButton>
      <UiButton class="action danger" :disabled="!state.shortlist.size" @click="clearAll">Clear all</UiButton>
      <UiButton class="action" :disabled="!selectedIds.size" @click="selectedIds = new Set()">Clear selection</UiButton>
      <span v-if="notice" class="ml-auto text-accent">{{ notice }}</span>
      <span v-else class="ml-auto text-slate-400">{{ state.shortlist.size }} shortlisted</span>
    </div>
    <div class="flex min-h-0 flex-1 gap-3">
      <div class="w-[248px] shrink-0">
        <FilterSidebar />
      </div>
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        <EmptyState v-if="!rows.length" message="No shortlisted players match these filters." />
        <DataTable
          v-else
          :columns="columns"
          :rows="rows"
          storage-key="shortlist"
          population="players"
          selectable
          :selected-ids="selectedIds"
          @update:selected-ids="selectedIds = $event"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.name-input {
  width: 160px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--bg);
  color: var(--text);
  padding: 4px 8px;
  outline: none;
}
.action {
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 4px 8px;
  color: var(--text);
}
.action:hover:not(:disabled) {
  background: rgb(255 255 255 / 0.05);
}
.action:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.action.danger {
  color: #f87171;
}
</style>
