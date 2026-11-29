<script setup lang="ts">
import { Input } from '@vase-ui/vue/input';

withDefaults(
  defineProps<{
    type?: string;
    placeholder?: string;
    min?: string | number;
    max?: string | number;
    step?: string | number;
    ariaLabel?: string;
    disabled?: boolean;
  }>(),
  { type: 'text', placeholder: '', min: undefined, max: undefined, step: undefined, ariaLabel: undefined, disabled: false },
);

const model = defineModel<string | number>();
</script>

<template>
  <Input
    v-model="model"
    :type="type"
    :placeholder="placeholder"
    :min="min"
    :max="max"
    :step="step"
    :aria-label="ariaLabel"
    :disabled="disabled"
    class="ui-input"
  />
</template>

<style scoped>
.ui-input {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  background: rgb(17 19 21 / 72%);
  color: var(--text);
  outline: none;
}

.ui-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgb(130 188 141 / 12%);
}

.ui-input:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
</style>
