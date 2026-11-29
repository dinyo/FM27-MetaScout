<script setup lang="ts">
import { Icon } from '@iconify/vue';

withDefaults(
  defineProps<{
    name: string;
    size?: string | number;
    title?: string;
  }>(),
  { size: '1em', title: undefined },
);
</script>

<template>
  <Icon
    :icon="`tabler:${name}`"
    :width="size"
    :height="size"
    :aria-hidden="title ? undefined : true"
    :aria-label="title"
    class="ui-icon"
  />
</template>
