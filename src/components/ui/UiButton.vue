<script setup lang="ts">
import { Button } from '@vase-ui/vue/button';
import UiIcon from './UiIcon.vue';

withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'icon';
    size?: 'sm' | 'md';
    loading?: boolean;
    disabled?: boolean;
  }>(),
  { variant: 'secondary', size: 'sm', loading: false, disabled: false },
);
</script>

<template>
  <Button
    type="button"
    :disabled="disabled || loading"
    class="ui-button"
    :class="[`ui-button--${variant}`, `ui-button--${size}`]"
  >
    <UiIcon v-if="loading" name="loader-2" class="ui-button__spinner" />
    <slot />
  </Button>
</template>

<style scoped>
.ui-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  color: var(--text);
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

.ui-button--sm {
  min-height: 1.75rem;
  padding: 0.25rem 0.55rem;
  font-size: 0.75rem;
}

.ui-button--md {
  min-height: 2rem;
  padding: 0.35rem 0.75rem;
  font-size: 0.8125rem;
}

.ui-button--primary {
  color: var(--ink);
  background: var(--accent);
  border-color: var(--accent);
  font-weight: 500;
}

.ui-button--secondary:hover,
.ui-button--ghost:hover,
.ui-button--icon:hover {
  background: rgb(255 255 255 / 7%);
  border-color: var(--accent);
}

.ui-button--danger {
  color: #fecaca;
  border-color: rgb(244 63 94 / 55%);
}

.ui-button--danger:hover {
  background: rgb(244 63 94 / 12%);
}

.ui-button--ghost {
  border-color: transparent;
  color: var(--muted);
}

.ui-button--icon {
  width: 1.75rem;
  padding: 0.25rem;
}

.ui-button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.ui-button__spinner {
  animation: ui-spin 0.8s linear infinite;
}

@keyframes ui-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
