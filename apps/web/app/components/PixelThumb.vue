<script setup lang="ts">
import { computed } from 'vue';

/**
 * Miniature pixel art d'une solution (ou, avec `ghost`, simple gabarit vide de la grille). `round` :
 * rang (à plat) de la case qui s'est arrondie à la victoire, la signature de la grille.
 */
const props = defineProps<{
  bits: readonly (readonly number[])[];
  ghost?: boolean;
  round?: number | null;
}>();

const height = computed(() => props.bits.length);
const width = computed(() => props.bits[0]?.length ?? 0);
const isRound = (x: number, y: number) =>
  props.round != null && props.round === y * width.value + x;
const path = computed(() =>
  props.bits
    .flatMap((line, y) =>
      line.map((bit, x) => {
        if (!bit) return '';
        // Case ronde : un disque inscrit dans la case (deux demi-arcs).
        return isRound(x, y)
          ? `M${x} ${y + 0.5}a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0-1 0z`
          : `M${x} ${y}h1v1h-1z`;
      }),
    )
    .join(''),
);
</script>

<template>
  <svg
    :viewBox="`0 0 ${width} ${height}`"
    shape-rendering="crispEdges"
    class="block h-full w-full"
    aria-hidden="true"
  >
    <path v-if="!ghost" :d="path" fill="currentColor" />
    <rect
      v-else
      x="0.15"
      y="0.15"
      :width="width - 0.3"
      :height="height - 0.3"
      fill="none"
      stroke="currentColor"
      stroke-width="0.3"
      stroke-dasharray="0.8 0.8"
      opacity="0.5"
    />
  </svg>
</template>
