<script setup lang="ts">
import { computed, reactive, toRaw } from 'vue';
import ClubFilterSidebar from '../components/ClubFilterSidebar.vue';
import DataTable from '../components/DataTable.vue';
import type { Column } from '../components/DataTable.vue';
import { state } from '../stores/state';
import {
  clubColumns, clubMoneyText, filterClubs,
  type Club, type ClubColumn, type ClubFilters, type ClubRange,
} from '../lib/analysis';

defineOptions({ name: 'ClubsView' });

const filters = reactive<ClubFilters>({
  name: '',
  nation: '',
  division: '',
  ranges: {},
});

const allColumns = clubColumns();
const clubValueCache = new WeakMap<object, Map<string, unknown>>();

function valueOf(club: Club, column: ClubColumn): unknown {
  let values = clubValueCache.get(club);
  if (!values) {
    values = new Map<string, unknown>();
    clubValueCache.set(club, values);
  }
  if (values.has(column.key)) return values.get(column.key);
  const value = column.get(club);
  values.set(column.key, value);
  return value;
}

const clubs = computed<Club[]>(() => {
  const loaded = toRaw(state.clubs || []) as Club[];
  if (loaded.length) return loaded;

  // Older dumps can be marked as adapted while still lacking a club catalog.
  // Keep the Club tab useful by rebuilding the minimal catalog from players.
  const byName = new Map<string, Club>();
  const usedIds = new Set<number>();
  for (const player of toRaw(state.players || []) as any[]) {
    for (const key of ['clubId', 'ownerClubId']) {
      const id = Number(player[key]);
      if (Number.isSafeInteger(id) && id > 0) usedIds.add(id);
    }
  }
  let nextId = 1;
  const nextFreeId = () => {
    while (usedIds.has(nextId)) nextId++;
    usedIds.add(nextId);
    return nextId++;
  };

  for (const player of toRaw(state.players || []) as any[]) {
    for (const [field, idField] of [['club', 'clubId'], ['ownerClub', 'ownerClubId']] as const) {
      const name = String(player[field] || '').trim();
      if (!name) continue;
      const key = name.toLocaleLowerCase();
      const existing = byName.get(key);
      if (existing) {
        if (!existing.div && player.div) existing.div = player.div;
        const reputation = Number(player.clubRep);
        if (Number.isFinite(reputation) && reputation > Number(existing.reputation || 0)) {
          existing.reputation = reputation;
        }
        continue;
      }

      const id = Number(player[idField]);
      const club: Club = {
        id: Number.isSafeInteger(id) && id > 0 ? id : nextFreeId(),
        name,
        div: player.div || null,
        nation: player.clubNation || null,
        reputation: Number.isFinite(Number(player.clubRep)) ? Number(player.clubRep) : undefined,
        _fm27Synthetic: true,
      };
      byName.set(key, club);
    }
  }
  return [...byName.values()];
});
const columns = computed(() =>
  allColumns.filter((column) =>
    column.key === 'name' ||
    clubs.value.some((club) => {
      const value = valueOf(club, column);
      return value != null && value !== '';
    }),
  ),
);
const tableColumns = computed<Column[]>(() => columns.value.map((column) => ({
  key: column.key,
  label: column.label,
  width: column.key === 'name' ? 190 : 130,
  sticky: column.key === 'name',
  align: column.num || column.money ? 'right' : 'left',
  sortValue: (club: Club) => valueOf(club, column),
  format: (_value: unknown, club: Club) => cell(club, column),
})));
const activeRanges = computed(() => {
  const ranges: Array<{ column: ClubColumn; range: ClubRange }> = [];
  for (const [key, range] of Object.entries(filters.ranges)) {
    if (!range || (range.min === '' && range.max === '')) continue;
    const column = allColumns.find((candidate) => candidate.key === key);
    if (column) ranges.push({ column, range });
  }
  return ranges;
});
const visible = computed(() => {
  const filtered = filterClubs(clubs.value, filters);
  const ranges = activeRanges.value;
  if (!ranges.length) return filtered;
  return filtered.filter((club) =>
    ranges.every(({ column, range }) => {
      const value = valueOf(club, column);
      if (value == null) return false;
      return (!range.min || Number(value) >= Number(range.min)) &&
        (!range.max || Number(value) <= Number(range.max));
    }),
  );
});
const nations = computed(() => [...new Set(clubs.value.map((c) => String(c.nation || '')).filter(Boolean))].sort());
const divisions = computed(() =>
  [...new Set(clubs.value.map((c) => String(c.div || c.league || '')).filter(Boolean))].sort(),
);

function cell(club: Club, column: ClubColumn): string {
  const value = valueOf(club, column);
  if (value == null || value === '') return '–';
  if (column.money) return clubMoneyText(value);
  if (typeof value === 'number') return value.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  return String(value);
}

</script>

<template>
  <section class="flex h-full min-h-0 gap-3">
    <div class="w-[248px] shrink-0">
      <ClubFilterSidebar
        :model-value="filters"
        :nations="nations"
        :divisions="divisions"
        :columns="columns"
      />
    </div>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-lg font-semibold text-slate-100">Clubs</h1>
          <p class="text-xs text-[#94a3b8]">Club overview. Use the filters on the left to find a club quickly.</p>
        </div>
      </header>

      <div class="min-h-0 flex-1">
        <DataTable :columns="tableColumns" :rows="visible" storage-key="clubs" />
      </div>
    </div>
  </section>
</template>
