<script setup lang="ts">
import UiButton from './ui/UiButton.vue';
import UiIcon from './ui/UiIcon.vue';
// Compact right-hand preview panel for a selected player or staff member.
// Heavy rendering is delegated to the existing card components.
import { computed } from 'vue';
import { state, saveShortlist } from '../stores/state';
import {
  clubLabel,
  currentJobLabel,
  divisionLabel,
  footLabel,
  getAge,
  isEu,
  isFree,
  natsLabel,
  positionLabel,
  preferredJobLabel,
  statusFlags,
  metaPaScore,
} from '../lib/models';
import { metricValueColorClass } from '../lib/rankings';
import { fmtDate, fmtMoney, fmtWage, wageSuffix } from '../lib/format';
import CapaGauge from './card/CapaGauge.vue';
import MetaPanel from './card/MetaPanel.vue';
import AttrGrid from './card/AttrGrid.vue';
import StaffPanel from './card/StaffPanel.vue';
import DevHistory from './card/DevHistory.vue';
import PlayerCardButton from './card/PlayerCardButton.vue';

const props = defineProps<{ player: any }>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const isPlayer = computed(() => !!props.player?.attrs);
const shortlisted = computed(() => state.shortlist.has(Number(props.player?.id)));
const inCompare = computed(() => state.compare.includes(Number(props.player?.id)));
const flags = computed(() => statusFlags(props.player));
const paMeta = computed(() => (isPlayer.value && !state.hideCapa ? metaPaScore(props.player) : null));

function toggleShortlist(): void {
  const id = Number(props.player?.id);
  if (!Number.isSafeInteger(id)) return;
  if (state.shortlist.has(id)) state.shortlist.delete(id);
  else state.shortlist.add(id);
  try {
    saveShortlist();
  } catch {
    /* storage unavailable */
  }
}

async function copyName(): Promise<void> {
  try {
    await navigator.clipboard.writeText(String(props.player?.name ?? ''));
  } catch {
    /* clipboard unavailable */
  }
}

function toggleCompare(): void {
  if (!isPlayer.value) return;
  const id = Number(props.player?.id);
  if (!Number.isSafeInteger(id)) return;
  const index = state.compare.indexOf(id);
  if (index >= 0) state.compare.splice(index, 1);
  else state.compare.push(id);
}
</script>

<template>
  <aside class="player-sidepanel">
    <div class="player-sidepanel__scroll">
      <header class="player-header">
        <div class="player-header__top">
          <h2 class="player-name">{{ player?.name }}</h2>
          <div class="player-actions">
          <UiButton
            v-if="isPlayer"
            type="button"
            class="profile-icon profile-icon--star"
            :class="shortlisted ? 'profile-icon--active' : ''"
            :title="shortlisted ? 'Remove from shortlist' : 'Add to shortlist'"
            :aria-pressed="shortlisted"
            @click="toggleShortlist"
          >
             <UiIcon :name="shortlisted ? 'star-filled' : 'star'" />
          </UiButton>
          <UiButton
            type="button"
            class="profile-icon"
            title="Copy name"
            @click="copyName"
          >
             <UiIcon name="copy" />
          </UiButton>
          <UiButton
            v-if="isPlayer"
            type="button"
            class="profile-icon"
            :class="inCompare ? 'profile-icon--compare' : ''"
            :title="inCompare ? 'Remove from comparison' : 'Add to comparison'"
            :aria-pressed="inCompare"
            @click="toggleCompare"
          >
             <UiIcon name="arrows-exchange" />
          </UiButton>
          <PlayerCardButton v-if="isPlayer && player?.attrs" :player="player" compact />
          <UiButton
            type="button"
            class="profile-close"
            title="Close"
            @click="emit('close')"
          >
             <UiIcon name="x" />
          </UiButton>
          </div>
        </div>

        <div class="player-subtitle">
          {{ getAge(player) ?? '–' }} · {{ natsLabel(player) }}
          <span v-if="isEu(player)" class="text-emerald-400"> · EU</span>
          · {{ clubLabel(player) }}
          <span v-if="divisionLabel(player)" class="text-slate-500"> · {{ divisionLabel(player) }}</span>
        </div>
      </header>

       <CapaGauge
         v-if="isPlayer || player?.ca != null || player?.pa != null"
         :ca="player?.ca"
         :pa="player?.pa"
         :hidden="state.hideCapa"
         :population="isPlayer ? 'players' : 'staff'"
       />

      <section v-if="isPlayer" class="player-summary">
        <div class="player-summary__column">
          <div class="summary-row"><span>Position</span><strong>{{ positionLabel(player) }}</strong></div>
          <div class="summary-row"><span>FM value</span><strong>{{ fmtMoney(player?.value) }}</strong></div>
          <div class="summary-row" v-if="player?.worldRep"><span>Reputation</span><strong>{{ player?.worldRep }}</strong></div>
           <div class="summary-row" v-if="paMeta != null">
             <span>PA meta</span>
             <strong :class="metricValueColorClass('metapa', paMeta)">{{ paMeta >= 0 ? '+' : '' }}{{ paMeta.toFixed(2) }}</strong>
             <span class="summary-help">?</span>
           </div>
        </div>
        <div class="player-summary__column">
          <div class="summary-row"><span>Foot</span><strong>{{ footLabel(player) }}</strong></div>
          <div class="summary-row"><span>Wage</span><strong>{{ fmtWage(player?.wage) }}<small v-if="player?.wage > 0">{{ wageSuffix() }}</small></strong></div>
          <div class="summary-row"><span>Contract until</span><strong>{{ fmtDate(player?.expires) }}</strong></div>
          <MetaPanel v-if="!state.hideMeta && player?.attrs" :player="player" compact />
        </div>
      </section>

      <section v-else class="player-summary player-summary--staff">
        <div class="player-summary__column">
          <div class="summary-row"><span>Preferred job</span><strong>{{ preferredJobLabel(player) || '–' }}</strong></div>
          <div class="summary-row"><span>FM value</span><strong>{{ fmtMoney(player?.value) }}</strong></div>
        </div>
        <div class="player-summary__column">
          <div v-if="currentJobLabel(player)" class="summary-row"><span>Current role</span><strong>{{ currentJobLabel(player) }}</strong></div>
          <div class="summary-row"><span>Wage</span><strong>{{ fmtWage(player?.wage) }}<small v-if="player?.wage > 0">{{ wageSuffix() }}</small></strong></div>
          <div class="summary-row"><span>Contract until</span><strong>{{ fmtDate(player?.expires) }}</strong></div>
        </div>
      </section>

      <div v-if="flags.length || (isPlayer && isFree(player))" class="player-flags">
        <span v-for="f in flags" :key="f" class="profile-pill" :class="f === 'Free' ? 'profile-pill--muted' : 'profile-pill--warning'">{{ f }}</span>
        <span v-if="isPlayer && isFree(player)" class="profile-pill profile-pill--available">Available</span>
      </div>

      <div v-if="isPlayer" class="player-interest">
        <span class="font-semibold text-slate-200">In-game interest:</span>
        <span class="text-slate-300">{{ player?.gameInterest || 'Not available in the current FM player data' }}</span>
        <span class="summary-help">?</span>
      </div>

      <StaffPanel v-if="!isPlayer" :player="player" />
      <DevHistory v-if="isPlayer" :player="player" />
      <AttrGrid v-if="isPlayer" :player="player" />
    </div>
  </aside>
</template>

<style scoped>
.player-sidepanel {
  width: 440px;
  flex: 0 0 440px;
  min-height: 0;
  overflow: hidden;
  background: #151b24;
  border-left: 1px solid #2a3441;
  color: #dbe4ee;
}

.player-sidepanel__scroll {
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 18px;
  font-size: 12px;
}

.player-header {
  margin-bottom: 8px;
}

.player-header__top {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.player-name {
  min-width: 0;
  flex: 1;
  margin: 0;
  overflow: hidden;
  color: #f1f5f9;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.player-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
}

.profile-icon,
.profile-close {
  display: inline-flex;
  width: 28px;
  height: 25px;
  align-items: center;
  justify-content: center;
  padding: 0;
  color: #8294a8;
  background: #1c242f;
  border: 1px solid #2a3441;
  border-radius: 5px;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}

.profile-icon:hover,
.profile-close:hover {
  color: #dbe4ee;
  border-color: #4aa3ff;
}

.profile-icon--star {
  color: #3a4658;
  background: transparent;
  border-color: transparent;
  font-size: 18px;
}

.profile-icon--star:hover,
.profile-icon--active {
  color: #f5c518;
}

.profile-icon--compare {
  color: #4aa3ff;
}

.profile-close {
  width: 22px;
  margin-left: 2px;
  color: #8294a8;
  background: transparent;
  border-color: transparent;
  font-size: 15px;
}

.player-subtitle {
  margin-top: 3px;
  color: #8294a8;
  font-size: 11px;
  line-height: 1.35;
}

.player-summary {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0 26px;
  margin: 8px 0 10px;
  line-height: 1.42;
}

.player-summary__column {
  min-width: 0;
}

.summary-row {
  display: flex;
  min-height: 19px;
  align-items: baseline;
  gap: 6px;
  white-space: nowrap;
}

.summary-row > span:first-child {
  color: #8294a8;
}

.summary-row strong {
  overflow: hidden;
  color: #dbe4ee;
  font-weight: 400;
  text-overflow: ellipsis;
}

.summary-row small {
  margin-left: 4px;
  color: #8294a8;
  font-size: 10px;
}

.summary-help {
  display: inline-flex;
  width: 14px;
  height: 14px;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  color: #8294a8;
  border: 1px solid #2a3441;
  border-radius: 50%;
  font-size: 9px;
  line-height: 1;
}

.player-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 8px 0 12px;
}

.profile-pill {
  padding: 3px 7px;
  color: #dbe4ee;
  background: #1c242f;
  border: 1px solid #2a3441;
  border-radius: 4px;
  font-size: 11px;
  line-height: 1.2;
}

.profile-pill--warning {
  color: #e8b93c;
  border-color: #38b26a;
}

.profile-pill--available {
  color: #46c46e;
  border-color: #38b26a;
}

.profile-pill--muted {
  color: #dbe4ee;
}

.player-interest {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0 0 12px;
  padding: 9px 10px;
  color: #dbe4ee;
  background: #1c242f;
  border: 1px solid #2a3441;
  border-radius: 5px;
  line-height: 1.35;
}

.player-interest > span:nth-child(2) {
  min-width: 0;
}

@media (max-width: 1050px) {
  .player-sidepanel {
    width: 400px;
    flex-basis: 400px;
  }
}
</style>
