<script setup lang="ts">
withDefaults(
  defineProps<{
    accept?: string;
    ariaLabel?: string;
  }>(),
  { accept: undefined, ariaLabel: undefined },
);

const emit = defineEmits<{
  change: [event: Event];
}>();
</script>

<template>
  <input
    type="file"
    :accept="accept"
    :aria-label="ariaLabel"
    class="ui-file-input"
    @change="emit('change', $event)"
  />
</template>

<style scoped>
.ui-file-input {
  display: none;
}
</style>
