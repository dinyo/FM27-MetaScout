<script setup lang="ts">
import UiButton from '../components/ui/UiButton.vue';
import UiInput from '../components/ui/UiInput.vue';
import UiIcon from '../components/ui/UiIcon.vue';
import { computed, onMounted, ref } from 'vue';
import { Select } from '@vase-ui/vue/select';
import TeamGroupFilters from '../components/analysis/TeamGroupFilters.vue';
import Pitch from '../components/analysis/Pitch.vue';
import RemainingPlayers from '../components/analysis/RemainingPlayers.vue';
import { notify } from '../components/analysis/ToastHost.vue';
import { state } from '../stores/state';
import {
  XI_FORMATIONS, XI_FORMATION_ALIASES, XI_SELECTABLE_KEYS,
  autoDetectBestFormation, averageScore, findOptimalLineup, fmtMeta,
  indexPositionScores, isValidFormation, matchesTeamFilter, selectedTeamGroups, slotFmPositions,
  type Player, type ScoreIndex, type Slot,
} from '../lib/bestxi';
import { metricValueColorClass } from '../lib/rankings';

type TacticPosition = Slot & { key: string; label: string };
type TacticCell = TacticPosition | null;

const tacticPosition = (
  key: string,
  label: string,
  role: string,
  line: string,
  side: string,
  t: number,
  l: number,
): TacticPosition => ({ key, label, role, line, side, t, l });

const TACTIC_ROWS: TacticCell[][] = [
  [null,
    tacticPosition('st-l', 'ST-L', 'af', 'fw', 'CL', 13, 30),
    tacticPosition('st', 'ST', 'af', 'fw', 'C', 13, 50),
    tacticPosition('st-r', 'ST-R', 'af', 'fw', 'CR', 13, 70),
    null,
  ],
  [
    tacticPosition('aml', 'AML', 'wing', 'am', 'L', 31, 10),
    tacticPosition('amc-l', 'AMC-L', 'am', 'am', 'CL', 31, 35),
    tacticPosition('amc', 'AMC', 'am', 'am', 'C', 31, 50),
    tacticPosition('amc-r', 'AMC-R', 'am', 'am', 'CR', 31, 65),
    tacticPosition('amr', 'AMR', 'wing', 'am', 'R', 31, 90),
  ],
  [
    tacticPosition('ml', 'ML', 'wing', 'cm', 'L', 49, 10),
    tacticPosition('mc-l', 'MC-L', 'cm', 'cm', 'CL', 49, 35),
    tacticPosition('mc', 'MC', 'cm', 'cm', 'C', 49, 50),
    tacticPosition('mc-r', 'MC-R', 'cm', 'cm', 'CR', 49, 65),
    tacticPosition('mr', 'MR', 'wing', 'cm', 'R', 49, 90),
  ],
  [
    tacticPosition('wbl', 'WBL', 'wb', 'dm', 'L', 66, 10),
    tacticPosition('dm-l', 'DM-L', 'dm', 'dm', 'CL', 66, 35),
    tacticPosition('dm', 'DM', 'dm', 'dm', 'C', 66, 50),
    tacticPosition('dm-r', 'DM-R', 'dm', 'dm', 'CR', 66, 65),
    tacticPosition('wbr', 'WBR', 'wb', 'dm', 'R', 66, 90),
  ],
  [
    tacticPosition('dl', 'DL', 'fb', 'df', 'L', 82, 10),
    tacticPosition('dc-l', 'DC-L', 'cd', 'df', 'CL', 82, 35),
    tacticPosition('dc', 'DC', 'cd', 'df', 'C', 82, 50),
    tacticPosition('dc-r', 'DC-R', 'cd', 'df', 'CR', 82, 65),
    tacticPosition('dr', 'DR', 'fb', 'df', 'R', 82, 90),
  ],
  [null, null, tacticPosition('gk', 'GK', 'gk', 'gk', 'C', 95, 50), null, null],
];

const TACTIC_POSITIONS = TACTIC_ROWS.flatMap((row) => row)
  .filter((position): position is TacticPosition => position !== null);

const TACTIC_SHAPE_GROUPS = [
  ['dl', 'dc-l', 'dc', 'dc-r', 'dr'],
  ['ml', 'mc-l', 'mc', 'mc-r', 'mr', 'wbl', 'dm-l', 'dm', 'dm-r', 'wbr'],
  ['aml', 'amc-l', 'amc', 'amc-r', 'amr'],
  ['st-l', 'st', 'st-r'],
] as const;

const editorOpen = ref(false);
const renameOpen = ref(false);
const renameValue = ref('');
const renameError = ref('');
const tacticError = ref('');
const selectedTacticKeys = ref<string[]>([]);
const formationOptions = computed(() => [...new Set([...XI_SELECTABLE_KEYS, ...Object.keys(state.xiCustomFormations)])]);

const formationKey = computed({
  get: () => (XI_FORMATIONS[state.bestXiFormation] || state.xiCustomFormations[state.bestXiFormation] ? state.bestXiFormation : '4-3-3 DM Wide'),
  set: (value: string) => { state.bestXiFormation = value; },
});
const formation = computed<Slot[]>(() => {
  const custom = state.xiCustomFormations[formationKey.value];
  return isValidFormation(custom)
    ? custom
    : XI_FORMATIONS[formationKey.value] || XI_FORMATIONS['4-3-3 DM Wide'];
});
const isCustomFormation = computed(() => isValidFormation(state.xiCustomFormations[formationKey.value]));
const selectedTacticSlots = computed<Slot[]>(() =>
  TACTIC_POSITIONS
    .filter((position) => selectedTacticKeys.value.includes(position.key))
    .map(({ key: _key, label: _label, ...slot }) => ({ ...slot })),
);
const tacticShape = computed(() => TACTIC_SHAPE_GROUPS
  .map((group) => group.filter((key) => selectedTacticKeys.value.includes(key)).length)
  .filter((count) => count > 0)
  .join('-') || 'Custom');
const tacticName = computed(() => nextTacticName(tacticShape.value));
const threshold = computed(() => Math.max(1, Math.min(20, Number(state.xiProfThreshold) || 15)));
const groups = computed(() => selectedTeamGroups(state.xiTeamFilter));

function isIgnored(id: number | string): boolean {
  const ignored = state.xiIgnored as unknown;
  return ignored instanceof Set ? ignored.has(id) : Array.isArray(ignored) && ignored.includes(id);
}
function ignore(id: number | string): void {
  const ignored = state.xiIgnored as unknown;
  if (ignored instanceof Set) ignored.add(id);
  else state.xiIgnored = [...(Array.isArray(ignored) ? ignored : []), id] as never;
}
function clearIgnored(): void {
  const ignored = state.xiIgnored as unknown;
  if (ignored instanceof Set) ignored.clear();
  else state.xiIgnored = [] as never;
}
function restore(id: number | string): void {
  const ignored = state.xiIgnored as unknown;
  if (ignored instanceof Set) ignored.delete(id);
  else state.xiIgnored = (Array.isArray(ignored) ? ignored : []).filter((item) => item !== id) as never;
}

const myClub = computed(() => String(state.meta?.myClub || '').trim().toLowerCase());
const fullSquad = computed<Player[]>(() =>
  (state.players || []).filter((p) => String(p.club || '').toLowerCase() === myClub.value && matchesTeamFilter(p, groups.value)),
);
const squad = computed<Player[]>(() => fullSquad.value.filter((p) => !isIgnored(p.id)));
const ignoredPlayers = computed<Player[]>(() => fullSquad.value.filter((p) => isIgnored(p.id)));

const metaIndex = computed<ScoreIndex>(() => indexPositionScores(squad.value, 'meta'));
const paIndex = computed<ScoreIndex>(() => indexPositionScores(squad.value, 'metapa'));
const metaResult = computed(() => findOptimalLineup(squad.value, formation.value, metaIndex.value, threshold.value));
const paResult = computed(() => findOptimalLineup(squad.value, formation.value, paIndex.value, threshold.value));

function playersRemaining(result: { lineup: { player: Player | null }[] }): Player[] {
  const starters = new Set(result.lineup.map((slot) => slot.player?.id).filter(Boolean));
  return squad.value.filter((p) => !starters.has(p.id));
}

const metaRemainingPlayers = computed(() => playersRemaining(metaResult.value));
const paRemainingPlayers = computed(() => playersRemaining(paResult.value));

function autoFormation(): void {
  if (!myClub.value) {
    notify('Set your club in Settings first.', 'warning');
    return;
  }
  const best = autoDetectBestFormation(squad.value, 'meta', threshold.value);
  if (best.key) {
    state.bestXiFormation = best.key;
    const average = averageScore(best.result);
    notify(`Auto formation: ${best.key} · ${fmtMeta(average)}`, 'success');
  } else {
    notify('No useful formation found for this squad.', 'warning');
  }
}

function openPlayer(player: Player): void {
  (window as unknown as { showDetail?: (p: Player) => void }).showDetail?.(player);
}

function tacticKeyForSlot(slot: Slot): string | null {
  const position = slotFmPositions(slot)[0];
  const suffix = slot.side === 'CL' || slot.side === 'L' ? '-l' : slot.side === 'CR' || slot.side === 'R' ? '-r' : '';
  switch (position) {
    case 'ST': return `st${suffix}`;
    case 'AMC': return `amc${suffix}`;
    case 'MC': return `mc${suffix}`;
    case 'DM': return `dm${suffix}`;
    case 'DC': return `dc${suffix}`;
    case 'AML': return 'aml';
    case 'AMR': return 'amr';
    case 'ML': return 'ml';
    case 'MR': return 'mr';
    case 'WBL': return 'wbl';
    case 'WBR': return 'wbr';
    case 'DL': return 'dl';
    case 'DR': return 'dr';
    case 'GK': return 'gk';
    default: return null;
  }
}

function keysForFormation(slots: Slot[]): string[] {
  return [...new Set(slots.map(tacticKeyForSlot).filter((key): key is string => !!key))]
    .filter((key) => TACTIC_POSITIONS.some((position) => position.key === key));
}

function nextTacticName(shape: string): string {
  const base = `Custom ${shape}`;
  const used = new Set(Object.keys(state.xiCustomFormations));
  if (!used.has(base)) return base;
  for (let code = 66; code <= 90; code += 1) {
    const candidate = `${base} ${String.fromCharCode(code)}`;
    if (!used.has(candidate)) return candidate;
  }
  let index = 2;
  while (used.has(`${base} ${index}`)) index += 1;
  return `${base} ${index}`;
}

function openTacticBuilder(): void {
  tacticError.value = '';
  selectedTacticKeys.value = keysForFormation(formation.value);
  editorOpen.value = true;
}

function toggleTacticPosition(key: string): void {
  tacticError.value = '';
  const current = selectedTacticKeys.value;
  if (current.includes(key)) {
    selectedTacticKeys.value = current.filter((item) => item !== key);
    return;
  }
  if (current.length >= 11) {
    tacticError.value = 'A tactic can contain exactly 11 positions.';
    return;
  }
  selectedTacticKeys.value = [...current, key];
}

function renameCustomFormation(): void {
  const current = formationKey.value;
  if (!isCustomFormation.value) return;
  renameValue.value = current;
  renameError.value = '';
  renameOpen.value = true;
}

function saveRename(): void {
  const current = formationKey.value;
  const name = renameValue.value.trim();
  renameError.value = '';
  if (!name) {
    renameError.value = 'Enter a tactic name.';
    return;
  }
  if (name === current) {
    renameOpen.value = false;
    return;
  }
  if (XI_FORMATIONS[name] || state.xiCustomFormations[name]) {
    renameError.value = 'That tactic name is already in use.';
    return;
  }
  const next = { ...state.xiCustomFormations, [name]: state.xiCustomFormations[current] };
  delete next[current];
  state.xiCustomFormations = next;
  state.bestXiFormation = name;
  renameOpen.value = false;
  notify(`Tactic renamed to ${name}`, 'success');
}

function deleteCustomFormation(): void {
  const name = formationKey.value;
  if (!isCustomFormation.value) return;
  if (!window.confirm(`Delete custom tactic "${name}"?`)) return;
  const next = { ...state.xiCustomFormations };
  delete next[name];
  state.xiCustomFormations = next;
  state.bestXiFormation = '4-3-3 DM Wide';
  renameOpen.value = false;
  notify(`Custom tactic deleted: ${name}`, 'success');
}

function saveTactic(): void {
  tacticError.value = '';
  if (selectedTacticKeys.value.length !== 11 || !isValidFormation(selectedTacticSlots.value)) {
    tacticError.value = 'Select exactly 11 positions before saving.';
    return;
  }
  state.xiCustomFormations = {
    ...state.xiCustomFormations,
    [tacticName.value]: selectedTacticSlots.value.map((slot) => ({ ...slot })),
  };
  state.bestXiFormation = tacticName.value;
  editorOpen.value = false;
  notify(`Custom tactic added: ${tacticName.value}`, 'success');
}

onMounted(() => {
  const alias = XI_FORMATION_ALIASES[state.bestXiFormation];
  if (alias) state.bestXiFormation = alias;
});
</script>

<template>
  <div class="bestxi-page space-y-4">
    <header class="bestxi-header flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="text-lg font-semibold text-slate-100">Best XI</h1>
        <UiButton type="button" class="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-ink hover:brightness-110"
                 @click="autoFormation"><UiIcon name="wand" /> Auto formation</UiButton>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="bestxi-prof-filter inline-flex items-center gap-2 text-xs text-[#cbd5e1]">
          Min. position proficiency
          <UiInput v-model.number="state.xiProfThreshold" type="number" min="1" max="20" step="1"
                 class="w-14 rounded border border-[#475569] bg-[#1e293b] px-2 py-1 text-right text-slate-100" />
        </label>
        <Select.Root v-model="formationKey">
           <Select.Trigger class="bestxi-formation-select inline-flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-white hover:border-accent">
            <Select.Value />
            <Select.Icon><UiIcon name="chevron-down" /></Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Positioner>
               <Select.Popup class="z-50 max-h-80 overflow-auto rounded-md border border-line bg-panel p-1 shadow-xl">
                <Select.List>
                  <Select.Item v-for="key in formationOptions" :key="key" :value="key"
                                class="cursor-pointer rounded px-2 py-1.5 text-xs text-slate-200 data-[highlighted]:bg-accent data-[highlighted]:text-ink">
                    <Select.ItemText>{{ key }}</Select.ItemText>
                  </Select.Item>
                </Select.List>
              </Select.Popup>
            </Select.Positioner>
          </Select.Portal>
        </Select.Root>
        <UiButton type="button" class="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-ink hover:brightness-110"
                @click="openTacticBuilder"><UiIcon name="plus" /> Add tactic</UiButton>
        <template v-if="isCustomFormation">
           <UiButton type="button" class="rounded-md border border-slate-600 px-2.5 py-1.5 text-xs text-slate-200 hover:border-accent"
                  @click="renameCustomFormation">Rename</UiButton>
          <UiButton type="button" class="rounded-md border border-red-400/50 px-2.5 py-1.5 text-xs text-red-300 hover:bg-red-400/10"
                  @click="deleteCustomFormation">Delete</UiButton>
        </template>
      </div>
    </header>

     <section v-if="renameOpen" class="flex flex-wrap items-end gap-2 rounded-lg border border-line bg-panel p-3">
       <label class="min-w-[220px] flex-1 text-xs text-slate-400">
        Tactic name
         <UiInput v-model="renameValue" autofocus class="mt-1 w-full rounded border border-line bg-ink px-2 py-1.5 text-xs text-slate-100"
               @keyup.enter="saveRename" />
      </label>
       <UiButton type="button" class="rounded bg-accent px-3 py-1.5 text-xs font-semibold text-ink" @click="saveRename">Save</UiButton>
       <UiButton type="button" class="rounded border border-line px-3 py-1.5 text-xs text-slate-200 hover:bg-white/5"
              @click="renameOpen = false">Cancel</UiButton>
      <p v-if="renameError" class="basis-full text-xs text-rose-300">{{ renameError }}</p>
    </section>

     <section v-if="editorOpen" class="space-y-3 rounded-lg border border-line bg-panel p-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-sm font-semibold text-slate-100">Add custom tactic</h2>
           <p class="text-[11px] text-slate-400">Choose 11 position boxes. The tactic name is generated automatically.</p>
        </div>
         <div class="rounded-full border border-line bg-ink px-2.5 py-1 text-xs text-slate-400">
          {{ selectedTacticKeys.length }} / 11
        </div>
      </div>
       <div class="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-ink px-3 py-2">
        <span class="text-xs font-semibold text-slate-100">{{ tacticName }}</span>
         <span class="text-[11px] text-slate-400">Click a box to select or remove it</span>
      </div>
      <div class="custom-tactic-pitch tactic-board mx-auto max-w-[700px] space-y-4 rounded-lg border border-emerald-100/20 bg-[#0d301c] p-5">
        <div v-for="(row, rowIndex) in TACTIC_ROWS" :key="rowIndex" class="grid grid-cols-5 gap-3">
          <template v-for="(cell, cellIndex) in row" :key="cell?.key || `${rowIndex}-${cellIndex}`">
            <UiButton v-if="cell" type="button"
                    class="tactic-position-box"
                    :class="selectedTacticKeys.includes(cell.key) ? 'tactic-position-selected' : 'tactic-position-empty'"
                    :aria-pressed="selectedTacticKeys.includes(cell.key)"
                    @click="toggleTacticPosition(cell.key)">{{ cell.label }}</UiButton>
            <span v-else class="tactic-position-placeholder"></span>
          </template>
        </div>
      </div>
      <p v-if="tacticError" class="text-xs text-rose-300">{{ tacticError }}</p>
       <div class="flex flex-wrap gap-2">
         <UiButton type="button" class="rounded bg-accent px-3 py-1.5 text-xs font-semibold text-ink"
                :disabled="selectedTacticKeys.length !== 11" @click="saveTactic">Add tactic</UiButton>
         <UiButton type="button" class="rounded border border-line px-3 py-1.5 text-xs text-slate-200 hover:bg-white/5"
                @click="editorOpen = false">Cancel</UiButton>
      </div>
    </section>

     <div class="bestxi-team-bar rounded-lg border border-line bg-panel px-4 py-2.5">
      <TeamGroupFilters v-model="state.xiTeamFilter" label="Teams" />
    </div>

     <div v-if="!myClub" class="rounded-lg border border-dashed border-line px-4 py-10 text-center text-sm text-slate-400">
      Set your club in Settings to build a Best XI.
    </div>

    <div v-else class="bestxi-comparison">
      <section class="bestxi-panel bestxi-visual-card">
        <h2 class="bestxi-card-title">Meta</h2>
         <Pitch class="bestxi-pitch" :lineup="metaResult.lineup" title="Best XI" score-key="meta" @ignore="ignore" @select="openPlayer" />
        <div class="bestxi-average">
          <span>Average XI meta score:</span>
           <strong :class="metricValueColorClass('meta', metaResult.average)">{{ fmtMeta(metaResult.average) }}</strong>
        </div>
      </section>

      <RemainingPlayers class="bestxi-panel bestxi-remaining-card"
                        :players="metaRemainingPlayers" :scores="metaIndex" :threshold="threshold"
                         label="Remaining players · Meta" score-label="Meta" score-key="meta"
                        @ignore="ignore" @select="openPlayer" />

      <section class="bestxi-panel bestxi-visual-card">
        <h2 class="bestxi-card-title">PA meta</h2>
         <Pitch class="bestxi-pitch" :lineup="paResult.lineup" title="Best XI" score-key="metapa" @ignore="ignore" @select="openPlayer" />
        <div class="bestxi-average">
          <span>Average XI PA meta score:</span>
           <strong :class="metricValueColorClass('metapa', paResult.average)">{{ fmtMeta(paResult.average) }}</strong>
        </div>
      </section>

      <RemainingPlayers class="bestxi-panel bestxi-remaining-card"
                        :players="paRemainingPlayers" :scores="paIndex" :threshold="threshold"
                         label="Remaining players · PA meta" score-label="PA meta" score-key="metapa"
                        @ignore="ignore" @select="openPlayer" />
    </div>

    <section v-if="myClub && ignoredPlayers.length" class="bestxi-unavailable">
      <div class="flex items-center justify-between gap-2">
        <div class="bestxi-unavailable-title mb-0">🚫 Unavailable</div>
        <UiButton type="button" class="rounded border border-red-400/50 px-2 py-1 text-[10px] font-semibold text-red-300 hover:bg-red-400/10"
                @click="clearIgnored">Clear all</UiButton>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <div v-for="player in ignoredPlayers" :key="player.id" class="bestxi-unavailable-player">
          <UiButton type="button" class="truncate text-left text-[11px] text-rose-100 hover:text-white"
                  @click="openPlayer(player)">{{ player.name }}</UiButton>
          <UiButton type="button" class="bestxi-restore" :aria-label="`Restore ${player.name}`"
                  :title="`Restore ${player.name}`" @click="restore(player.id)"><UiIcon name="plus" /></UiButton>
        </div>
      </div>
    </section>
  </div>
</template>
