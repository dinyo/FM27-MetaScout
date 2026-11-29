<script setup lang="ts">
import UiInput from './ui/UiInput.vue';
import UiCheckbox from './ui/UiCheckbox.vue';
import UiSelect from './ui/UiSelect.vue';
import UiButton from './ui/UiButton.vue';
import UiIcon from './ui/UiIcon.vue';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { state, applyFilters, loadHistory } from '../stores/state';
import { parseMoney } from '../lib/format';
import {
  ATTR_LABEL,
  META_POSITIONS,
  attrName,
  normalizeMetaPosition,
  POS_TO_META_GROUP,
  ROLES,
  roleName,
  STAFF_ATTR_LABEL,
  staffAttrName,
  staffRoleKeys,
  footLabel,
} from '../lib/models';

interface Rule {
  k: string;
  min: number | null;
  max: number | null;
}

// Pitch node layout, copied from superscout24 (viewBox 0 0 100 104).
const POSITIONS: Array<{ code: string; x: number; y: number }> = [
  { code: 'GK', x: 50, y: 93 },
  { code: 'DR', x: 76, y: 78 },
  { code: 'DC', x: 50, y: 80 },
  { code: 'DL', x: 24, y: 78 },
  { code: 'WBR', x: 89, y: 64 },
  { code: 'WBL', x: 11, y: 64 },
  { code: 'DM', x: 50, y: 57 },
  { code: 'MR', x: 89, y: 42 },
  { code: 'MC', x: 50, y: 42 },
  { code: 'ML', x: 11, y: 42 },
  { code: 'AMR', x: 83, y: 24 },
  { code: 'AMC', x: 50, y: 24 },
  { code: 'AML', x: 17, y: 24 },
  { code: 'ST', x: 50, y: 9 },
];

const f = state.filters;
type SavedFilter = { name: string; filters: Record<string, unknown>; metaViewPos: string | null; histPeriod?: string };
const savedFilters = ref<SavedFilter[]>([]);
const selectedPreset = ref('');

function filterGroupKey(section: Element): string {
  const declared = section.getAttribute('data-filter-group');
  if (declared) return declared;
  const heading = section.querySelector('h3');
  return (heading?.textContent || 'filters').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function toggleFilterGroup(e: MouseEvent): void {
  const heading = (e.target as HTMLElement).closest('h3');
  const section = heading?.closest('section');
  if (!section) return;
  const closed = !section.classList.contains('filter-group-collapsed');
  section.classList.toggle('filter-group-collapsed', closed);
  try {
    localStorage.setItem(
      `fm27ms_filter_group_${state.mode}_${filterGroupKey(section)}`,
      closed ? '1' : '0',
    );
  } catch {
    /* storage may be unavailable */
  }
}

onMounted(() => {
  document.querySelectorAll('.filter-sidebar > section').forEach((section) => {
    try {
      if (
        localStorage.getItem(`fm27ms_filter_group_${state.mode}_${filterGroupKey(section)}`) === '1'
      ) {
        section.classList.add('filter-group-collapsed');
      }
    } catch {
      /* storage may be unavailable */
    }
  });
});

function presetStorageKey(): string {
  return `fm27ms_filter_presets_${state.mode}`;
}

function readSavedFilters(): SavedFilter[] {
  try {
    const stored = localStorage.getItem(presetStorageKey());
    // Preserve the old single-preset store for the Players tab only.
    const value = JSON.parse(
      stored ?? (state.mode === 'players' ? localStorage.getItem('fm27ms_filter_presets') || '[]' : '[]'),
    );
    return Array.isArray(value) ? value.filter((item) => item && typeof item.name === 'string' && item.filters) : [];
  } catch {
    return [];
  }
}

function persistSavedFilters(): void {
  try {
    localStorage.setItem(presetStorageKey(), JSON.stringify(savedFilters.value));
  } catch {
    /* storage may be unavailable */
  }
}

savedFilters.value = readSavedFilters();

// Local fields keep typing cheap. commit() writes them into the store's filter
// object (the shape applyFilters reads) and re-applies filters, debounced so a
// keystroke does not re-filter thousands of rows.
const filters = reactive({
  search: String(f.search ?? ''),
  pos: Array.isArray(f.pos) ? [...f.pos] : ([] as string[]),
  posMinProf: String(f.posMinProf ?? 15),
  ageMin: String(f.ageMin ?? 0),
  // 999 / 99 are "no upper bound" sentinels; show an empty box instead.
  ageMax: f.ageMax === 99 ? '' : String(f.ageMax ?? ''),
  caMin: String(f.caMin ?? 0),
  caMax: f.caMax === 999 ? '' : String(f.caMax ?? ''),
  paMin: String(f.paMin ?? 0),
  paMax: f.paMax === 999 ? '' : String(f.paMax ?? ''),
  metaMin: String(f.metaMin ?? 0),
  metaMax: f.metaMax === 99 ? '' : String(f.metaMax ?? ''),
  metaPaMin: String(f.metaPaMin ?? 0),
  metaPaMax: f.metaPaMax === 99 ? '' : String(f.metaPaMax ?? ''),
  heightMin: String(f.heightMin ?? 0),
  heightMax: f.heightMax === 999 ? '' : String(f.heightMax ?? ''),
  foot: String(f.foot ?? ''),
  valueMax: f.valueMax == null ? '' : String(f.valueMax),
  feeMax: f.feeMax == null ? '' : String(f.feeMax),
  wageMax: f.wageMax == null ? '' : String(f.wageMax),
  nat: String(f.nat ?? ''),
  div: String(f.div ?? ''),
  gender: String(f.gender ?? ''),
  transferStatus: String(f.transferStatus ?? ''),
  contract: String(f.contract ?? ''),
  role: String(f.role ?? ''),
  staffRole: String(f.staffRole ?? ''),
  euOnly: Boolean(f.euOnly),
  wonderkidOnly: Boolean(f.wonderkidOnly),
  recruitableOnly: f.recruitableOnly !== false,
  shortlistOnly: Boolean(f.shortlistOnly),
  myClubOnly: Boolean(f.myClubOnly),
  freeOnly: Boolean(f.freeOnly),
  listedOnly: Boolean(f.listedOnly),
  gameInterest: String(f.gameInterest ?? ''),
  growthMin: f.growthMin == null ? '' : String(f.growthMin),
  growthMax: f.growthMax == null ? '' : String(f.growthMax),
  newOnly: Boolean(f.newOnly),
});

// Store-driven controls outside this sidebar (for example filter chips) can
// change any filter. Keep every local input draft aligned before a later commit.
function readDraftFromStore() {
  return {
    search: String(f.search ?? ''),
    pos: Array.isArray(f.pos) ? [...f.pos] : [],
    posMinProf: String(f.posMinProf ?? 15),
    ageMin: String(f.ageMin ?? 0),
    ageMax: f.ageMax === 99 ? '' : String(f.ageMax ?? ''),
    caMin: String(f.caMin ?? 0),
    caMax: f.caMax === 999 ? '' : String(f.caMax ?? ''),
    paMin: String(f.paMin ?? 0),
    paMax: f.paMax === 999 ? '' : String(f.paMax ?? ''),
    metaMin: String(f.metaMin ?? 0),
    metaMax: f.metaMax === 99 ? '' : String(f.metaMax ?? ''),
    metaPaMin: String(f.metaPaMin ?? 0),
    metaPaMax: f.metaPaMax === 99 ? '' : String(f.metaPaMax ?? ''),
    heightMin: String(f.heightMin ?? 0),
    heightMax: f.heightMax === 999 ? '' : String(f.heightMax ?? ''),
    foot: String(f.foot ?? ''),
    valueMax: f.valueMax == null ? '' : String(f.valueMax),
    feeMax: f.feeMax == null ? '' : String(f.feeMax),
    wageMax: f.wageMax == null ? '' : String(f.wageMax),
    nat: String(f.nat ?? ''),
    div: String(f.div ?? ''),
    gender: String(f.gender ?? ''),
    transferStatus: String(f.transferStatus ?? ''),
    contract: String(f.contract ?? ''),
    role: String(f.role ?? ''),
    staffRole: String(f.staffRole ?? ''),
    euOnly: Boolean(f.euOnly),
    wonderkidOnly: Boolean(f.wonderkidOnly),
    recruitableOnly: f.recruitableOnly !== false,
    shortlistOnly: Boolean(f.shortlistOnly),
    myClubOnly: Boolean(f.myClubOnly),
    freeOnly: Boolean(f.freeOnly),
    listedOnly: Boolean(f.listedOnly),
    gameInterest: String(f.gameInterest ?? ''),
    growthMin: f.growthMin == null ? '' : String(f.growthMin),
    growthMax: f.growthMax == null ? '' : String(f.growthMax),
    newOnly: Boolean(f.newOnly),
  };
}

let lastStoreDraft = readDraftFromStore();
let committing = false;
function syncDraftFromStore(): void {
  const next = readDraftFromStore();
  for (const key of Object.keys(next) as Array<keyof typeof next>) {
    const previousValue = lastStoreDraft[key];
    const nextValue = next[key];
    const changed = Array.isArray(nextValue)
      ? !Array.isArray(previousValue) ||
        nextValue.length !== previousValue.length ||
        nextValue.some((value, index) => value !== previousValue[index])
      : nextValue !== previousValue;
    if (!committing && changed) {
      // Keep externally changed fields in sync without discarding unrelated
      // local drafts that have not yet been committed.
      (filters as any)[key] = Array.isArray(nextValue) ? [...nextValue] : nextValue;
    }
  }
  lastStoreDraft = next;
}

watch(
  f,
  syncDraftFromStore,
  { deep: true, flush: 'sync' },
);

// Advanced attribute rule builder holds a local draft until "Add rule".
const draft = reactive({ k: '', min: '', max: '' });

const staffMode = computed(() => state.mode === 'staff');
const historyReady = computed(
  () => !!state.hist && state.hist.dates.length >= 2 && state.hist.map.size > 0,
);

const attrOptions = computed<string[]>(() =>
  staffMode.value ? Object.keys(STAFF_ATTR_LABEL) : Object.keys(ATTR_LABEL),
);

function attrLabel(key: string): string {
  return staffMode.value ? staffAttrName(key) : attrName(key);
}

// Keep the draft pointing at a valid key when the attribute set changes.
watch(staffMode, () => {
  draft.k = attrOptions.value[0] ?? '';
  draft.min = '';
  draft.max = '';
}, { immediate: true });

const staffRoles = computed<string[]>(() =>
  [...new Set((state.staff as any[]).flatMap((p) => staffRoleKeys(p)))].sort(
    (a, b) => a.localeCompare(b),
  ),
);
const interestOptions = computed<string[]>(() =>
  [...new Set((state.players as any[]).map((p) => String(p.gameInterest || '').trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  ),
);
interface DivisionOption {
  name: string;
  playerCount: number;
}

const divisionOptions = computed<DivisionOption[]>(() => {
  const rows = (staffMode.value ? state.staff : state.players) as any[];
  const counts = new Map<string, number>();
  for (const row of rows) {
    const name = String(row.div || '').trim();
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()].map(([name, playerCount]) => ({ name, playerCount }));
});
const filteredDivisionOptions = computed<DivisionOption[]>(() => {
  const query = filters.div.trim().toLocaleLowerCase();
  const matches = divisionOptions.value
    .filter((division) => !query || division.name.toLocaleLowerCase().includes(query))
    .sort((a, b) => query
      ? a.name.localeCompare(b.name)
      : b.playerCount - a.playerCount || a.name.localeCompare(b.name));
  return matches.slice(0, query ? 50 : 12);
});
const divisionSuggestionsOpen = ref(false);
const highlightedDivision = ref(-1);

function openDivisionSuggestions(): void {
  divisionSuggestionsOpen.value = true;
  highlightedDivision.value = -1;
}

function closeDivisionSuggestions(): void {
  window.setTimeout(() => {
    divisionSuggestionsOpen.value = false;
    highlightedDivision.value = -1;
  }, 120);
}

function selectDivision(division: string): void {
  filters.div = division;
  divisionSuggestionsOpen.value = false;
  highlightedDivision.value = -1;
  commitNow();
}

function onDivisionKeydown(event: KeyboardEvent): void {
  const options = filteredDivisionOptions.value;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    divisionSuggestionsOpen.value = true;
    highlightedDivision.value = options.length
      ? (highlightedDivision.value + 1) % options.length
      : -1;
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    divisionSuggestionsOpen.value = true;
    highlightedDivision.value = options.length
      ? (highlightedDivision.value - 1 + options.length) % options.length
      : -1;
  } else if (event.key === 'Enter' && divisionSuggestionsOpen.value && highlightedDivision.value >= 0) {
    event.preventDefault();
    const option = options[highlightedDivision.value];
    if (option) selectDivision(option.name);
  } else if (event.key === 'Escape') {
    divisionSuggestionsOpen.value = false;
    highlightedDivision.value = -1;
  }
}
const footOptions = computed<string[]>(() => {
  const order: Record<string, number> = { right: 0, rechts: 0, left: 1, links: 1, both: 2, beide: 2 };
  return [...new Set((state.players as any[]).map((p) => String(p.foot || '').trim()).filter(Boolean))].sort(
    (a, b) => (order[a.toLowerCase()] ?? 9) - (order[b.toLowerCase()] ?? 9) || a.localeCompare(b),
  );
});

const savedFilterOptions = computed(() => [
  { value: '', label: 'Choose a saved filter' },
  ...savedFilters.value.map((preset) => ({ value: preset.name, label: preset.name })),
]);
const metaPositionOptions = computed(() => [
  { value: '', label: 'Best' },
  ...META_POSITIONS.map((pos) => ({ value: pos, label: `${pos} — ${POS_TO_META_GROUP[pos]}` })),
]);
const roleOptions = computed(() => [
  { value: '', label: 'All' },
  ...ROLES.map((role) => ({ value: role.id, label: roleName(role.id) })),
]);
const staffRoleOptions = computed(() => [
  { value: '', label: 'All' },
  ...staffRoles.value.map((role) => ({ value: role, label: role })),
]);
const footSelectOptions = computed(() => [
  { value: '', label: 'All' },
  ...footOptions.value.map((foot) => ({ value: foot, label: footLabel({ foot }) })),
]);
const historyOptions = [
  { value: 'last', label: 'Since last dump' },
  { value: 'm6', label: 'Last 6 months' },
  { value: 'y1', label: 'Last year' },
  { value: 'season', label: 'This season' },
  { value: 'all', label: 'Since tracking began' },
];
const genderOptions = [
  { value: '', label: 'All' },
  { value: 'm', label: 'Men' },
  { value: 'v', label: 'Women' },
];
const transferOptions = [
  { value: '', label: 'All' },
  { value: 'sale', label: 'For sale' },
  { value: 'loan', label: 'For loan' },
  { value: 'any', label: 'Either' },
];
const contractOptions = [
  { value: '', label: 'All' },
  { value: 'free', label: 'Free agent' },
  { value: 'exp6', label: '< 6 mo' },
  { value: 'exp12', label: '< 1 yr' },
];
const interestSelectOptions = computed(() => [
  { value: '', label: interestOptions.value.length ? 'All' : 'Unavailable in player data' },
  ...interestOptions.value.map((interest) => ({ value: interest, label: interest })),
]);
const attrSelectOptions = computed(() =>
  attrOptions.value.map((key) => ({ value: key, label: attrLabel(key) })),
);
// Rules are read from the store so add/remove always reflects the applied set.
const rules = computed<Rule[]>(() =>
  (staffMode.value ? f.advStaffF : f.advF) as Rule[],
);

function num(value: unknown, fallback: number): number {
  const text = String(value ?? '');
  const n = Number(text);
  return text.trim() !== '' && Number.isFinite(n) ? n : fallback;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const text = String(value ?? '').trim();
  const parsed = text === '' ? fallback : Number.parseInt(text, 10);
  return Math.max(min, Math.min(max, Number.isFinite(parsed) ? parsed : fallback));
}

function money(value: string): number | null {
  return value.trim() === '' ? null : parseMoney(value);
}

let commitTimer = 0;

/** Debounced commit for text/number input. */
function commit(): void {
  window.clearTimeout(commitTimer);
  commitTimer = window.setTimeout(commitNow, 120);
}

/** Write every local field into the store and re-apply filters. */
function commitNow(): void {
  window.clearTimeout(commitTimer);
  committing = true;
  try {
    f.search = filters.search.trim();
    f.nat = filters.nat.trim();
    f.pos = [...filters.pos];
     // Match superscout24's live input handler: an empty value becomes the
     // lowest valid threshold, while reset/restore explicitly uses 15.
     f.posMinProf = clampInt(filters.posMinProf, 1, 1, 20);
    f.ageMin = num(filters.ageMin, 0);
    f.ageMax = num(filters.ageMax, 99);
    f.caMin = num(filters.caMin, 0);
    f.caMax = num(filters.caMax, 999);
    f.paMin = num(filters.paMin, 0);
    f.paMax = num(filters.paMax, 999);
    f.metaMin = num(filters.metaMin, 0);
    f.metaMax = num(filters.metaMax, 99);
    f.metaPaMin = num(filters.metaPaMin, 0);
    f.metaPaMax = num(filters.metaPaMax, 99);
    f.heightMin = num(filters.heightMin, 0);
    f.heightMax = num(filters.heightMax, 999);
    f.foot = filters.foot;
    f.valueMax = money(filters.valueMax);
    f.feeMax = money(filters.feeMax);
    f.wageMax = money(filters.wageMax);
    f.div = filters.div.trim();
    f.gender = filters.gender as typeof f.gender;
    f.transferStatus = filters.transferStatus as typeof f.transferStatus;
    f.contract = filters.contract as typeof f.contract;
    f.role = filters.role;
    f.staffRole = filters.staffRole;
    f.euOnly = filters.euOnly;
    f.wonderkidOnly = filters.wonderkidOnly;
    f.recruitableOnly = filters.recruitableOnly;
    f.shortlistOnly = filters.shortlistOnly;
    f.myClubOnly = filters.myClubOnly;
    f.freeOnly = filters.freeOnly;
    f.listedOnly = filters.listedOnly;
    f.gameInterest = filters.gameInterest;
    f.growthMin = filters.growthMin.trim() === '' ? null : num(filters.growthMin, 0);
    f.growthMax = filters.growthMax.trim() === '' ? null : num(filters.growthMax, 0);
    f.newOnly = filters.newOnly;
  } finally {
    committing = false;
  }
  filters.posMinProf = String(f.posMinProf ?? 15);
  applyFilters();
}

/** Change the position used for meta display and re-apply. */
function onMetaViewChange(value?: string): void {
  state.metaViewPos = normalizeMetaPosition(value || '');
  applyFilters();
}

function onHistoryPeriodChange(value?: string): void {
  state.histPeriod = value || 'last';
  void loadHistory().then(applyFilters);
}

function addRule(): void {
  if (!draft.k) return;
  const min = draft.min.trim() === '' ? null : num(draft.min, 0);
  const max = draft.max.trim() === '' ? null : num(draft.max, 0);
  if (min == null && max == null) return;
  const list = (staffMode.value ? f.advStaffF : f.advF) as Rule[];
  list.push({ k: draft.k, min, max });
  draft.min = '';
  draft.max = '';
  applyFilters();
}

function removeRule(i: number): void {
  const list = (staffMode.value ? f.advStaffF : f.advF) as Rule[];
  list.splice(i, 1);
  applyFilters();
}

/** Position nodes are tri-state-free toggles: click adds, click again removes. */
function togglePos(code: string): void {
  const i = filters.pos.indexOf(code);
  if (i >= 0) filters.pos.splice(i, 1);
  else filters.pos.push(code);
  commitNow();
}

function isSelected(code: string): boolean {
  return filters.pos.includes(code);
}

const active = computed(() => ({
  search: filters.search.trim() !== '',
  metaView: state.metaViewPos != null && state.metaViewPos !== '',
  position: filters.pos.length > 0,
  quality:
    filters.ageMin !== '0' ||
    filters.ageMax !== '' ||
    filters.caMin !== '0' ||
    filters.caMax !== '' ||
    filters.paMin !== '0' ||
    filters.paMax !== '' ||
    (!staffMode.value &&
      (filters.metaMin !== '0' ||
        filters.metaMax !== '' ||
        filters.metaPaMin !== '0' ||
        filters.metaPaMax !== '' ||
        filters.wonderkidOnly)),
  physical: filters.heightMin !== '0' || filters.heightMax !== '' || filters.foot !== '',
  financial: filters.valueMax.trim() !== '' || filters.feeMax.trim() !== '' || filters.wageMax.trim() !== '',
  origin: filters.nat.trim() !== '' || filters.div.trim() !== '' || filters.euOnly,
  role: filters.role !== '',
  staffRole: filters.staffRole !== '' || filters.recruitableOnly,
  availability:
    (filters.myClubOnly && state.mode !== 'myplayer') ||
    filters.shortlistOnly ||
    filters.listedOnly ||
    filters.freeOnly ||
    filters.gender !== '' ||
    filters.transferStatus !== '' ||
    filters.contract !== '' ||
    filters.gameInterest !== '',
  development:
    !staffMode.value &&
    !state.hideCapa &&
    historyReady.value &&
    (filters.growthMin !== '' || filters.growthMax !== '' || filters.newOnly),
  advanced: rules.value.length > 0,
}));

function reset(): void {
  window.clearTimeout(commitTimer);
  Object.assign(filters, {
    search: '',
    pos: [],
    posMinProf: '15',
    ageMin: '0',
    ageMax: '',
    caMin: '0',
    caMax: '',
    paMin: '0',
    paMax: '',
    metaMin: '0',
    metaMax: '',
    metaPaMin: '0',
    metaPaMax: '',
    heightMin: '0',
    heightMax: '',
    foot: '',
    valueMax: '',
    feeMax: '',
    wageMax: '',
    nat: '',
    div: '',
    gender: '',
    transferStatus: '',
    contract: '',
    role: '',
    staffRole: '',
    euOnly: false,
    wonderkidOnly: false,
    recruitableOnly: true,
    shortlistOnly: false,
    myClubOnly: false,
    freeOnly: false,
    listedOnly: false,
    gameInterest: '',
    growthMin: '',
    growthMax: '',
    newOnly: false,
  });
  draft.min = '';
  draft.max = '';
  f.advF = [];
  f.advStaffF = [];
  state.metaViewPos = null;
  Object.assign(f, {
    search: '',
    nat: '',
    div: '',
    gender: '',
    pos: [],
    posMinProf: 15,
    ageMin: 0,
    ageMax: 99,
    caMin: 0,
    caMax: 999,
    paMin: 0,
    paMax: 999,
    heightMin: 0,
    heightMax: 999,
    foot: '',
    metaMin: 0,
    metaMax: 99,
    metaPaMin: 0,
    metaPaMax: 99,
    transferStatus: '',
    contract: '',
    role: '',
    staffRole: '',
    euOnly: false,
    wonderkidOnly: false,
    recruitableOnly: true,
    feeMax: null,
    wageMax: null,
    valueMax: null,
    shortlistOnly: false,
    myClubOnly: false,
    freeOnly: false,
    listedOnly: false,
    gameInterest: '',
    growthMin: null,
    growthMax: null,
    newOnly: false,
  });
  applyFilters();
}

function savePreset(): void {
  const name = window.prompt('Name this filter preset:')?.trim();
  if (!name) return;
  const preset: SavedFilter = {
    name,
    filters: JSON.parse(JSON.stringify(f)),
    metaViewPos: state.metaViewPos,
    histPeriod: state.histPeriod,
  };
  const existing = savedFilters.value.findIndex((item) => item.name.toLowerCase() === name.toLowerCase());
  if (existing >= 0) savedFilters.value.splice(existing, 1, preset);
  else savedFilters.value.push(preset);
  selectedPreset.value = name;
  persistSavedFilters();
}

function loadPreset(): void {
  const preset = savedFilters.value.find((item) => item.name === selectedPreset.value);
  if (!preset) return;
  Object.assign(f, preset.filters);
  state.metaViewPos = normalizeMetaPosition(preset.metaViewPos);
  if (preset.histPeriod) state.histPeriod = preset.histPeriod;
  Object.assign(filters, {
    search: String(f.search ?? ''), pos: Array.isArray(f.pos) ? [...f.pos] : [],
    posMinProf: String(f.posMinProf ?? 15), ageMin: String(f.ageMin ?? 0),
    ageMax: f.ageMax === 99 ? '' : String(f.ageMax ?? ''), caMin: String(f.caMin ?? 0),
    caMax: f.caMax === 999 ? '' : String(f.caMax ?? ''), paMin: String(f.paMin ?? 0),
    paMax: f.paMax === 999 ? '' : String(f.paMax ?? ''), metaMin: String(f.metaMin ?? 0),
    metaMax: f.metaMax === 99 ? '' : String(f.metaMax ?? ''), metaPaMin: String(f.metaPaMin ?? 0),
    metaPaMax: f.metaPaMax === 99 ? '' : String(f.metaPaMax ?? ''), heightMin: String(f.heightMin ?? 0),
    heightMax: f.heightMax === 999 ? '' : String(f.heightMax ?? ''), foot: String(f.foot ?? ''),
    valueMax: f.valueMax == null ? '' : String(f.valueMax), feeMax: f.feeMax == null ? '' : String(f.feeMax),
    wageMax: f.wageMax == null ? '' : String(f.wageMax), nat: String(f.nat ?? ''), div: String(f.div ?? ''),
    gender: String(f.gender ?? ''), transferStatus: String(f.transferStatus ?? ''),
    contract: String(f.contract ?? ''), role: String(f.role ?? ''), staffRole: String(f.staffRole ?? ''),
    euOnly: Boolean(f.euOnly), wonderkidOnly: Boolean(f.wonderkidOnly), recruitableOnly: Boolean(f.recruitableOnly),
    shortlistOnly: Boolean(f.shortlistOnly), myClubOnly: Boolean(f.myClubOnly), freeOnly: Boolean(f.freeOnly),
    listedOnly: Boolean(f.listedOnly), gameInterest: String(f.gameInterest ?? ''),
    growthMin: f.growthMin == null ? '' : String(f.growthMin),
    growthMax: f.growthMax == null ? '' : String(f.growthMax), newOnly: Boolean(f.newOnly),
  });
  void loadHistory().then(applyFilters);
}

function deletePreset(): void {
  if (!selectedPreset.value) return;
  savedFilters.value = savedFilters.value.filter((item) => item.name !== selectedPreset.value);
  selectedPreset.value = '';
  persistSavedFilters();
}

onBeforeUnmount(() => window.clearTimeout(commitTimer));
</script>

<template>
  <aside
    class="filter-sidebar flex h-full min-h-0 w-full flex-col gap-3 overflow-y-auto rounded-md border border-line bg-panel p-3 text-[12px]"
    @click="toggleFilterGroup"
  >
    <!-- SEARCH -->
    <section class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Search
        <span v-if="active.search" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <UiInput
        v-model="filters.search"
        class="filter-input w-full"
        placeholder="Search name or club"
        @input="commit()"
      />
    </section>

    <section class="flex flex-col gap-1.5">
      <h3 class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Saved filters</h3>
      <UiSelect v-model="selectedPreset" :options="savedFilterOptions" class="filter-input w-full" aria-label="Saved filter presets" />
      <div class="flex gap-1.5">
        <UiButton type="button" class="flex-1 rounded border border-line px-2 py-1 text-[11px] text-slate-300 hover:bg-white/5" @click="savePreset">Save current</UiButton>
        <UiButton type="button" class="flex-1 rounded border border-line px-2 py-1 text-[11px] text-slate-300 hover:bg-white/5 disabled:opacity-40" :disabled="!selectedPreset" @click="loadPreset">Load</UiButton>
      <UiButton type="button" class="rounded border border-line px-2 py-1 text-[11px] text-slate-300 hover:bg-white/5 disabled:opacity-40" :disabled="!selectedPreset" title="Delete saved filter" @click="deletePreset"><UiIcon name="trash" /></UiButton>
      </div>
    </section>

    <!-- META FOR POSITION -->
    <section v-if="!staffMode" class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Meta for position
        <span v-if="active.metaView" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <UiSelect
        :model-value="state.metaViewPos ?? ''"
        :options="metaPositionOptions"
        class="filter-input w-full"
        aria-label="Meta position"
        @update:model-value="onMetaViewChange"
      />
    </section>

    <!-- POSITION -->
    <section v-if="!staffMode" class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Position
        <span v-if="active.position" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <svg viewBox="0 0 100 104" xmlns="http://www.w3.org/2000/svg" class="block h-auto w-full">
        <rect x="1" y="1" width="98" height="102" rx="3" fill="#12301c" stroke="#2a3441" />
        <line x1="1" y1="52" x2="99" y2="52" stroke="#2a4a34" />
        <circle cx="50" cy="52" r="10" fill="none" stroke="#2a4a34" />
        <rect x="30" y="1" width="40" height="14" fill="none" stroke="#2a4a34" />
        <rect x="30" y="89" width="40" height="14" fill="none" stroke="#2a4a34" />
        <g
          v-for="p in POSITIONS"
          :key="p.code"
          class="cursor-pointer select-none"
          :transform="`translate(${p.x},${p.y})`"
          @click="togglePos(p.code)"
        >
          <circle
            r="7.5"
            :fill="isSelected(p.code) ? 'var(--accent)' : '#16342a'"
            :stroke="isSelected(p.code) ? '#a6d5ae' : '#2a4a34'"
            stroke-width="0.8"
            class="transition-colors hover:stroke-accent"
          />
          <text
            text-anchor="middle"
            dominant-baseline="central"
            font-size="5"
            font-weight="700"
            :fill="isSelected(p.code) ? 'var(--bg)' : '#cbd5e1'"
            style="pointer-events: none"
          >
            {{ p.code }}
          </text>
        </g>
      </svg>
      <label class="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
        Min. proficiency
        <UiInput
          v-model="filters.posMinProf"
          type="number"
          min="1"
          max="20"
          step="1"
          class="filter-input w-14"
          @input="commit()"
          @change="commitNow()"
        />
      </label>
    </section>

    <!-- QUALITY & AGE -->
    <section class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Quality &amp; age
        <span v-if="active.quality" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>

      <div class="flex flex-col gap-1 text-[11px] text-slate-400">
        <span>Age</span>
        <div class="flex items-center gap-1">
          <UiInput v-model="filters.ageMin" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Min" @input="commit()" />
          <span class="text-slate-600">–</span>
          <UiInput v-model="filters.ageMax" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Max" @input="commit()" />
        </div>
      </div>

      <div class="flex flex-col gap-1 text-[11px] text-slate-400">
        <span>CA</span>
        <div class="flex items-center gap-1">
          <UiInput v-model="filters.caMin" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Min" @input="commit()" />
          <span class="text-slate-600">–</span>
          <UiInput v-model="filters.caMax" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Max" @input="commit()" />
        </div>
      </div>

      <div class="flex flex-col gap-1 text-[11px] text-slate-400">
        <span>PA</span>
        <div class="flex items-center gap-1">
          <UiInput v-model="filters.paMin" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Min" @input="commit()" />
          <span class="text-slate-600">–</span>
          <UiInput v-model="filters.paMax" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Max" @input="commit()" />
        </div>
      </div>

      <div v-if="!staffMode" class="flex flex-col gap-1 text-[11px] text-slate-400">
        <span>Meta</span>
        <div class="flex items-center gap-1">
          <UiInput v-model="filters.metaMin" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Min" @input="commit()" />
          <span class="text-slate-600">–</span>
          <UiInput v-model="filters.metaMax" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Max" @input="commit()" />
        </div>
      </div>
      <div v-if="!staffMode" class="flex flex-col gap-1 text-[11px] text-slate-400">
        <span>PA-meta</span>
        <div class="flex items-center gap-1">
          <UiInput v-model="filters.metaPaMin" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Min" @input="commit()" />
          <span class="text-slate-600">–</span>
          <UiInput v-model="filters.metaPaMax" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Max" @input="commit()" />
        </div>
      </div>

      <label v-if="!staffMode" class="flex cursor-pointer items-center gap-2 text-slate-300">
        <UiCheckbox v-model="filters.wonderkidOnly" aria-label="Wonderkids only" @change="commitNow()" />
        Wonderkids only
      </label>
    </section>

    <!-- TACTICAL ROLE (players only) -->
    <section v-if="!staffMode" class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Tactical role
        <span v-if="active.role" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <UiSelect v-model="filters.role" :options="roleOptions" class="filter-input w-full" aria-label="Tactical role" @update:model-value="commitNow" />
    </section>

    <!-- STAFF ROLE (staff only) -->
    <section v-if="staffMode" class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Staff role
        <span v-if="active.staffRole" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <UiSelect v-model="filters.staffRole" :options="staffRoleOptions" class="filter-input w-full" aria-label="Staff role" @update:model-value="commitNow" />
      <label class="flex cursor-pointer items-center gap-2 text-slate-300">
        <UiCheckbox v-model="filters.recruitableOnly" aria-label="Hide non-recruitable" @change="commitNow()" />
        Hide non-recruitable
      </label>
    </section>
    <section v-if="!staffMode" class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Physical
        <span v-if="active.physical" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <div class="flex flex-col gap-1 text-[11px] text-slate-400">
        <span>Height (cm)</span>
        <div class="flex items-center gap-1">
          <UiInput v-model="filters.heightMin" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Min" @input="commit()" />
          <span class="text-slate-600">–</span>
          <UiInput v-model="filters.heightMax" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Max" @input="commit()" />
        </div>
      </div>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Foot
        <UiSelect v-model="filters.foot" :options="footSelectOptions" class="filter-input w-full" aria-label="Foot" @update:model-value="commitNow" />
      </label>
    </section>

    <!-- FINANCIAL -->
    <section v-if="!staffMode && historyReady" class="flex flex-col gap-1.5">
      <h3 class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Development</h3>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        History period
        <UiSelect
          :model-value="state.histPeriod"
          :options="historyOptions"
          class="filter-input w-full"
          aria-label="History period"
          @update:model-value="onHistoryPeriodChange"
        />
      </label>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Growth
        <span class="flex items-center gap-1">
          <UiInput v-model="filters.growthMin" class="filter-input min-w-0 flex-1" placeholder="Min" @input="commit()" />
          <UiInput v-model="filters.growthMax" class="filter-input min-w-0 flex-1" placeholder="Max" @input="commit()" />
        </span>
      </label>
      <label class="flex cursor-pointer items-center gap-2 text-slate-300">
        <UiCheckbox v-model="filters.newOnly" aria-label="Only new players" @change="commitNow()" />
        Only new players
      </label>
    </section>

    <!-- FINANCIAL -->
    <section class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Financial
        <span v-if="active.financial" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <label v-if="!staffMode" class="flex flex-col gap-1 text-[11px] text-slate-400">
        Max. value
        <UiInput v-model="filters.valueMax" class="filter-input w-full" placeholder="e.g. 10M" @input="commit()" />
      </label>
      <label v-if="!staffMode" class="flex flex-col gap-1 text-[11px] text-slate-400">
        Max. asking price
        <UiInput v-model="filters.feeMax" class="filter-input w-full" placeholder="e.g. 15M" @input="commit()" />
      </label>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Max. wage
        <UiInput v-model="filters.wageMax" class="filter-input w-full" placeholder="e.g. 500K" @input="commit()" />
      </label>
    </section>

    <!-- ORIGIN -->
    <section class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Origin
        <span v-if="active.origin" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Nationality
        <UiInput v-model="filters.nat" class="filter-input w-full" placeholder="Netherlands" @input="commit()" />
      </label>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Division / competition
        <div class="relative">
          <UiInput
            id="division-filter"
            v-model="filters.div"
            class="filter-input w-full"
            placeholder="Premier League"
            role="combobox"
            aria-autocomplete="list"
            aria-controls="division-filter-options"
            :aria-expanded="divisionSuggestionsOpen"
            :aria-activedescendant="highlightedDivision >= 0 ? `division-option-${highlightedDivision}` : undefined"
            @input="commit(); openDivisionSuggestions()"
            @focus="openDivisionSuggestions"
            @blur="closeDivisionSuggestions"
            @keydown="onDivisionKeydown"
          />
          <div
            v-if="divisionSuggestionsOpen && filteredDivisionOptions.length"
            id="division-filter-options"
            class="division-autocomplete"
            role="listbox"
          >
            <div v-if="!filters.div.trim()" class="division-autocomplete__heading">
              Active leagues
            </div>
            <UiButton
              v-for="(division, index) in filteredDivisionOptions"
              :id="`division-option-${index}`"
              :key="division.name"
              type="button"
              role="option"
              :aria-selected="highlightedDivision === index"
              :class="{ 'division-autocomplete__option--active': highlightedDivision === index }"
              class="division-autocomplete__option"
              @mousedown.prevent="selectDivision(division.name)"
              @mouseenter="highlightedDivision = index"
            >
              <span class="truncate">{{ division.name }}</span>
              <span class="division-autocomplete__count">{{ division.playerCount.toLocaleString() }}</span>
            </UiButton>
          </div>
        </div>
      </label>
      <label class="flex cursor-pointer items-center gap-2 text-slate-300">
        <UiCheckbox v-model="filters.euOnly" aria-label="EU/EEA only" @change="commitNow()" />
        EU/EEA only
      </label>
    </section>

    <!-- AVAILABILITY -->
    <section class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Availability
        <span v-if="active.availability" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Gender
        <UiSelect v-model="filters.gender" :options="genderOptions" class="filter-input w-full" aria-label="Gender" @update:model-value="commitNow" />
      </label>
      <label v-if="!staffMode" class="flex flex-col gap-1 text-[11px] text-slate-400">
        Transfer status
        <UiSelect v-model="filters.transferStatus" :options="transferOptions" class="filter-input w-full" aria-label="Transfer status" @update:model-value="commitNow" />
      </label>
      <label class="flex flex-col gap-1 text-[11px] text-slate-400">
        Contract
        <UiSelect v-model="filters.contract" :options="contractOptions" class="filter-input w-full" aria-label="Contract" @update:model-value="commitNow" />
      </label>
      <label v-if="!staffMode" class="flex flex-col gap-1 text-[11px] text-slate-400">
        Interest
        <UiSelect
          v-model="filters.gameInterest"
          :options="interestSelectOptions"
          :disabled="!interestOptions.length"
          class="filter-input w-full"
          aria-label="Interest"
          @update:model-value="commitNow"
        />
      </label>
       <label v-if="!staffMode && state.mode !== 'myplayer'" class="flex cursor-pointer items-center gap-2 text-slate-300">
          <UiCheckbox v-model="filters.myClubOnly" aria-label="My club" @change="commitNow()" />
         My club
       </label>
       <label v-if="!staffMode && state.mode !== 'shortlist'" class="flex cursor-pointer items-center gap-2 text-slate-300">
          <UiCheckbox v-model="filters.shortlistOnly" aria-label="Shortlist only" @change="commitNow()" />
         Shortlist only
       </label>
      <label v-if="!staffMode" class="flex cursor-pointer items-center gap-2 text-slate-300" title="Listed for transfer or loan">
        <UiCheckbox v-model="filters.listedOnly" aria-label="Listed only" @change="commitNow()" />
        Listed only
      </label>
      <label v-if="!staffMode" class="flex cursor-pointer items-center gap-2 text-slate-300">
        <UiCheckbox v-model="filters.freeOnly" aria-label="Free agents only" @change="commitNow()" />
        Free agents only
      </label>
    </section>

    <!-- ADVANCED ATTRIBUTES -->
    <section class="flex flex-col gap-1.5">
      <h3 class="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        Advanced attributes
        <span v-if="active.advanced" class="h-1.5 w-1.5 rounded-full bg-accent"></span>
      </h3>
      <div class="flex flex-col gap-1.5">
        <UiSelect v-model="draft.k" :options="attrSelectOptions" class="filter-input w-full" aria-label="Attribute" />
        <div class="flex items-center gap-1">
          <UiInput v-model="draft.min" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Min" />
          <span class="text-slate-600">–</span>
          <UiInput v-model="draft.max" class="filter-input min-w-0 flex-1" inputmode="numeric" placeholder="Max" />
          <UiButton
            type="button"
            class="rounded border border-line px-2 py-1 text-[11px] text-slate-300 hover:bg-white/5"
            @click="addRule"
          >
            Add rule
          </UiButton>
        </div>
        <ul v-if="rules.length" class="flex flex-col gap-1">
          <li
            v-for="(r, i) in rules"
            :key="i"
            class="flex items-center justify-between gap-2 rounded border border-line bg-white/5 px-2 py-1 text-[11px] text-slate-300"
          >
            <span class="truncate">
              {{ attrLabel(r.k) }}
              <span class="text-slate-500">
                {{ r.min != null ? '≥ ' + r.min : '' }}{{ r.min != null && r.max != null ? ' · ' : '' }}{{ r.max != null ? '≤ ' + r.max : '' }}
              </span>
            </span>
            <UiButton
              type="button"
              class="shrink-0 rounded px-1 text-slate-500 hover:text-red-400"
              title="Remove rule"
              @click="removeRule(i)"
            >
              <UiIcon name="x" />
            </UiButton>
          </li>
        </ul>
      </div>
    </section>

    <UiButton
      class="mt-1 rounded border border-line px-2 py-1.5 text-[11px] text-slate-300 hover:bg-white/5"
      @click="reset"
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
.filter-group-collapsed > :not(h3) {
  display: none;
}
.filter-sidebar > section > h3 {
  cursor: pointer;
  user-select: none;
}
.filter-sidebar > section > h3::after {
  content: '';
  margin-left: auto;
  width: 0.45rem;
  height: 0.45rem;
  border-right: 1px solid #64748b;
  border-bottom: 1px solid #64748b;
  transform: rotate(225deg);
}
.filter-sidebar > section.filter-group-collapsed > h3::after {
  transform: rotate(45deg);
}
.division-autocomplete {
  position: absolute;
  z-index: 20;
  top: calc(100% + 3px);
  right: 0;
  left: 0;
  max-height: 220px;
  overflow-y: auto;
  padding: 3px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 4px;
  box-shadow: 0 8px 18px rgb(0 0 0 / 35%);
}
.division-autocomplete__option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 5px 7px;
  color: var(--text);
  font: inherit;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: 3px;
  cursor: pointer;
}
.division-autocomplete__option:hover,
.division-autocomplete__option--active {
  color: var(--text);
  background: rgb(130 188 141 / 16%);
}
.division-autocomplete__heading {
  padding: 4px 7px 3px;
  color: #64748b;
  font-size: 10px;
  font-weight: 600;
}
.division-autocomplete__count {
  flex: 0 0 auto;
  color: #64748b;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
</style>
