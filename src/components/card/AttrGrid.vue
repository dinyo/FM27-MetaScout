<script setup lang="ts">
import UiCheckbox from '../ui/UiCheckbox.vue';
import { computed, ref } from 'vue';
import { metaAttributeContribution, projectAttrs } from '../../lib/models';
import { state } from '../../stores/state';
import AttrRow from './AttrRow.vue';

const props = defineProps<{ player: any }>();

type Group = [string, string[]];
const OUTFIELD: Group[] = [
  ['Technical', ['Crossing', 'Dribbling', 'Finishing', 'FirstTouch', 'Heading', 'LongShots', 'Marking', 'Passing', 'Tackling', 'Technique']],
  ['Mental', ['Aggression', 'Anticipation', 'Bravery', 'Composure', 'Concentration', 'Decisions', 'Determination', 'Flair', 'Leadership', 'OffTheBall', 'Positioning', 'Teamwork', 'Vision', 'WorkRate']],
  ['Physical', ['Acceleration', 'Agility', 'Balance', 'JumpingReach', 'NaturalFitness', 'Pace', 'Stamina', 'Strength']],
  ['Set pieces', ['Corners', 'FreeKicks', 'PenaltyTaking', 'LongThrows']],
];
const GK: Group[] = [
  ['Goalkeeping', ['AerialReach', 'CommandOfArea', 'Communication', 'Eccentricity', 'FirstTouch', 'Handling', 'Kicking', 'OneOnOnes', 'Passing', 'Punching', 'Reflexes', 'RushingOut', 'Throwing', 'Technique']],
  ['Mental', OUTFIELD[1][1]],
  ['Physical', OUTFIELD[2][1]],
];
const HIDDEN: Group = ['Hidden', ['Consistency', 'ImportantMatches', 'Versatility', 'InjuryProneness', 'Dirtiness']];
const PERSONALITY: Group = ['Personality', ['Ambition', 'Professionalism', 'Loyalty', 'Pressure', 'Temperament', 'Sportsmanship', 'Adaptability', 'Controversy']];

const showPot = ref(false);
const canProject = computed(() => !state.hideCapa && (props.player?.pa ?? 0) > (props.player?.ca ?? 0));
const projected = computed(() => (showPot.value && canProject.value ? projectAttrs(props.player) : null));
const groups = computed<Group[]>(() => (props.player?.pos === 'GK' ? GK : OUTFIELD));
const label = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2');
const attrs = computed(() => props.player?.attrs ?? {});
const value = (key: string) => projected.value?.[key] ?? attrs.value[key] ?? props.player?.[key.toLowerCase()];
const existing = (keys: string[]) => keys.filter((k) => value(k) != null && Number(value(k)) > 0);
const groupByTitle = (title: string): Group | null => groups.value.find(([name]) => name === title) ?? null;
const hidden = computed<Group | null>(() => [HIDDEN[0], existing(HIDDEN[1])] as Group);
const personality = computed<Group | null>(() => {
  const keys = PERSONALITY[1].filter((k) => Number(props.player?.[k.toLowerCase()]) > 0);
  return keys.length ? [PERSONALITY[0], keys] : null;
});
const areas = computed(() => [
  { slot: 'technical', groups: [groups.value[0]].filter(Boolean) as Group[] },
  { slot: 'setpieces', groups: [groupByTitle('Set pieces')].filter(Boolean) as Group[] },
  { slot: 'mental', groups: [groupByTitle('Mental')].filter(Boolean) as Group[] },
  { slot: 'physical', groups: [groupByTitle('Physical'), !state.hideCapa ? hidden.value : null].filter(Boolean) as Group[] },
  { slot: 'personality', groups: [personality.value].filter(Boolean) as Group[] },
]);
const contribution = (key: string) => (state.hideMeta ? null : metaAttributeContribution(props.player, key, value(key)));
</script>

<template>
  <div v-if="Object.keys(attrs).length" class="space-y-3">
    <label v-if="canProject" class="potential-toggle">
      <UiCheckbox v-model="showPot" aria-label="Show estimated potential" />
      Show estimated potential
    </label>

    <div class="attr-grid">
      <div
        v-for="area in areas"
        :key="area.slot"
        class="attr-area"
        :class="`attr-area--${area.slot}`"
      >
        <section v-for="[title, keys] in area.groups" :key="title" class="attr-section">
          <h3>{{ title }}</h3>
          <AttrRow
            v-for="(k, i) in existing(keys)"
            :key="k"
            :label="label(k)"
            :value="value(k)"
            :contribution="contribution(k)"
            :inverse="title === 'Hidden' && (k === 'InjuryProneness' || k === 'Dirtiness')"
            :odd="i % 2 === 1"
          />
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.potential-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 2px 0 2px;
  color: #dbe4ee;
  font-size: 12px;
}

.potential-toggle input {
  width: 13px;
  height: 13px;
  margin: 0;
  accent-color: #38b26a;
}

.attr-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  grid-template-areas:
    'technical mental'
    'setpieces mental'
    'physical personality';
  gap: 8px 16px;
  align-items: start;
  margin-top: 10px;
}

.attr-area {
  min-width: 0;
}

.attr-area--technical {
  grid-area: technical;
}

.attr-area--setpieces {
  grid-area: setpieces;
}

.attr-area--mental {
  grid-area: mental;
}

.attr-area--physical {
  grid-area: physical;
}

.attr-area--personality {
  grid-area: personality;
}

.attr-section + .attr-section {
  margin-top: 10px;
}

.attr-section h3 {
  margin: 0 0 3px;
  padding-bottom: 3px;
   color: var(--accent);
  border-bottom: 1px solid #2a3441;
  font-size: 11px;
   font-weight: 600;
}

@media (max-width: 420px) {
  .attr-grid {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'technical'
      'setpieces'
      'mental'
      'physical'
      'personality';
  }
}
</style>
