<script setup lang="ts">
import { onMounted, ref } from 'vue';

/**
 * Fin de chapitre : pas de confettis, il vous regarde. Les bords de l'écran rougissent une fois, deux
 * points rouges s'ouvrent dans le noir au-dessus de la grille, glissent de côté… et se ferment.
 * Dure ~4 s, ne bloque rien ; avec « réduire les animations », seul le murmure s'affiche.
 */
defineProps<{ title: string; whisper: string }>();
const emit = defineEmits<{ done: [] }>();
const open = ref(true);
onMounted(() => setTimeout(() => ((open.value = false), emit('done')), 4200));
</script>

<template>
  <Transition name="gaze" appear>
    <div v-if="open" class="gaze" role="status">
      <span class="vignette" aria-hidden="true" />
      <div class="stage">
        <span class="eyes" aria-hidden="true"><span class="eye" /><span class="eye" /></span>
        <p class="title">{{ title }}</p>
        <p class="whisper">{{ whisper }}</p>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.gaze {
  position: fixed;
  inset: 0;
  z-index: 35;
  pointer-events: none;
  display: grid;
  justify-items: center;
  align-content: start;
  padding-top: 3.25rem;
}
.vignette {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(90% 70% at 50% 45%, transparent 40%, rgb(227 16 20 / 0.22) 100%),
    radial-gradient(100% 50% at 50% 110%, rgb(19 17 12 / 0.35), transparent 70%);
}
.stage {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 0.3rem;
  text-align: center;
  /* Halo : le texte reste lisible s'il passe devant les indices d'une grande grille. */
  text-shadow:
    0 0 6px var(--color-pearl),
    0 0 12px var(--color-pearl);
}
.eyes {
  display: inline-flex;
  gap: 1.1rem;
}
.eye {
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 9999px;
  background: var(--color-demon);
  box-shadow: 0 0 18px 4px rgb(227 16 20 / 0.55);
}
.title {
  font-weight: 700;
  letter-spacing: -0.02em;
  font-size: 1rem;
  color: var(--color-ink);
}
.whisper {
  font-size: 0.75rem;
  font-style: italic;
  color: var(--color-slate-500);
}
:global(.dark) .stage {
  text-shadow:
    0 0 6px var(--color-ink),
    0 0 12px var(--color-ink);
}
:global(.dark) .title {
  color: var(--color-pearl);
}
.gaze-enter-active {
  transition: opacity 0.5s ease;
}
.gaze-leave-active {
  transition: opacity 0.9s ease;
}
.gaze-enter-from,
.gaze-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .eyes {
    animation: glance 4s ease-in-out both;
  }
  .eye {
    animation: open 4s ease-in-out both;
  }
  .title,
  .whisper {
    animation: rise 1.2s ease-out 1.2s both;
  }
}
/* Ils s'ouvrent à peine, regardent à gauche puis à droite, et se ferment. */
@keyframes open {
  0% {
    transform: scaleY(0);
  }
  18%,
  82% {
    transform: scaleY(1);
  }
  100% {
    transform: scaleY(0);
  }
}
@keyframes glance {
  0%,
  25% {
    transform: translateX(0);
  }
  42% {
    transform: translateX(-0.5rem);
  }
  68% {
    transform: translateX(0.5rem);
  }
  85%,
  100% {
    transform: translateX(0);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
