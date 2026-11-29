<script setup lang="ts">
import UiButton from './ui/UiButton.vue';
import UiIcon from './ui/UiIcon.vue';
// Active filter chips shown above the table. Each chip knows how to reset its
// own slice of `state.filters` in place; the sidebar watches the store and
// syncs its local inputs from there, so no direct sidebar coupling is needed.
import { computed } from 'vue';
import { applyFilters, state } from '../stores/state';
import { attrName, staffAttrName, roleName } from '../lib/models';
import { fmtMoney } from '../lib/format';

interface Chip {
  key: string;
  label: string;
  clear: () => void;
}

const f = state.filters;

function apply(): void {
  applyFilters();
}

/** A min/max range chip, hidden while both bounds sit at their defaults. */
function range(
  key: string,
  label: string,
  value: { min: number; max: number },
  defMin: number,
  defMax: number,
  reset: () => void,
): Chip | null {
  if (value.min === defMin && value.max === defMax) return null;
  const min = value.min > defMin ? String(value.min) : '…';
  const max = value.max < defMax ? String(value.max) : '…';
  return { key, label: `${label} ${min}–${max}`, clear: reset };
}

const chips = computed<Chip[]>(() => {
  const out: Chip[] = [];
  const push = (chip: Chip | null) => {
    if (chip) out.push(chip);
  };

  if (f.search.trim()) {
    out.push({
      key: 'search',
      label: `Search: "${f.search.trim()}"`,
      clear: () => {
        f.search = '';
      },
    });
  }

  if (state.metaViewPos) {
    out.push({
      key: 'metaViewPos',
      label: `Meta position: ${state.metaViewPos}`,
      clear: () => {
        state.metaViewPos = null;
      },
    });
  }

  if (f.pos.length) {
    out.push({
      key: 'pos',
      label: `Position: ${f.pos.join(', ')}`,
      clear: () => {
        f.pos = [];
      },
    });
  }

  if (f.pos.length && f.posMinProf !== 15) {
    out.push({
      key: 'posMinProf',
      label: `Min. proficiency ${f.posMinProf}`,
      clear: () => {
        f.posMinProf = 15;
      },
    });
  }

  push(range('age', 'Age', { min: f.ageMin, max: f.ageMax }, 0, 99, () => {
    f.ageMin = 0;
    f.ageMax = 99;
  }));
  push(range('ca', 'CA', { min: f.caMin, max: f.caMax }, 0, 999, () => {
    f.caMin = 0;
    f.caMax = 999;
  }));
  push(range('pa', 'PA', { min: f.paMin, max: f.paMax }, 0, 999, () => {
    f.paMin = 0;
    f.paMax = 999;
  }));
  push(range('meta', 'Meta', { min: f.metaMin, max: f.metaMax }, 0, 99, () => {
    f.metaMin = 0;
    f.metaMax = 99;
  }));
  push(range('metaPa', 'Meta PA', { min: f.metaPaMin, max: f.metaPaMax }, 0, 99, () => {
    f.metaPaMin = 0;
    f.metaPaMax = 99;
  }));

  if (f.wonderkidOnly && !state.hideCapa && state.mode !== 'staff') {
    out.push({
      key: 'wonderkidOnly',
      label: 'Wonderkids only',
      clear: () => {
        f.wonderkidOnly = false;
      },
    });
  }

  push(range('height', 'Height', { min: f.heightMin, max: f.heightMax }, 0, 999, () => {
    f.heightMin = 0;
    f.heightMax = 999;
  }));

  if (f.foot) {
    out.push({
      key: 'foot',
      label: `Foot: ${f.foot}`,
      clear: () => {
        f.foot = '';
      },
    });
  }

  if (f.valueMax != null) {
    out.push({
      key: 'valueMax',
      label: `Max value ${fmtMoney(f.valueMax)}`,
      clear: () => {
        f.valueMax = null;
      },
    });
  }
  if (f.feeMax != null) {
    out.push({
      key: 'feeMax',
      label: `Max fee ${fmtMoney(f.feeMax)}`,
      clear: () => {
        f.feeMax = null;
      },
    });
  }
  if (f.wageMax != null) {
    out.push({
      key: 'wageMax',
      label: `Max wage ${fmtMoney(f.wageMax)}`,
      clear: () => {
        f.wageMax = null;
      },
    });
  }

  if (f.nat.trim()) {
    out.push({
      key: 'nat',
      label: `Nationality: ${f.nat.trim()}`,
      clear: () => {
        f.nat = '';
      },
    });
  }
  if (f.div.trim()) {
    out.push({
      key: 'div',
      label: `Division: ${f.div.trim()}`,
      clear: () => {
        f.div = '';
      },
    });
  }

  if (f.euOnly) {
    out.push({
      key: 'euOnly',
      label: 'EU/EEA only',
      clear: () => {
        f.euOnly = false;
      },
    });
  }

  if (f.gender) {
    out.push({
      key: 'gender',
      label: f.gender === 'm' ? 'Men' : 'Women',
      clear: () => {
        f.gender = '';
      },
    });
  }

  if (f.transferStatus) {
    const label =
      f.transferStatus === 'sale' ? 'For sale' : f.transferStatus === 'loan' ? 'For loan' : 'Listed or loan';
    out.push({
      key: 'transferStatus',
      label,
      clear: () => {
        f.transferStatus = '';
      },
    });
  }

  if (f.gameInterest) {
    out.push({
      key: 'gameInterest',
      label: `Interest: ${f.gameInterest}`,
      clear: () => {
        f.gameInterest = '';
      },
    });
  }

  if (f.contract) {
    const label =
      f.contract === 'free'
        ? 'Free agent'
        : f.contract === 'exp6'
          ? 'Contract ≤ 6 months'
          : 'Contract ≤ 12 months';
    out.push({
      key: 'contract',
      label,
      clear: () => {
        f.contract = '';
      },
    });
  }

  if (f.myClubOnly) {
    out.push({
      key: 'myClubOnly',
      label: 'My club',
      clear: () => {
        f.myClubOnly = false;
      },
    });
  }

  if (f.shortlistOnly) {
    out.push({
      key: 'shortlistOnly',
      label: 'Shortlisted only',
      clear: () => {
        f.shortlistOnly = false;
      },
    });
  }

  if (f.listedOnly) {
    out.push({
      key: 'listedOnly',
      label: 'Listed only',
      clear: () => {
        f.listedOnly = false;
      },
    });
  }

  if (f.freeOnly) {
    out.push({
      key: 'freeOnly',
      label: 'Free agents only',
      clear: () => {
        f.freeOnly = false;
      },
    });
  }

  if (f.newOnly && !state.hideCapa && state.mode !== 'staff' && state.hist) {
    out.push({
      key: 'newOnly',
      label: 'Only new players',
      clear: () => {
        f.newOnly = false;
      },
    });
  }

  if ((f.growthMin != null || f.growthMax != null) && !state.hideCapa && state.mode !== 'staff' && state.hist) {
    out.push({
      key: 'growth',
      label: `Growth ${f.growthMin ?? '…'}–${f.growthMax ?? '…'}`,
      clear: () => {
        f.growthMin = null;
        f.growthMax = null;
      },
    });
  }

  if (state.mode === 'staff' && f.recruitableOnly) {
    out.push({
      key: 'recruitableOnly',
      label: 'Recruitable only',
      clear: () => {
        f.recruitableOnly = false;
      },
    });
  }

  if (f.staffRole) {
    out.push({
      key: 'staffRole',
      label: f.staffRole,
      clear: () => {
        f.staffRole = '';
      },
    });
  }

  if (f.role) {
    out.push({
      key: 'role',
      label: `Role: ${roleName(f.role)}`,
      clear: () => {
        f.role = '';
      },
    });
  }

  const isStaff = state.mode === 'staff';
  const rules = isStaff ? f.advStaffF : f.advF;
  for (const rule of rules as Array<{ k: string; min: number | null; max: number | null }>) {
    if (!rule.k || (!rule.min && !rule.max)) continue;
    const bound = rule.min && rule.max ? `${rule.min}–${rule.max}` : rule.min ? `≥ ${rule.min}` : `≤ ${rule.max}`;
    const label = `${attrNameSafe(rule.k, isStaff)} ${bound}`;
    out.push({
      key: `adv:${rule.k}:${rule.min ?? ''}:${rule.max ?? ''}`,
      label,
      clear: () => {
        const list = isStaff ? f.advStaffF : f.advF;
        const i = list.indexOf(rule);
        if (i >= 0) list.splice(i, 1);
      },
    });
  }

  return out;
});

function attrNameSafe(key: string, staff: boolean): string {
  return staff ? staffAttrName(key) : attrName(key);
}

function clearChip(chip: Chip): void {
  chip.clear();
  apply();
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
    <span class="rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 font-semibold text-accent">
      {{ state.filtered.length.toLocaleString() }} results
    </span>
    <UiButton
      v-for="chip in chips"
      :key="chip.key"
      type="button"
      class="flex items-center gap-1 rounded-full border border-line bg-panel px-2 py-0.5 text-slate-300 transition hover:bg-white/5 hover:text-slate-100"
      :title="`Clear ${chip.label}`"
      @click="clearChip(chip)"
    >
      <span>{{ chip.label }}</span>
      <UiIcon name="x" class="text-slate-500" />
    </UiButton>
  </div>
</template>
