<script setup lang="ts">
import { useEventListener } from '@vueuse/core';
import { useI18n } from 'vue-i18n';
import BaseDialog from '@/components/BaseDialog.vue';
import DifficultyBadge from '@/components/DifficultyBadge.vue';
import Icon from '@/components/Icon.vue';
import JourneyChapter from '@/components/JourneyChapter.vue';
import JourneyNextFab from '@/components/JourneyNextFab.vue';
import LogoLoader from '@/components/LogoLoader.vue';
import PixelThumb from '@/components/PixelThumb.vue';
import StarRating from '@/components/StarRating.vue';
import { useJourney } from '@/composables/useJourney';
import { useMusic } from '@/composables/useMusic';
import { chapterDone, findStep, levelStatus, type Level, type StepView } from '@/domain/journey';
import { clearJourneyFocus, getJourneyFocus } from '@/domain/journeyFocus';
import { pickNeighbor } from '@/domain/journeyNav';
import { isActivatable, isTyping, moveFromKey } from '@/domain/keys';
import { formatDuration } from '@/utils/format';
import { scrollToCenter, scrollToStart } from '@/utils/scroll';

const { t, locale } = useI18n();
const music = useMusic();
onBeforeUnmount(() => music.stop());
const localePath = useLocalePath();
const journey = useJourney();
const { chapters, progress, views, summary, status, target, ready } = journey;

const selected = ref<{ level: Level; view: StepView } | null>(null);
const confirmReset = ref(false);

const nameOf = (level: Level) => (locale.value === 'en' ? level.names.en : level.names.fr);
const viewsOf = (chapter: number) => views.value.filter((view) => view.chapter === chapter);
/** Un chapitre est ouvert dès que sa première étape l'est ; sinon on n'affiche que son en-tête. */
const isOpen = (chapter: number) => viewsOf(chapter)[0]?.status !== 'locked';
const chapterStars = (chapter: number) =>
  viewsOf(chapter)
    .flatMap((view) => view.step.levels)
    .reduce((sum, level) => sum + (progress.value[level.slug]?.stars ?? 0), 0);
const chapterMax = (chapter: number) =>
  viewsOf(chapter).reduce((sum, view) => sum + view.step.levels.length * 3, 0);
/** Le chemin est franchi (il peut rester des branches ou des étoiles à gagner). */
const finished = computed(() => ready.value && status.value.phase !== 'path');
/** Grille proposée : la suite du chemin, puis les branches laissées de côté, puis les étoiles manquantes. */
const currentLevel = computed(() => target.value ?? null);
const phaseCount = computed(() =>
  status.value.phase === 'branches' ? status.value.skipped.length : status.value.improvable.length,
);
// --- Barre de chapitres et filtre « à améliorer ». ---
/** Grilles à reprendre : résolues sans leurs trois étoiles, ou branches de bifurcation jamais jouées. */
const toImprove = computed(() => {
  const { skipped, improvable } = status.value;
  return new Set([...skipped, ...improvable].map((level) => level.slug));
});
const improveOn = ref(false);
const highlight = computed(() => (improveOn.value ? toImprove.value : null));
/** Étoiles manquantes d'un chapitre (grilles résolues seulement : les autres ne sont pas « à améliorer »). */
const chapterMissing = (chapter: number) =>
  viewsOf(chapter)
    .flatMap((view) => view.step.levels)
    .reduce((sum, level) => {
      const result = progress.value[level.slug];
      return sum + (result ? 3 - result.stars : 0);
    }, 0);
/** Chapitre vu à l'écran (suit le défilement) et chapitre où se trouve la prochaine grille. */
const viewedChapter = ref(0);
const playingChapter = computed(() => {
  const slug = currentLevel.value?.slug;
  return slug ? (findStep(views.value, slug)?.chapter ?? -1) : -1;
});
const railEl = ref<HTMLElement>();
const RAIL_OFFSET = 128; // en-tête (56 px) + barre de chapitres (~56 px) + marge

function goChapter(index: number) {
  const el = document.getElementById(`chapter-section-${index}`);
  if (el) scrollToStart(el, RAIL_OFFSET - 16);
}
function trackViewedChapter() {
  let found = 0;
  chapters.forEach((chapter) => {
    const el = document.getElementById(`chapter-section-${chapter.index}`);
    if (el && el.getBoundingClientRect().top <= RAIL_OFFSET + 24) found = chapter.index;
  });
  viewedChapter.value = found;
}
let tracking = 0;
function onScroll() {
  if (tracking) return;
  tracking = requestAnimationFrame(() => {
    tracking = 0;
    trackViewedChapter();
  });
}
// La pastille du chapitre vu reste visible dans la barre (qui défile en largeur sur mobile).
watch(viewedChapter, (index) => {
  const pill = railEl.value?.querySelector<HTMLElement>(`[data-chapter="${index}"]`);
  const rail = railEl.value;
  if (!pill || !rail) return;
  const left = pill.offsetLeft - (rail.clientWidth - pill.offsetWidth) / 2;
  rail.scrollTo({ left, behavior: 'smooth' });
});

const rangeOf = (from: string, to: string) =>
  from === to
    ? t(`difficulty.${from}`)
    : t('journey.chapterRange', { from: t(`difficulty.${from}`), to: t(`difficulty.${to}`) });

// --- Pastille flottante : visible seulement quand le bouton de l'en-tête est sorti de l'écran. ---
const ctaVisible = ref(true);
const nodeWhere = ref<'above' | 'below' | 'visible'>('visible');
const fabAction = computed(() =>
  finished.value
    ? t(`journey.phase.${status.value.phase}.button`)
    : summary.value.done === 0
      ? t('journey.start')
      : t('journey.continue'),
);
const fabLevel = computed(() => {
  const slug = currentLevel.value?.slug;
  const view = slug ? findStep(views.value, slug) : undefined;
  return view ? t('journey.level', { n: view.position + 1 }) : '';
});
const showFab = computed(
  () =>
    ready.value &&
    !!currentLevel.value &&
    !ctaVisible.value &&
    selected.value === null &&
    !confirmReset.value,
);

let ctaObserver: IntersectionObserver | undefined;
let nodeObserver: IntersectionObserver | undefined;
function observe() {
  ctaObserver?.disconnect();
  nodeObserver?.disconnect();
  if (!('IntersectionObserver' in window)) return;
  const cta = document.getElementById('journey-cta');
  const node = currentLevel.value && document.getElementById(`node-${currentLevel.value.slug}`);
  ctaVisible.value = !cta ? false : ctaVisible.value;
  nodeWhere.value = 'visible';
  if (cta) {
    ctaObserver = new IntersectionObserver(([entry]) => {
      // Sous la barre fixe d'en-tête, on le tient déjà pour masqué.
      ctaVisible.value = entry!.isIntersecting;
    });
    ctaObserver.observe(cta);
  }
  if (node) {
    nodeObserver = new IntersectionObserver(([entry]) => {
      nodeWhere.value = entry!.isIntersecting
        ? 'visible'
        : entry!.boundingClientRect.top < 0
          ? 'above'
          : 'below';
    });
    nodeObserver.observe(node);
  }
}
watch(
  () => [ready.value, currentLevel.value?.slug, finished.value],
  () => nextTick(observe),
  { flush: 'post' },
);
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  cancelAnimationFrame(tracking);
  ctaObserver?.disconnect();
  nodeObserver?.disconnect();
});

// --- Clavier : tout se joue sans souris. ---------------------------------------------------
// Flèches ou ZQSD / WASD : passer d'une grille à l'autre (Entrée ouvre sa fiche, puis Entrée la joue).
// C : continuer là où l'on en est. Page ↑ / Page ↓ : chapitre précédent / suivant. F : filtre.
function nodeButtons(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>('button.node')];
}
function moveNodeFocus(direction: 'up' | 'down' | 'left' | 'right') {
  const nodes = nodeButtons();
  const active = document.activeElement as HTMLElement | null;
  const from = active && nodes.includes(active as HTMLButtonElement) ? active : null;
  // Première touche : on se place sur la prochaine grille à jouer (sinon la première).
  const start =
    from ??
    (currentLevel.value && document.getElementById(`node-${currentLevel.value.slug}`)) ??
    nodes[0];
  if (!start) return;
  if (!from) return start.focus();
  const target = pickNeighbor(
    start.getBoundingClientRect(),
    nodes
      .filter((node) => node !== start)
      .map((node) => ({ node, box: node.getBoundingClientRect() })),
    direction,
  );
  target?.node.focus();
}
function stepChapter(delta: number) {
  const open = chapters.map((chapter) => chapter.index).filter(isOpen);
  const target = Math.min(Math.max(viewedChapter.value + delta, open[0] ?? 0), open.at(-1) ?? 0);
  goChapter(target);
}

useEventListener('keydown', (event: KeyboardEvent) => {
  if (!ready.value || placing.value || event.defaultPrevented || event.isComposing) return;
  if (isTyping(event.target) || document.querySelector('dialog[open]')) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  const step = moveFromKey(event);
  if (step) {
    event.preventDefault();
    moveNodeFocus(step[0] < 0 ? 'up' : step[0] > 0 ? 'down' : step[1] < 0 ? 'left' : 'right');
  } else if (key === 'c' || (key === 'enter' && !isActivatable(event.target))) {
    if (!currentLevel.value) return;
    event.preventDefault();
    void play(currentLevel.value);
  } else if (key === 'pageup' || key === 'pagedown') {
    event.preventDefault();
    stepChapter(key === 'pageup' ? -1 : 1);
  } else if (key === 'f' && toImprove.value.size > 0) {
    improveOn.value = !improveOn.value;
  }
});

function locateNext() {
  const node = currentLevel.value && document.getElementById(`node-${currentLevel.value.slug}`);
  if (node) scrollToCenter(node);
}

function play(level: Level) {
  selected.value = null;
  return navigateTo(
    localePath({
      name: 'play-id',
      params: { id: `local-${level.slug}` },
      query: { parcours: '1' },
    }),
  );
}

const selectedStatus = computed(() =>
  selected.value
    ? levelStatus(selected.value.view, selected.value.level, progress.value)
    : 'locked',
);
const selectedResult = computed(() =>
  selected.value ? progress.value[selected.value.level.slug] : undefined,
);

function doReset() {
  journey.reset();
  clearJourneyFocus();
  confirmReset.value = false;
  if (import.meta.client) window.scrollTo({ top: 0 });
}

/** Grille sur laquelle la carte doit s'ouvrir : la dernière jouée, sinon la prochaine à jouer. */
function landingSlug(): string | undefined {
  const view = journey.current.value;
  return getJourneyFocus() ?? (view && view.position > 0 ? currentLevel.value?.slug : undefined);
}

// Retour sur la carte : on la montre déjà placée, derrière un écran de chargement, plutôt que de
// l'afficher en haut puis de « téléporter » la page. En navigation, la progression est déjà là.
const nuxtApp = useNuxtApp();
if (import.meta.client && !nuxtApp.isHydrating) journey.load();
const placing = ref(import.meta.client && !nuxtApp.isHydrating && !!landingSlug());
/** Le logo met ~0,8 s à se dessiner : on le laisse apparaître avant de lever l'écran de chargement. */
const LOADER_MIN_MS = 750;
const loaderSince = import.meta.client ? performance.now() : 0;

onMounted(() => {
  music.setFamily('map');
  journey.load();
  window.addEventListener('scroll', onScroll, { passive: true });
  const slug = landingSlug();
  if (!slug) {
    placing.value = false;
    return;
  }
  placing.value = true;
  const place = () => {
    const node = document.getElementById(`node-${slug}`);
    if (node) scrollToCenter(node, false);
  };
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    place();
    // Le routeur remet la page en haut à la fin de la transition : on se replace juste après.
    requestAnimationFrame(() => {
      place();
      trackViewedChapter();
      setTimeout(
        () => (placing.value = false),
        Math.max(0, LOADER_MIN_MS - (performance.now() - loaderSince)),
      );
    });
  };
  place();
  // Fin de la transition de page (qui replace le défilement) ; sinon, filet de sécurité.
  const stop = nuxtApp.hook('page:transition:finish', settle);
  setTimeout(settle, 450);
  onBeforeUnmount(stop);
});

useSeoMeta({
  title: () => t('seo.journey.title'),
  description: () => t('seo.journey.description'),
  ogTitle: () => t('seo.journey.title'),
  ogDescription: () => t('seo.journey.description'),
});
</script>

<template>
  <div class="mx-auto max-w-2xl px-4 pt-8 pb-24">
    <!-- En-tête : où j'en suis, et un seul bouton pour reprendre. -->
    <header class="text-center">
      <h1 class="display text-4xl sm:text-5xl">
        {{ t('journey.title') }}<span class="text-demon">.</span>
      </h1>
      <p class="mx-auto mt-3 max-w-md text-slate-600 dark:text-slate-400">
        {{ t('journey.lead') }}
      </p>

      <div v-if="ready" class="card mx-auto mt-6 max-w-sm text-left">
        <div class="flex items-baseline justify-between gap-4">
          <p class="flex items-center gap-1.5 text-lg font-semibold tabular-nums">
            <Icon name="star" filled class="size-5" />
            {{ summary.stars
            }}<span class="font-normal text-slate-500"> / {{ summary.maxStars }}</span>
          </p>
          <p class="text-sm text-slate-500 tabular-nums dark:text-slate-400">
            {{ t('journey.levelsDone', { done: summary.done, total: summary.total }) }}
          </p>
        </div>
        <div
          class="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          :aria-valuenow="summary.done"
          aria-valuemin="0"
          :aria-valuemax="summary.total"
          :aria-label="t('journey.title')"
        >
          <div
            class="h-full rounded-full bg-ink transition-[width] duration-500 dark:bg-pearl"
            :style="{ width: `${(summary.done / summary.total) * 100}%` }"
          />
        </div>
        <template v-if="finished">
          <p class="mt-4 font-semibold">{{ t(`journey.phase.${status.phase}.title`) }}</p>
          <p class="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {{
              t(
                `journey.phase.${status.phase}.text`,
                { n: phaseCount, stars: summary.stars, max: summary.maxStars },
                phaseCount,
              )
            }}
          </p>
        </template>
        <button
          v-if="currentLevel"
          id="journey-cta"
          type="button"
          class="btn btn-primary mt-4 w-full"
          @click="play(currentLevel)"
        >
          <Icon name="pencil" />
          {{
            finished
              ? t(`journey.phase.${status.phase}.button`)
              : summary.done === 0
                ? t('journey.start')
                : t('journey.continue')
          }}
          <kbd class="key-hint">C</kbd>
        </button>
      </div>
      <p class="mt-4 text-sm">
        <NuxtLink :to="localePath('gallery')" class="underline underline-offset-4">
          {{ t('journey.library') }}
        </NuxtLink>
        <span class="text-slate-500 dark:text-slate-400"> - {{ t('journey.libraryHint') }}</span>
      </p>
    </header>

    <p v-if="!ready" class="py-16 text-center text-slate-500" role="status">
      {{ t('common.loading') }}
    </p>

    <template v-else>
      <!-- Barre de chapitres : collée sous l'en-tête, elle suit le défilement. -->
      <nav
        :aria-label="t('journey.chapterNav')"
        class="rail sticky top-14 z-10 -mx-4 mt-8 border-y border-slate-200 bg-pearl/90 backdrop-blur dark:border-slate-800 dark:bg-ink/90"
      >
        <div ref="railEl" class="rail-scroll flex items-center gap-2 overflow-x-auto px-4 py-2">
          <button
            v-if="toImprove.size > 0"
            type="button"
            class="chip shrink-0"
            :class="{ 'is-on': improveOn }"
            :aria-pressed="improveOn"
            :title="t('journey.toImproveHint')"
            @click="improveOn = !improveOn"
          >
            <Icon name="star" :filled="improveOn" class="size-4" />
            {{ t('journey.toImprove') }}
            <span class="tabular-nums opacity-70">{{ toImprove.size }}</span>
            <kbd class="key-hint">F</kbd>
          </button>
          <span
            v-if="toImprove.size > 0"
            class="h-5 w-px shrink-0 bg-slate-300 dark:bg-slate-700"
            aria-hidden="true"
          />
          <button
            v-for="chapter in chapters"
            :key="chapter.id"
            type="button"
            class="pill shrink-0"
            :class="{
              'is-viewed': viewedChapter === chapter.index,
              'is-done': chapterDone(chapter, progress),
              'is-locked': !isOpen(chapter.index),
              'is-playing': playingChapter === chapter.index,
            }"
            :data-chapter="chapter.index"
            :aria-current="viewedChapter === chapter.index ? 'true' : undefined"
            :aria-label="
              isOpen(chapter.index)
                ? t('journey.chapterGo', {
                    n: chapter.index + 1,
                    title: t(`journey.chapters.${chapter.id}.title`),
                  })
                : t('journey.chapterLocked', { n: chapter.index + 1 })
            "
            @click="goChapter(chapter.index)"
          >
            <Icon v-if="!isOpen(chapter.index)" name="lock" class="size-3.5" />
            <template v-else>{{ chapter.index + 1 }}</template>
          </button>
        </div>
      </nav>

      <section
        v-for="chapter in chapters"
        :id="`chapter-section-${chapter.index}`"
        :key="chapter.id"
        :aria-labelledby="`chapter-${chapter.id}`"
        class="mt-14 scroll-mt-32"
      >
        <header class="mb-6 text-center">
          <p class="text-sm font-medium text-slate-500 dark:text-slate-400">
            {{ t('journey.chapter', { n: chapter.index + 1 }) }}
          </p>
          <h2 :id="`chapter-${chapter.id}`" class="display text-3xl">
            {{ t(`journey.chapters.${chapter.id}.title`) }}
          </h2>
          <p class="mx-auto mt-1 max-w-xs text-sm text-slate-600 dark:text-slate-400">
            {{ t(`journey.chapters.${chapter.id}.text`) }}
          </p>
          <p
            class="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400"
          >
            {{ rangeOf(chapter.from, chapter.to) }}
          </p>
          <p
            v-if="isOpen(chapter.index)"
            class="mt-1 inline-flex items-center gap-1.5 text-sm tabular-nums text-slate-600 dark:text-slate-300"
          >
            <Icon name="star" filled class="size-4" />
            {{ chapterStars(chapter.index) }} / {{ chapterMax(chapter.index) }}
            <span
              v-if="chapterDone(chapter, progress)"
              class="rounded-full bg-ink px-2 py-0.5 text-xs font-medium text-pearl dark:bg-pearl dark:text-ink"
            >
              {{ t('journey.chapterDone') }}
            </span>
          </p>
          <p
            v-if="improveOn && chapterMissing(chapter.index) > 0"
            class="mt-1 text-xs font-medium text-demon"
          >
            {{
              t(
                'journey.starsMissing',
                { n: chapterMissing(chapter.index) },
                chapterMissing(chapter.index),
              )
            }}
          </p>
        </header>

        <JourneyChapter
          v-if="isOpen(chapter.index)"
          :views="viewsOf(chapter.index)"
          :progress="progress"
          :current-slug="currentLevel?.slug"
          :highlight="highlight"
          @select="(level, view) => (selected = { level, view })"
        />
        <div
          v-else
          class="mx-auto flex max-w-sm flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 py-8 text-center text-slate-500 dark:border-slate-700 dark:text-slate-400"
        >
          <Icon name="lock" class="size-6" />
          <p class="max-w-56 text-sm">
            {{
              t('journey.locked', {
                previous: t(`journey.chapters.${chapters[chapter.index - 1]!.id}.title`),
              })
            }}
          </p>
        </div>
      </section>

      <section v-if="finished" class="card mt-14 text-center">
        <h2 class="display text-3xl">{{ t('journey.finaleTitle') }}</h2>
        <p class="mx-auto mt-2 max-w-sm text-slate-600 dark:text-slate-400">
          {{ t('journey.finaleText') }}
        </p>
        <button
          v-if="currentLevel"
          type="button"
          class="btn btn-primary mt-4"
          @click="play(currentLevel)"
        >
          <Icon name="pencil" />
          {{ t(`journey.phase.${status.phase}.button`) }}
        </button>
      </section>

      <p class="mt-14 text-center">
        <button
          type="button"
          class="text-sm text-slate-500 underline underline-offset-4 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          @click="confirmReset = true"
        >
          {{ t('journey.reset') }}
        </button>
      </p>
    </template>

    <!-- Raccourci flottant vers la prochaine grille à jouer. -->
    <Transition name="fab">
      <div v-if="showFab && currentLevel" class="fab-slot">
        <JourneyNextFab
          :action="fabAction"
          :level="fabLevel"
          :where="nodeWhere"
          @play="play(currentLevel)"
          @locate="locateNext"
        />
      </div>
    </Transition>

    <!-- Chargement : le temps de replacer la carte sur la bonne grille. -->
    <Teleport to="body">
      <Transition name="loader">
        <div v-if="placing" class="loader" role="status">
          <LogoLoader class="size-28" />
          <p class="sr-only">{{ t('common.loading') }}</p>
        </div>
      </Transition>
    </Teleport>

    <!-- Fiche d'une grille -->
    <BaseDialog
      :open="selected !== null"
      :title="selected ? t('journey.level', { n: selected.view.position + 1 }) : ''"
      @close="selected = null"
    >
      <template v-if="selected">
        <div class="mb-4 flex items-center gap-4">
          <div
            class="size-24 shrink-0 rounded-2xl bg-slate-100 p-3 text-ink dark:bg-slate-800 dark:text-pearl"
          >
            <PixelThumb
              :bits="selected.level.bits"
              :ghost="selectedStatus !== 'done'"
              :round="selectedResult?.round"
            />
          </div>
          <div class="min-w-0 space-y-1">
            <p class="truncate text-lg font-semibold">
              {{ selectedStatus === 'done' ? nameOf(selected.level) : t('journey.mystery') }}
            </p>
            <p class="text-sm text-slate-500 dark:text-slate-400">
              {{ t('common.size', { width: selected.level.width, height: selected.level.height }) }}
              <template v-if="selected.view.step.kind === 'boss'">
                · {{ t('journey.boss') }}</template
              >
            </p>
            <DifficultyBadge :level="selected.level.difficulty" />
            <p v-if="selectedResult" class="flex items-center gap-2 text-sm tabular-nums">
              <StarRating :stars="selectedResult.stars" />
              <span class="text-slate-500 dark:text-slate-400">{{
                formatDuration(selectedResult.time)
              }}</span>
            </p>
          </div>
        </div>
        <p
          v-if="selected.view.step.kind === 'fork'"
          class="mb-4 rounded-xl bg-slate-100 p-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >
          {{ t('journey.fork') }}
        </p>
        <p
          v-if="selectedStatus === 'locked'"
          class="mb-4 text-sm text-slate-600 dark:text-slate-300"
        >
          {{ t('journey.lockedHint') }}
        </p>
        <button
          type="button"
          class="btn btn-primary w-full"
          :disabled="selectedStatus === 'locked'"
          autofocus
          @click="play(selected.level)"
        >
          <Icon :name="selectedStatus === 'locked' ? 'lock' : 'pencil'" />
          {{ selectedStatus === 'done' ? t('journey.replay') : t('journey.play') }}
        </button>
      </template>
    </BaseDialog>

    <BaseDialog :open="confirmReset" :title="t('journey.reset')" @close="confirmReset = false">
      <p class="mb-5 text-sm text-slate-600 dark:text-slate-300">{{ t('journey.resetText') }}</p>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" class="btn" @click="confirmReset = false">
          {{ t('common.cancel') }}
        </button>
        <button type="button" class="btn btn-danger" @click="doReset">
          {{ t('journey.resetConfirm') }}
        </button>
      </div>
    </BaseDialog>
  </div>
</template>

<style scoped>
.rail-scroll {
  scrollbar-width: none;
}
.rail-scroll::-webkit-scrollbar {
  display: none;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 2.5rem;
  padding: 0 0.85rem;
  border-radius: 9999px;
  border: 1px solid var(--color-slate-300);
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-slate-700);
  transition: background-color 0.15s;
}
.chip.is-on {
  background: var(--color-ink);
  border-color: var(--color-ink);
  color: var(--color-pearl);
}
:global(.dark) .chip {
  border-color: var(--color-slate-700);
  color: var(--color-slate-200);
}
:global(.dark) .chip.is-on {
  background: var(--color-pearl);
  border-color: var(--color-pearl);
  color: var(--color-ink);
}
.pill {
  position: relative;
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 9999px;
  border: 2px solid var(--color-slate-300);
  font-size: 0.875rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-slate-600);
  transition:
    transform 0.15s,
    background-color 0.15s;
}
.pill:active {
  transform: scale(0.94);
}
.pill.is-done {
  background: var(--color-slate-200);
  color: var(--color-ink);
}
.pill.is-locked {
  border-style: dashed;
  color: var(--color-slate-400);
}
.pill.is-viewed {
  background: var(--color-ink);
  border-color: var(--color-ink);
  color: var(--color-pearl);
}
/* Le point rouge : là où l'attend la prochaine grille. */
.pill.is-playing::after {
  content: '';
  position: absolute;
  right: -1px;
  top: -1px;
  width: 0.55rem;
  height: 0.55rem;
  border-radius: 9999px;
  background: var(--color-demon);
}
:global(.dark) .pill {
  border-color: var(--color-slate-700);
  color: var(--color-slate-300);
}
:global(.dark) .pill.is-done {
  background: var(--color-slate-800);
  color: var(--color-pearl);
}
:global(.dark) .pill.is-locked {
  color: var(--color-slate-600);
}
:global(.dark) .pill.is-viewed {
  background: var(--color-pearl);
  border-color: var(--color-pearl);
  color: var(--color-ink);
}
.loader {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: center;
  background: var(--color-pearl);
}
:global(.dark) .loader {
  background: var(--color-ink);
}
.loader-leave-active {
  transition: opacity 0.25s ease;
}
.loader-leave-to {
  opacity: 0;
}
/* Au-dessus de la barre d'onglets sur mobile, en bas de l'écran sur grand écran. */
.fab-slot {
  position: fixed;
  inset-inline: 0;
  bottom: calc(var(--tabbar-h) + 1.75rem);
  z-index: 20;
  display: flex;
  justify-content: center;
  padding-inline: 1rem;
  pointer-events: none;
}
.fab-slot > * {
  pointer-events: auto;
  max-width: 100%;
}
.fab-enter-active,
.fab-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.25s ease;
}
.fab-enter-from,
.fab-leave-to {
  opacity: 0;
  transform: translateY(1rem);
}
@media (prefers-reduced-motion: reduce) {
  .fab-enter-active,
  .fab-leave-active {
    transition: opacity 0.15s;
  }
  .fab-enter-from,
  .fab-leave-to {
    transform: none;
  }
}
</style>
