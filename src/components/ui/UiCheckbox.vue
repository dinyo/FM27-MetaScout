<script setup lang="ts">
import { computed } from 'vue';
import { Checkbox } from '@vase-ui/vue/checkbox';

const props = withDefaults(
  defineProps<{
    ariaLabel?: string;
    disabled?: boolean;
    value?: string | number;
  }>(),
  { ariaLabel: undefined, disabled: false, value: undefined },
);

const model = defineModel<boolean | Array<string | number>>({ default: false });
const checked = computed(() =>
  Array.isArray(model.value)
    ? props.value !== undefined && model.value.includes(props.value)
    : Boolean(model.value),
);

function update(value: boolean): void {
  if (!Array.isArray(model.value)) {
    model.value = value;
    return;
  }
  if (props.value === undefined) return;
  const next = model.value.filter((item) => item !== props.value);
  if (value) next.push(props.value);
  model.value = next;
}
</script>

<template>
  <Checkbox
    :model-value="checked"
    :value="props.value === undefined ? undefined : String(props.value)"
    :aria-label="props.ariaLabel"
    :disabled="props.disabled"
    class="ui-checkbox"
    @update:model-value="update"
  />
</template>

<style scoped>
.ui-checkbox {
  width: 0.9rem;
  height: 0.9rem;
  accent-color: var(--accent);
}
</style>
