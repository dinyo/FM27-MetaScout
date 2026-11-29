<script setup lang="ts">
import { computed } from 'vue';
import { Select } from '@vase-ui/vue/select';
import UiIcon from './UiIcon.vue';

export interface UiSelectOption {
  value: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    options: UiSelectOption[];
    placeholder?: string;
    ariaLabel?: string;
    class?: string;
    disabled?: boolean;
  }>(),
  { placeholder: 'Select…', ariaLabel: undefined, class: undefined, disabled: false },
);

const model = defineModel<string>();
const items = computed(() => Object.fromEntries(props.options.map((option) => [option.value, option.label])));
</script>

<template>
  <Select.Root v-model="model" :items="items">
    <Select.Trigger
      :aria-label="ariaLabel"
      :disabled="disabled"
      class="ui-select"
      :class="props.class"
    >
      <Select.Value :placeholder="placeholder" />
      <Select.Icon class="ui-select__icon"><UiIcon name="chevron-down" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
      <Select.Positioner :side-offset="4">
        <Select.Popup class="ui-select__popup">
          <Select.List>
            <Select.Item
              v-for="option in options"
              :key="option.value"
              :value="option.value"
              class="ui-select__item"
            >
              <Select.ItemText>{{ option.label }}</Select.ItemText>
            </Select.Item>
          </Select.List>
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  </Select.Root>
</template>

<style scoped>
.ui-select {
  display: inline-flex;
  min-height: 1.75rem;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  background: var(--bg);
  color: var(--text);
  font-size: 0.75rem;
  text-align: left;
}

.ui-select__icon {
  display: inline-flex;
  color: var(--muted);
}

.ui-select__popup {
  z-index: 50;
  max-height: 20rem;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  background: var(--panel);
  padding: 0.25rem;
  box-shadow: 0 12px 30px rgb(0 0 0 / 35%);
}

.ui-select__item {
  cursor: pointer;
  border-radius: 0.25rem;
  padding: 0.35rem 0.5rem;
  color: var(--text);
  font-size: 0.75rem;
  outline: none;
}

.ui-select__item[data-highlighted] {
  background: rgb(130 188 141 / 16%);
}
</style>
