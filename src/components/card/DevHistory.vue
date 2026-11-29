<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { fmtDate, fmtMoney } from '../../lib/format';
import { state } from '../../stores/state';

type Pt = { d: string; ca?: number; pa?: number; v?: number };
const props = defineProps<{ player: any }>();
const pts = ref<Pt[]>([]);
const W = 240, H = 70, padL = 34, padR = 8, padT = 8, padB = 12;

async function load() {
  pts.value = [];
  const api = (window as any).api;
  if (!api?.historySeries || !props.player?.id) return;
  try {
    const r = await api.historySeries(props.player.id, state.meta?.manager || 'default');
    const dates: string[] = r?.dates || [];
    const entries: Record<string, [number, number, number]> = r?.entries || {};
    let cur: [number, number, number] | null = null;
    for (const d of dates) {
      if (entries[d]) cur = entries[d];
      if (cur) pts.value.push({ d, ca: cur[0], pa: cur[1], v: cur[2] });
    }
  } catch {
    // No saved snapshots for this player.
  }
}
watch(() => props.player?.id, load, { immediate: true });

function series(key: 'ca' | 'pa' | 'v') {
  const vals = pts.value.map((p) => p[key]).filter((v): v is number => typeof v === 'number' && v > 0);
  if (!vals.length) return null;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const mid = (lo + hi) / 2;
  const span = key === 'v' ? Math.max(1, mid * 0.12) : 12;
  if (hi - lo < span) { lo = mid - span / 2; hi = mid + span / 2; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const x = (i: number) => padL + (W - padL - padR) * (pts.value.length === 1 ? 0.5 : i / (pts.value.length - 1));
  const y = (v: number) => padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo));
  let path = '', pen = false;
  pts.value.forEach((p, i) => {
    const v = p[key];
    if (typeof v !== 'number' || v <= 0) { pen = false; return; }
    path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  return { path, lo, hi, top: fmt(key, Math.max(...vals)), bottom: fmt(key, Math.min(...vals)) };
}
const fmt = (key: string, v: number) => (key === 'v' ? fmtMoney(v) : String(Math.round(v)));
const capa = computed(() => (state.hideCapa ? null : series('ca')));
const pa = computed(() => (state.hideCapa ? null : series('pa')));
const value = computed(() => series('v'));
const show = computed(() => pts.value.length > 1 && !!(capa.value || value.value));
</script>

<template>
  <section v-if="show" class="dev-history">
    <h3>Development</h3>
    <div class="dev-history__charts">
      <div v-for="panel in [
        { title: 'CA / PA', items: [{ s: capa, c: '#82bc8d', l: 'CA' }, { s: pa, c: '#d6b56a', l: 'PA' }] },
        { title: 'Market value', items: [{ s: value, c: '#46c46e', l: 'Value' }] },
      ]" :key="panel.title">
        <div v-if="panel.items.some((i) => i.s)" class="dev-chart">
          <div class="dev-chart__heading">
            <span>{{ panel.title }}</span>
            <span>{{ fmtDate(pts[0].d) }} → {{ fmtDate(pts[pts.length - 1].d) }}</span>
          </div>
          <svg :viewBox="`0 0 ${W} ${H}`" class="w-full" preserveAspectRatio="none">
            <line :x1="padL" :y1="H - padB" :x2="W - padR" :y2="H - padB" stroke="#334155" stroke-width="1" />
            <template v-for="item in panel.items" :key="item.l">
              <path v-if="item.s" :d="item.s.path" fill="none" :stroke="item.c" stroke-width="1.6" />
            </template>
            <text :x="padL - 3" y="12" fill="#64748b" font-size="8" text-anchor="end">{{ panel.items[0].s?.top }}</text>
            <text :x="padL - 3" :y="H - padB" fill="#64748b" font-size="8" text-anchor="end">{{ panel.items[0].s?.bottom }}</text>
          </svg>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dev-history {
  margin: 12px 0 2px;
}

.dev-history > h3 {
  margin: 0 0 5px;
  padding-bottom: 3px;
   color: var(--accent);
  border-bottom: 1px solid #2a3441;
  font-size: 11px;
   font-weight: 600;
}

.dev-history__charts {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
}

.dev-chart {
  min-width: 0;
}

.dev-chart__heading {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 1px;
  color: #8294a8;
  font-size: 9px;
  line-height: 1.2;
}

.dev-chart svg {
  display: block;
  height: 70px;
}

@media (max-width: 420px) {
  .dev-history__charts {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
