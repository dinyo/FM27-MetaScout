// Single reactive store. Views read from it and dispatch actions; the parsed
// dump is assigned here once, after the worker has finished and the adapter has
// normalized the reader's schema.
import { markRaw, reactive, toRaw, watch } from 'vue';
import { api, onDumpChunk, onDumpEnd } from '../lib/bridge';
import { adaptFmfDump, normalizeShortlistIds } from '../lib/parse-core.js';
import {
  POS_RANK,
  caGrowth,
  clubLabel,
  isEu,
  isFree,
  isRecruitableStaff,
  metaPaScore,
  metaScore,
  monthsUntil,
  normalizeMetaPosition,
  natsLabel,
  roleScore,
  staffRoleKeys,
  statusFlags,
  teamGroup,
  valueBefore,
} from '../lib/models';

function sread(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function jread<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage may be unavailable */
    }
    return fallback;
  }
}

function jarr<T>(key: string, fallback: T[]): T[] {
  const value = jread<unknown>(key, fallback);
  return Array.isArray(value) ? (value as T[]) : fallback;
}

function ids(key: string): Set<number> {
  return new Set<number>(
    jarr<number>(key, [])
      .map(Number)
      .filter(Number.isSafeInteger)
      .filter((n) => n > 0),
  );
}

function jobj<T extends object>(key: string, fallback: T): T {
  const value = jread<unknown>(key, fallback);
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : fallback;
}

function intInRange(key: string, fallback: number, min: number, max: number): number {
  const n = parseInt(sread(key, String(fallback)), 10);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function swrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage may be unavailable */
  }
}

function swriteRaw(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage may be unavailable */
  }
}

const FILTER_TAB_MODES = new Set(['players', 'staff', 'shortlist', 'myplayer']);
const FILTER_TAB_STORAGE_KEY = 'fm27ms_filter_tabs_v1';

type FilterState = {
  [key: string]: any;
  search: string;
  nat: string;
  div: string;
  pos: string[];
  posMinProf: number;
  ageMin: number;
  ageMax: number;
  caMin: number;
  caMax: number;
  paMin: number;
  paMax: number;
  heightMin: number;
  heightMax: number;
  foot: string;
  metaMin: number;
  metaMax: number;
  metaPaMin: number;
  metaPaMax: number;
  feeMax: number | null;
  euOnly: boolean;
  gender: string;
  wonderkidOnly: boolean;
  transferStatus: string;
  contract: string;
  role: string;
  staffRole: string;
  recruitableOnly: boolean;
  wageMax: number | null;
  valueMax: number | null;
  shortlistOnly: boolean;
  myClubOnly: boolean;
  freeOnly: boolean;
  listedOnly: boolean;
  gameInterest: string;
  growthMin: number | null;
  growthMax: number | null;
  newOnly: boolean;
  advF: any[];
  advStaffF: any[];
};

function createFilterDefaults(mode = 'players'): FilterState {
  return {
    search: '',
    nat: '',
    div: '',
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
    feeMax: null,
    euOnly: false,
    gender: '',
    wonderkidOnly: false,
    transferStatus: '',
    contract: '',
    role: '',
    staffRole: '',
    recruitableOnly: true,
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
    advF: mode === 'staff' ? [] : jarr<any>('fm27ms_adv', []),
    advStaffF: jarr<any>('fm27ms_adv_staff', []),
  };
}

const filterTabSnapshots = jobj<Record<string, unknown>>(FILTER_TAB_STORAGE_KEY, {});

function normalizeFilters(value: unknown, mode: string): FilterState {
  const defaults = createFilterDefaults(mode);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults;
  const source = value as Record<string, unknown>;
  const next = { ...defaults, ...source } as FilterState;
  next.pos = Array.isArray(source.pos) ? source.pos.map(String) : defaults.pos;
  next.advF = Array.isArray(source.advF) ? source.advF : defaults.advF;
  next.advStaffF = Array.isArray(source.advStaffF) ? source.advStaffF : defaults.advStaffF;
  return next;
}

let filterPersistTimer: ReturnType<typeof setTimeout> | null = null;
function persistFilterTab(mode = state.mode): void {
  if (!FILTER_TAB_MODES.has(mode)) return;
  filterTabSnapshots[mode] = {
    filters: JSON.parse(JSON.stringify(toRaw(state.filters))),
    metaViewPos: state.metaViewPos,
    histPeriod: state.histPeriod,
  };
  if (filterPersistTimer != null) clearTimeout(filterPersistTimer);
  filterPersistTimer = setTimeout(() => {
    filterPersistTimer = null;
    swrite(FILTER_TAB_STORAGE_KEY, filterTabSnapshots);
  }, 150);
}

function restoreFilterTab(mode: string): void {
  if (!FILTER_TAB_MODES.has(mode)) return;
  const stored = filterTabSnapshots[mode];
  const snapshot = stored && typeof stored === 'object' && !Array.isArray(stored)
    ? stored as Record<string, unknown>
    : {};
  Object.assign(state.filters, normalizeFilters(snapshot.filters ?? stored, mode));
  state.metaViewPos = normalizeMetaPosition(snapshot.metaViewPos);
  if (typeof snapshot.histPeriod === 'string') state.histPeriod = snapshot.histPeriod;
}

const initialSnapshot = filterTabSnapshots.players;
const initialSnapshotObject = initialSnapshot && typeof initialSnapshot === 'object' && !Array.isArray(initialSnapshot)
  ? initialSnapshot as Record<string, unknown>
  : {};
const initialFilters = normalizeFilters(initialSnapshotObject.filters ?? initialSnapshot, 'players');

export const state = reactive({
  mode: 'players',
  players: [] as any[],
  allPlayers: [] as any[],
  staff: [] as any[],
  clubs: [] as any[],
  meta: {} as Record<string, any>,
  filtered: [] as any[],

  // Development history baseline for the Growth / Value-before columns.
  hist: null as null | {
    map: Map<number, [number | null, number | null, number | null, number | null, number | null]>;
    dates: string[];
    refIdx: number;
  },
  histPeriod: typeof initialSnapshotObject.histPeriod === 'string'
    ? initialSnapshotObject.histPeriod
    : sread('fm27ms_histperiod', 'last'),

  sortKey: 'ca',
  sortDir: -1,
  selected: null as any,
  shortlist: ids('fm27ms_shortlist'),
  bulkSelected: new Set<number>(),

  loading: false,
  dataReady: false,
  loadError: null as string | null,
  status: 'idle',
  dumpStamp: null as string | null,

  myTeam: 'all',
  myPlayerTeamFilter: jarr<string>('fm27ms_myplayer_team_filter', ['first']),
  hideCapa: sread('fm27ms_hidecapa', '0') === '1',
  hideMeta: sread('fm27ms_hidemeta', '0') === '1',
  role: sread('fm27ms_role', ''),
  compare: [] as number[],
  refYear: new Date().getFullYear(),
  refDoy: 183,
  wagePer: sread('fm27ms_wageper', 'w'),
  cur: sread('fm27ms_cur', '£'),
  metaViewPos: normalizeMetaPosition(
    typeof initialSnapshotObject.metaViewPos === 'string'
      ? initialSnapshotObject.metaViewPos
      : sread('fm27ms_metaviewpos', ''),
  ),

  xiTeamFilter: jarr<string>('fm27ms_xi_team_filter', ['first']),
  xiProfThreshold: intInRange('fm27ms_xi_prof_threshold', 15, 1, 20),
  xiIgnored: ids('fm27ms_xi_ignored'),
  anTeamFilter: jarr<string>('fm27ms_an_team_filter', ['first']),
  anProfThreshold: intInRange('fm27ms_an_prof_threshold', 15, 1, 20),
  anCardSort: jobj('fm27ms_an_card_sort', { key: 'ca', dir: -1 }),
  vsTeamFilter: jarr<string>('fm27ms_vs_team_filter', ['first']),
  vsSorts: jobj<Record<string, unknown>>('fm27ms_vs_sorts', {}),
  vsColCfg: jread<unknown>('fm27ms_vs_cols', null),
  vsColW: jobj<Record<string, number>>('fm27ms_vs_colw', {}),
  vsLayout: sread('fm27ms_vs_layout', 'stack') === 'side' ? 'side' : 'stack',
  bestXiFormation: sread('fm27ms_xi_formation', '4-3-3'),
  xiCustomFormations: jobj<Record<string, any[]>>('fm27ms_xi_custom_formations', {}),

  profThreshold: intInRange('fm27ms_profthreshold', 15, 1, 20),
  vsProfThreshold: intInRange('fm27ms_vs_prof_threshold', 15, 1, 20),
  vsClubCounts: jobj<Record<string, number>>('fm27ms_vs_club_counts', {}),
  vsShortlistCounts: jobj<Record<string, number>>('fm27ms_vs_shortlist_counts', {}),

  // The active tab owns this object. It is snapshotted whenever a filter is
  // applied and restored when the user returns to the tab.
  filters: initialFilters,
});

function fold(s: string): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

// Folded player text is immutable for the life of a dump. Caching it turns a
// per-keystroke normalize+regex+lowercase on every row into a cached includes().
function foldedSearch(p: any): string {
  return p._q ?? (p._q = fold((p.name || '') + '\u0000' + (p.club || '')));
}
function foldedNat(p: any): string {
  return p._natQ ?? (p._natQ = fold(`${(p.nat || []).join(' ')} ${natsLabel(p)}`));
}
function foldedDiv(p: any): string {
  return p._divQ ?? (p._divQ = fold(p.div || ''));
}
function foldedClub(p: any): string {
  return p._clubQ ?? (p._clubQ = fold(p.club || ''));
}
function foldedOwner(p: any): string {
  return p._ownerQ ?? (p._ownerQ = fold(p.ownerClub || ''));
}

const SORT_COLLATOR = new Intl.Collator('en');

function proficiencyThreshold(value: unknown): number {
  const text = String(value ?? '').trim();
  if (!text) return 15;
  // superscout24 uses parseInt for this field: 15.9 means 15, not 16.
  const parsed = Number.parseInt(text, 10);
  return Number.isFinite(parsed) ? Math.max(1, Math.min(20, parsed)) : 15;
}

/** Rank of a player's most defensive trained position (POS_RANK order). */
function bestPosRank(p: any): number {
  const prof = p.posProficiency;
  let list: string[];
  if (prof && Object.keys(prof).length) {
    const threshold = proficiencyThreshold(state.filters.posMinProf);
    list = Object.entries(prof)
      .filter(([, v]) => Number(v) >= threshold)
      .map(([pos]) => pos);
    if (!list.length) {
      const best = Object.entries(prof).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
      list = best ? [best[0]] : [];
    }
  } else {
    list = p.posArr || [];
  }
  return list.length ? Math.min(...list.map((x) => POS_RANK[x] ?? 98)) : 99;
}

function sortValue(p: any, key: string): number | string | null {
  switch (key) {
    case 'name':
      return p.name || '';
    case 'age':
      return p.birthYear ? state.refYear - p.birthYear - ((p.birthDoy || 0) > state.refDoy ? 1 : 0) : p.age ?? null;
    case 'ca':
    case 'pa':
    case 'value':
    case 'wage':
      return p[key] ?? null;
    case 'pos':
      return bestPosRank(p);
    case 'club':
      return clubLabel(p);
    case 'nat':
      return natsLabel(p);
    case 'eu':
      return isEu(p) ? 1 : 0;
    case 'meta':
      return metaScore(p);
    case 'metapa':
      return metaPaScore(p);
    case 'height':
      return p.height ?? null;
    case 'foot':
      return p.foot || null;
    case 'expires':
      return p.expires || null;
    case 'status':
      return statusFlags(p).join(', ');
    case 'growth':
      return caGrowth(p);
    case 'valueBefore':
      return valueBefore(p);
    case 'fee':
      return p.fee ?? null;
    default:
      return null;
  }
}

/** Write the shortlist set to localStorage. */
export function saveShortlist(): void {
  swrite('fm27ms_shortlist', [...state.shortlist]);
}

/** Persist the view settings the store reads at boot. */
export function persist(): void {
  swrite('fm27ms_myplayer_team_filter', [...state.myPlayerTeamFilter]);
  swrite('fm27ms_xi_team_filter', [...state.xiTeamFilter]);
  swrite('fm27ms_xi_prof_threshold', state.xiProfThreshold);
  swrite('fm27ms_xi_ignored', [...state.xiIgnored]);
  swriteRaw('fm27ms_xi_formation', state.bestXiFormation);
  swrite('fm27ms_xi_custom_formations', state.xiCustomFormations);
  swrite('fm27ms_an_team_filter', [...state.anTeamFilter]);
  swrite('fm27ms_an_prof_threshold', state.anProfThreshold);
  swrite('fm27ms_an_card_sort', state.anCardSort);
  swrite('fm27ms_vs_team_filter', [...state.vsTeamFilter]);
  swrite('fm27ms_vs_prof_threshold', state.vsProfThreshold);
  swrite('fm27ms_vs_sorts', state.vsSorts);
  swrite('fm27ms_vs_cols', state.vsColCfg);
  swrite('fm27ms_vs_colw', state.vsColW);
  swriteRaw('fm27ms_vs_layout', state.vsLayout);
  swriteRaw('fm27ms_histperiod', state.histPeriod);
}

watch(
  () => [
    [...state.myPlayerTeamFilter].join(','),
    [...state.xiTeamFilter].join(','),
    state.xiProfThreshold,
    [...state.xiIgnored].join(','),
    state.bestXiFormation,
    JSON.stringify(state.xiCustomFormations),
    [...state.anTeamFilter].join(','),
    state.anProfThreshold,
    JSON.stringify(state.anCardSort),
    [...state.vsTeamFilter].join(','),
    state.vsProfThreshold,
    JSON.stringify(state.vsSorts),
    JSON.stringify(state.vsColCfg),
    JSON.stringify(state.vsColW),
    state.vsLayout,
    state.histPeriod,
  ],
  persist,
);

/** Filter and sort the active row set. No DOM access: views render `state.filtered`. */
export function applyFilters(): void {
  const isStaff = state.mode === 'staff';
  const isShortlist = state.mode === 'shortlist';
  const isMyPlayer = state.mode === 'myplayer';
  // Read the array and the filter fields once, off the reactive proxies: each
  // proxied read inside a 20k-row loop costs far more than the comparison itself.
  const rows = toRaw(isStaff ? state.staff : state.players) as any[];
  const f = toRaw(state.filters);
  const rules = toRaw(isStaff ? f.advStaffF : f.advF);
  const q = fold(f.search.trim());
  const nat = fold(f.nat.trim());
  const div = fold(f.div.trim());
  const wantMeta = !isStaff && (f.metaMin > 0 || f.metaMax < 99);
  const wantMetaPa = !isStaff && !state.hideCapa && (f.metaPaMin > 0 || f.metaPaMax < 99);
  const developmentEnabled =
    !isStaff &&
    !state.hideCapa &&
    !!state.hist &&
    state.hist.dates.length >= 2 &&
    state.hist.map.size > 0;
  const threshold = proficiencyThreshold(f.posMinProf);
  const myClubOnly = !isStaff && (f.myClubOnly || isMyPlayer);
  const myClub = myClubOnly ? fold(state.meta.myClub || '') : '';
  const myClubId = Number(state.meta.myClubId);
  const myPlayerTeams = new Set<string>(
    (Array.isArray(state.myPlayerTeamFilter) ? state.myPlayerTeamFilter : ['first'])
      .filter((group) => group === 'first' || group === 'res' || group === 'youth'),
  );
  const ownRows = isMyPlayer
    ? rows.filter((p) => {
        const ids = [p.clubId, p.ownerClubId]
          .map(Number)
          .filter((id) => Number.isSafeInteger(id) && id > 0);
        if (myClubId > 0 && ids.length) return ids.includes(myClubId);
        const wanted = fold(state.meta.myClub || '');
        return !!wanted && (foldedClub(p) === wanted || foldedOwner(p) === wanted);
      })
    : [];
  const hasKnownMyPlayerTeam = ownRows.some((p) => teamGroup(p) !== null);
  const contractMax = f.contract === 'exp6' ? 6 : f.contract === 'exp12' ? 12 : 0;
  const wageFactor = state.wagePer === 'm' ? 52 / 12 : state.wagePer === 'y' ? 52 : 1;
  const wageMax = f.wageMax == null ? null : f.wageMax / wageFactor;
  const interestLevels = ['doubtful', 'unsure', 'slightly interested', 'interested', 'very interested', 'extremely interested'];
  const interestOrder = (value: unknown): number => {
    const raw = String(value ?? '').trim();
    const numeric = Number(raw);
    if (raw && Number.isInteger(numeric) && numeric >= 0 && numeric < interestLevels.length) return numeric;
    const normalized = fold(raw);
    return interestLevels.indexOf(normalized);
  };
  const selectedInterest = f.gameInterest ? interestOrder(f.gameInterest) : -1;
  // Do not scan every row for an optional filter that is not active. This is
  // significant on a full dump because applyFilters also runs on tab changes.
  const interestAvailable = !isStaff && !!f.gameInterest
    ? rows.some((p) => interestOrder(p.gameInterest) >= 0)
    : false;

  let out = rows.filter((p: any) => {
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    if (!name || name === '?') return false;
    if (!isStaff && (f.shortlistOnly || isShortlist) && !state.shortlist.has(p.id)) return false;
    if (developmentEnabled && f.newOnly) {
      const historyPoint = state.hist?.map?.get(Number(p.id));
      if (!(historyPoint?.[4] != null && historyPoint[4] > (state.hist?.refIdx ?? -1))) return false;
    }
    if (q && !foldedSearch(p).includes(q)) return false;
    const age = p.birthYear
      ? state.refYear - p.birthYear - ((p.birthDoy || 0) > state.refDoy ? 1 : 0)
      : p.age;
    if (age != null && (age < f.ageMin || age > f.ageMax)) return false;
    if ((p.ca ?? 0) < f.caMin || (p.ca ?? 0) > f.caMax) return false;
    if ((p.pa ?? 0) < f.paMin || (p.pa ?? 0) > f.paMax) return false;
    if (wantMeta) {
      const s = metaScore(p);
      if (s == null || s < f.metaMin || s > f.metaMax) return false;
    }
    if (wantMetaPa) {
      const s = metaPaScore(p);
      if (s == null || s < f.metaPaMin || s > f.metaPaMax) return false;
    }
    if (developmentEnabled && (f.growthMin != null || f.growthMax != null)) {
      const growth = caGrowth(p);
      if (growth == null || (f.growthMin != null && growth < f.growthMin) || (f.growthMax != null && growth > f.growthMax)) return false;
    }
    if (f.feeMax != null && (p.fee ?? Infinity) > f.feeMax) return false;
    if (wageMax != null && (p.wage ?? Infinity) > wageMax) return false;
    if (f.valueMax != null && (p.value ?? Infinity) > f.valueMax) return false;
    if (nat && !foldedNat(p).includes(nat)) return false;
    if (div && !foldedDiv(p).includes(div)) return false;
    if (f.freeOnly && !isFree(p)) return false;
    if (f.listedOnly && !p.listed && !p.loanListed) return false;
    if (!isStaff && f.gameInterest && interestAvailable) {
      const playerInterest = interestOrder(p.gameInterest);
      if (selectedInterest >= 0) {
        if (playerInterest < selectedInterest) return false;
      } else if (String(p.gameInterest || '') !== f.gameInterest) {
        return false;
      }
    }
    if (f.euOnly && !isEu(p)) return false;
    if (f.gender === 'm' && p.gender === 1) return false;
    if (f.gender === 'v' && p.gender !== 1) return false;
    if (!isStaff && !state.hideCapa && f.wonderkidOnly) {
      if (age == null || age <= 0 || age > 21 || (p.pa || 0) < 150 || (p.pa || 0) - (p.ca || 0) < 25)
        return false;
    }
    if (f.transferStatus === 'sale' && !p.listed) return false;
    if (f.transferStatus === 'loan' && !p.loanListed) return false;
    if (f.transferStatus === 'any' && !p.listed && !p.loanListed) return false;
    if (f.contract === 'free' && !isFree(p)) return false;
    if (contractMax) {
      const m = monthsUntil(p.expires);
      if (m == null || m > contractMax) return false;
    }
    if (!isStaff && f.role && roleScore(p, f.role) == null) return false;
    if (isStaff && f.staffRole && !staffRoleKeys(p).includes(f.staffRole)) return false;
    if (isStaff && f.recruitableOnly && !isRecruitableStaff(p)) return false;
    if (myClubOnly) {
      const ids = [p.clubId, p.ownerClubId]
        .map(Number)
        .filter((id) => Number.isSafeInteger(id) && id > 0);
      if (myClubId > 0 && ids.length) {
        if (!ids.includes(myClubId)) return false;
      } else if (!myClub || (foldedClub(p) !== myClub && foldedOwner(p) !== myClub)) {
        return false;
      }
    }
    if (isMyPlayer) {
      const group = teamGroup(p);
      // Some older FM27 dumps do not expose teamType at all. If no own-club
      // row has usable team data, keep those rows in the default First team
      // view instead of rendering an empty tab.
      if (group === null && (hasKnownMyPlayerTeam || !myPlayerTeams.has('first'))) return false;
      if (group !== null && !myPlayerTeams.has(group)) return false;
    }
    if (f.pos.length) {
      const prof = p.posProficiency;
      const hasProf = !!(prof && Object.keys(prof).length);
      const pass = hasProf
        ? f.pos.some((pos: string) => (prof[pos] ?? 0) >= threshold)
        : (p.posArr || []).some((pos: string) => f.pos.includes(pos));
      if (!pass) return false;
    }
    if (f.heightMin > 0 || f.heightMax < 999) {
      const h = p.height || 0;
      if (h < f.heightMin || h > f.heightMax) return false;
    }
    if (f.foot && p.foot !== f.foot) return false;
    for (const r of rules) {
      if (!r.k || (!r.min && !r.max)) continue;
      const v = p.staffAttrs ? (p.staffAttrs[r.k] ?? null) : p.attrs ? (p.attrs[r.k] ?? null) : null;
      if (v == null || v <= 0) return false;
      if (r.min && v < r.min) return false;
      if (r.max && v > r.max) return false;
    }
    return true;
  });

  if (state.sortKey !== 'sl') {
    const key = state.sortKey;
    const dir = state.sortDir;
    const keys = out.map((p) => sortValue(p, key));
    const idx = out.map((_: any, i: number) => i);
    idx.sort((a, b) => {
      const va = keys[a];
      const vb = keys[b];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return SORT_COLLATOR.compare(String(va), String(vb)) * dir;
    });
    out = idx.map((i) => out[i]);
  }
  // The records are immutable from Vue's point of view. Keeping the result
  // array raw avoids recursively proxying every player each time filters run.
  state.filtered = markRaw(out);
  persistFilterTab();
}

watch(
  () => state.mode,
  (mode, previousMode) => {
    if (FILTER_TAB_MODES.has(previousMode)) persistFilterTab(previousMode);
    // Club, analysis, Best XI, profile and settings do not use the player
    // result set. Avoid scanning/sorting every player just because the user
    // changed to one of those tabs.
    if (!FILTER_TAB_MODES.has(mode)) return;

    restoreFilterTab(mode);
    if (mode !== 'staff') {
      void loadHistory().then(() => {
        if (state.mode === mode) applyFilters();
      });
    }
    applyFilters();
  },
);

/** Clear loaded data and errors. Saved view preferences are left alone. */
export function resetData(): void {
  state.players = [];
  state.allPlayers = [];
  state.staff = [];
  state.clubs = [];
  state.meta = {};
  state.filtered = [];
  state.hist = null;
  state.selected = null;
  state.shortlist = new Set<number>();
  saveShortlist();
  state.bulkSelected = new Set<number>();
  state.compare = [];
  state.loading = false;
  state.loadError = null;
  state.status = 'idle';
  state.dumpStamp = null;
}

/** Load the history baseline used by the Growth / Value-before columns. Never throws. */
export async function loadHistory(): Promise<void> {
  if (!window.api?.historyDeltas || !state.meta.manager) return;
  try {
    const manager = state.meta.manager || 'default';
    const { dates } = await window.api.historyDeltas(manager);
    if (!Array.isArray(dates) || dates.length < 2) {
      state.hist = { map: new Map(), dates: dates || [], refIdx: 0 };
      return;
    }
    let ref = dates[0];
    if (state.histPeriod === 'last') ref = dates[dates.length - 2];
    else if (state.histPeriod !== 'all') {
      const now = new Date(state.meta.gameDate || Date.now());
      const target = new Date(now);
      if (state.histPeriod === 'm6') target.setMonth(target.getMonth() - 6);
      else if (state.histPeriod === 'y1') target.setFullYear(target.getFullYear() - 1);
      else if (state.histPeriod === 'season') target.setMonth(target.getMonth() < 6 ? 6 : 0, 1);
      const targetText = target.toISOString().slice(0, 10);
      ref = dates.find((date) => date >= targetText) || dates[0];
    }
    const { p } = await window.api.historyDeltas(manager, ref);
    const map = new Map<number, [number | null, number | null, number | null, number | null, number | null]>(
      Object.entries(p || {}).map(([uid, v]) => [Number(uid), v as any]),
    );
    state.hist = { map, dates, refIdx: Math.max(0, dates.indexOf(ref)) };
  } catch {
    state.hist = null;
  }
}

let activeLoad: Promise<boolean> | null = null;

/** Request a dump, parse it in the worker, adapt it, then publish it to the store. */
export function loadDump(force = false, recordHistory = true): Promise<boolean> {
  if (!force && state.dataReady) return Promise.resolve(true);
  if (activeLoad) return activeLoad;
  activeLoad = loadDumpInternal(recordHistory);
  void activeLoad.finally(() => {
    activeLoad = null;
  });
  return activeLoad;
}

function loadDumpInternal(recordHistory: boolean): Promise<boolean> {
  state.loading = true;
  state.loadError = null;
  state.status = 'reading';

  const worker = new Worker(new URL('../workers/dump.worker.ts', import.meta.url), { type: 'module' });
  let offChunk: (() => void) | null = null;
  let offEnd: (() => void) | null = null;
  let settled = false;
  let ended = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let settle: (ok: boolean) => void = () => {};

  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fail('The dump transfer did not finish.'), 10000);
  };
  const cleanup = () => {
    if (timer) clearTimeout(timer);
    offChunk?.();
    offEnd?.();
    worker.terminate();
    state.loading = false;
  };
  const fail = (message: string) => {
    if (settled) return;
    settled = true;
    state.loadError = message;
    state.status = 'error';
    cleanup();
    settle(false);
  };
  const commit = (data: any) => {
    if (settled) return;
    try {
      if (!data || !data.complete || !data.meta || !data.meta.generated)
        throw new Error('The dump is incomplete. Try again in a moment.');
      const adapted = adaptFmfDump(data);
      const all: any[] = Array.isArray(adapted.players) ? adapted.players : [];
      const saved = normalizeShortlistIds([
        ...state.shortlist,
        ...(Array.isArray(adapted.meta?.gameShortlist) ? adapted.meta.gameShortlist : []),
      ]);
      state.allPlayers = markRaw(all);
      state.players = markRaw(all.filter(
        (p) => p.club || p.worldRep !== 0xffff || saved.has(Number(p.id)),
      ));
      state.staff = markRaw(Array.isArray(adapted.staff) ? adapted.staff : []);
      state.clubs = markRaw(Array.isArray(adapted.clubs) ? adapted.clubs : []);
      state.meta = markRaw(adapted.meta || {});
      const known = new Set(state.players.map((p) => Number(p.id)));
      state.shortlist = new Set([...saved].filter((id) => known.has(id)));
      saveShortlist();
      state.bulkSelected = new Set<number>();
      state.selected = null;

      if (recordHistory) {
        try {
          window.api.historyAdd(state.meta.manager, state.meta.gameDate, state.players);
        } catch {
          // History capture is optional; never block a loaded dump.
        }
      }

      if (state.meta.gameDate) {
        const d = new Date(String(state.meta.gameDate) + 'T00:00:00');
        state.refYear = state.meta.gameYear || d.getFullYear();
        state.refDoy = Math.floor((d.getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 864e5);
      } else if (state.meta.gameYear) {
        state.refYear = state.meta.gameYear;
      }
      state.dumpStamp = state.meta.dumpTime ?? null;
      state.status = 'ready';
      state.dataReady = true;
      state.loadError = null;
      settled = true;
      const mgr = state.meta.manager;
      applyFilters();
      void loadHistory().then(() => {
        if (state.meta.manager === mgr) applyFilters();
      });
      cleanup();
      settle(true);
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    }
  };

  return new Promise<boolean>((resolveFn) => {
    settle = resolveFn;
    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (msg?.type === 'done') commit(msg.data);
      else if (msg?.type === 'error') fail(String(msg.message || 'Dump parsing failed.'));
    };
    worker.onerror = (event: ErrorEvent) => fail(event.message || 'Dump parsing failed.');

    offChunk = onDumpChunk((chunk: ArrayBuffer) => {
      arm();
      worker.postMessage({ type: 'chunk', chunk }, [chunk]);
    });
    offEnd = onDumpEnd((ok: boolean) => {
      if (ended) return;
      ended = true;
      if (!ok) {
        fail('The dump transfer ended early.');
        return;
      }
      if (timer) clearTimeout(timer);
      worker.postMessage({ type: 'end' });
    });

    arm();
    void api
      .loadDump()
      .then((ok) => {
        if (!ok) fail('No dump is available.');
      })
      .catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
  });
}

/** Read the active FM27 Scouting > Shortlist session and merge its UIDs. */
export async function loadGameShortlist(): Promise<number> {
  const result = await window.api.loadGameShortlist();
  if (!result?.ok) throw new Error(result?.error || 'Could not read the game shortlist.');

  const idsFromGame = normalizeShortlistIds(result.ids || []);
  if (!idsFromGame.size) throw new Error('The game shortlist was empty or could not be validated.');

  const merged = normalizeShortlistIds([...state.shortlist, ...idsFromGame]);
  state.shortlist = merged;
  state.meta = {
    ...state.meta,
    gameShortlist: [...idsFromGame],
    gameShortlistFound: true,
    gameShortlistLoadedAt: new Date().toISOString(),
    gameShortlistGameVersion: result.gameVersion || null,
  };

  // A saved dump intentionally omits some unlinked players until they are
  // shortlisted. Rebuild the visible player array so imported game IDs appear
  // immediately, without requiring another full memory scan.
  if (state.allPlayers.length) {
    state.players = state.allPlayers.filter(
      (p) => p.club || p.worldRep !== 0xffff || merged.has(Number(p.id)),
    );
  }
  saveShortlist();
  applyFilters();
  return idsFromGame.size;
}
