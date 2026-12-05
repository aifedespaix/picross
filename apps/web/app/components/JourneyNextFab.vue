<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import Icon from './Icon.vue';

/**
 * Pastille flottante du parcours : reprendre là où l'on en est sans remonter chercher le bouton de
 * l'en-tête. Deux gestes distincts : le gros bouton lance la grille, le petit rond ramène la carte
 * sur elle (et indique de quel côté elle se trouve).
 */
defineProps<{
  /** Verbe de l'action (« Continuer », « Gagner des étoiles »…). */
  action: string;
  /** Repère de la grille visée (« Niveau 12 »). */
  level: string;
  /** Où se trouve la grille sur la carte par rapport à l'écran ; `visible` masque le repère. */
  where: 'above' | 'below' | 'visible';
}>();
const emit = defineEmits<{ play: []; locate: [] }>();
const { t } = useI18n();
</script>

<template>
  <div class="fab" role="group" :aria-label="t('journey.floatAria')">
    <button type="button" class="fab-main" @click="emit('play')">
      <Icon name="pencil" />
      <span class="flex min-w-0 flex-col text-left leading-tight">
        <span class="truncate text-sm font-semibold">{{ action }}</span>
        <span class="truncate text-xs opacity-70 tabular-nums">{{ level }}</span>
      </span>
    </button>
    <button
      v-if="where !== 'visible'"
      type="button"
      class="fab-locate"
      :aria-label="where === 'above' ? t('journey.floatLocateUp') : t('journey.floatLocateDown')"
      :title="t('journey.floatLocate')"
      @click="emit('locate')"
    >
      <Icon :name="where === 'above' ? 'arrowUp' : 'arrowDown'" />
    </button>
  </div>
</template>

<style scoped>
@reference '../assets/css/main.css';
.fab {
  @apply flex items-stretch overflow-hidden rounded-full bg-ink text-pearl shadow-xl shadow-black/25 ring-1 ring-white/10 dark:bg-pearl dark:text-ink dark:ring-black/10;
}
.fab-main {
  @apply flex min-h-12 min-w-0 items-center gap-3 py-2 pr-5 pl-4 transition active:scale-[0.98];
}
.fab-locate {
  @apply grid min-w-12 place-items-center border-l border-white/15 transition hover:bg-white/10 active:bg-white/15 dark:border-black/15 dark:hover:bg-black/5;
}
.fab-main:hover {
  @apply bg-white/10 dark:bg-black/5;
}
</style>
