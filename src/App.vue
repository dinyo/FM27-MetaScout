<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { state, loadDump } from './stores/state';
import { fmtDate } from './lib/format';
import { loadFontSize } from './lib/fontSize';
import ToastHost from './components/analysis/ToastHost.vue';
import UiButton from './components/ui/UiButton.vue';
import UiIcon from './components/ui/UiIcon.vue';

loadFontSize();

const nav = [
  { mode: 'players', label: 'Players', icon: 'users' },
  { mode: 'shortlist', label: 'Shortlist', icon: 'star' },
  { mode: 'myplayer', label: 'My Player', icon: 'user' },
  { mode: 'analysis', label: 'Analysis', icon: 'chart-dots-3' },
  { mode: 'bestxi', label: 'Best XI', icon: 'trophy' },
  { mode: 'staff', label: 'Staff', icon: 'briefcase' },
  { mode: 'clubs', label: 'Clubs', icon: 'building-stadium' },
  { mode: 'settings', label: 'Settings', icon: 'settings' },
];

const route = useRoute();
const router = useRouter();
const routeModes = new Set(nav.map((item) => item.mode).concat('profile'));

watch(
  () => route.name,
  (name) => {
    if (typeof name === 'string' && routeModes.has(name)) state.mode = name;
  },
  { immediate: true },
);

watch(
  () => state.mode,
  (mode) => {
    if (routeModes.has(mode) && route.name !== mode) void router.push({ name: mode });
  },
);

const status = ref<{ dataDir: string; hasDump: boolean; dumpSize: number | null; reader: DumpStatus | null } | null>(null);
const busy = ref(false);
const error = ref('');

function formatSize(bytes: number | null): string {
  if (bytes == null) return '?';
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function setMode(mode: string) {
  state.mode = mode as typeof state.mode;
}

(window as unknown as { showDetail?: (player: any) => void }).showDetail = (player: any) => {
  state.selected = player;
  state.mode = 'profile';
};

async function refreshStatus() {
  if (!window.api?.status) return;
  try {
    status.value = await window.api.status();
  } catch (e) {
    error.value = String(e);
  }
}

async function newData() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const r = await window.api.refresh();
    if (!r?.started) {
      await refreshStatus();
      error.value = status.value?.reader?.error || 'A scan is already running. Wait for it to finish.';
      return;
    }
    // The reader rewrites status.json while it scans; poll until it settles.
    const deadline = Date.now() + 180000;
    for (;;) {
      status.value = await window.api.status();
      if (status.value?.reader?.state !== 'scanning' || Date.now() >= deadline) break;
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
    await refreshStatus();
    const reader = status.value?.reader ?? null;
    if (reader?.state === 'scanning') {
      error.value = 'The scan is still running. Try Scan game again when it has finished.';
      return;
    }
    if (reader?.state === 'error') {
      error.value = reader.error || 'The scan failed.';
      return;
    }
    if (reader?.state === 'done' && !(await loadDump(true))) {
      error.value = state.loadError || 'The dump could not be loaded.';
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = false;
  }
}

async function reloadDump() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (!(await loadDump(true))) error.value = state.loadError || 'Could not reload the dump.';
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  await refreshStatus();
  // Startup is deliberately read-only: show the last completed dump, never
  // start a memory scan against Football Manager. A scan only starts after the
  // user presses "Scan game".
  if (status.value?.hasDump) {
    busy.value = true;
    try {
      if (!(await loadDump(false, false))) error.value = state.loadError || 'Could not load the saved dump.';
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
    } finally {
      busy.value = false;
    }
  }
});
</script>

<template>
  <ToastHost>
    <div class="grid h-full grid-rows-[auto_minmax(0,1fr)] bg-ink">
      <header class="flex flex-col border-b border-line">
        <div class="flex flex-wrap items-center gap-2 px-4 py-2">
          <span class="shrink-0 text-[14px] font-semibold text-slate-100">FM27 MetaScout</span>
           <UiButton
             :loading="busy"
             :disabled="busy"
             title="Scan Football Manager memory and load a new dump"
             @click="newData"
           >
             {{ busy ? 'Scanning…' : 'Scan game' }}
          </UiButton>
          <UiButton
            :loading="busy"
            :disabled="busy"
            title="Reload the current dump from disk (no new scan)"
            aria-label="Reload the current dump from disk (no new scan)"
            @click="reloadDump"
          >
            <UiIcon name="refresh" />
            {{ busy ? 'Refreshing…' : 'Refresh' }}
          </UiButton>

          <div class="flex flex-wrap items-center gap-3 border-l border-line pl-3">
            <div class="max-w-[280px] truncate whitespace-nowrap text-[11px]">
                <template v-if="state.meta.manager">
                  <span class="text-slate-200">{{ state.meta.manager }}</span>
                  <span v-if="state.meta.myClub" class="text-slate-400"> · {{ state.meta.myClub }}</span>
                </template>
                <span v-else class="text-slate-500">No manager</span>
            </div>
            <div class="whitespace-nowrap text-[11px] text-slate-300">
              {{ state.players.length }} players · {{ state.staff.length }} staff
            </div>
            <div class="whitespace-nowrap text-[11px]">
              <span class="text-slate-500">Date</span>
              <span class="ml-1 text-slate-200">{{ fmtDate(state.meta.gameDate) }}</span>
            </div>
          </div>

          <div class="ml-auto min-w-0 max-w-full truncate whitespace-nowrap text-[11px]">
            <span v-if="error" class="text-red-400">{{ error }}</span>
            <span v-else-if="status" class="text-slate-400">
              {{ status.hasDump ? `Dump ready · ${formatSize(status.dumpSize)}` : 'No dump loaded' }}
              <span v-if="status.reader?.state" class="opacity-60"> · reader: {{ status.reader.state }}</span>
            </span>
            <span v-else class="text-slate-400">Checking data…</span>
          </div>
        </div>

        <div class="flex overflow-x-auto px-2">
          <RouterLink
            v-for="item in nav"
            :key="item.mode"
            :to="{ name: item.mode }"
             class="shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-[12px]"
             :class="
               state.mode === item.mode
                 ? 'border-accent text-accent'
                 : 'border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200'
             "
            @click="setMode(item.mode)"
          >
            <UiIcon :name="item.icon" class="mr-1 inline-block" />
            {{ item.mode === 'shortlist' ? `Shortlist (${state.shortlist.size})` : item.label }}
          </RouterLink>
        </div>
      </header>

      <main class="min-h-0 overflow-auto p-4">
        <!-- Cache views so navigation never discards the current data/filter context. -->
        <RouterView v-slot="{ Component }">
          <KeepAlive>
            <component :is="Component" />
          </KeepAlive>
        </RouterView>
      </main>
    </div>
  </ToastHost>
</template>
