<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useInputKind } from '@/composables/useInputKind';
import BaseDialog from './BaseDialog.vue';

defineProps<{ open: boolean }>();
defineEmits<{ close: [] }>();

const { t } = useI18n();
const { move, touch } = useInputKind();

/** Un raccourci : des alternatives (« ou »), chacune une combinaison de touches (« + »). */
interface Row {
  keys: string[][];
  label: string;
  /** Touches d'un même bloc (les flèches) : serrées, sans « + » entre elles. */
  cluster?: boolean;
}
interface Group {
  id: string;
  rows: Row[];
}

type Device = 'keyboard' | 'touch';
/** Onglet choisi à la main ; sinon celui de l'appareil détecté. */
const chosen = useState<Device | null>('shortcuts-tab', () => null);
const device = computed<Device>(() => chosen.value ?? (touch.value ? 'touch' : 'keyboard'));
const tabs: Device[] = ['keyboard', 'touch'];
const tabButtons = ref<HTMLButtonElement[]>([]);
function onTabKey(event: KeyboardEvent) {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key as 'ArrowRight' | 'ArrowLeft'];
  if (!step) return;
  event.preventDefault();
  const index = (tabs.indexOf(device.value) + step + tabs.length) % tabs.length;
  chosen.value = tabs[index]!;
  nextTick(() => tabButtons.value[index]?.focus());
}

const mod = ref('Ctrl');
onMounted(() => {
  if (/Mac|iPhone|iPad/.test(navigator.platform)) mod.value = '⌘';
});

const k = (name: string) => t(`shortcuts.k.${name}`);
const label = (id: string) => t(`shortcuts.row.${id}`);

const keyboard = computed<Group[]>(() => {
  const arrows = ['↑', '←', '↓', '→'];
  return [
    {
      id: 'board',
      rows: [
        { keys: [arrows, move.value], label: label('move'), cluster: true },
        { keys: [[k('shift'), '←↑↓→']], label: label('trace') },
        { keys: [[k('space')], [k('enter')]], label: label('fill') },
        { keys: [['X']], label: label('cross') },
        { keys: [[k('back')]], label: label('clear') },
        { keys: [['T']], label: label('tool') },
        { keys: [['H']], label: label('hint') },
        { keys: [[mod.value, 'Z']], label: label('undo') },
        {
          keys: [
            [mod.value, 'Y'],
            [mod.value, k('shift'), 'Z'],
          ],
          label: label('redo'),
        },
        { keys: [['N']], label: label('newGrid') },
        { keys: [['M']], label: label('toMap') },
        { keys: [[k('esc')]], label: label('closeHint') },
      ],
    },
    {
      id: 'mouse',
      rows: [
        { keys: [[k('leftClick')]], label: label('mouseFill') },
        { keys: [[k('rightClick')]], label: label('mouseCross') },
        { keys: [[k('drag')]], label: label('mouseDrag') },
        { keys: [[k('click')]], label: label('mouseClue') },
        { keys: [[mod.value, k('wheel')]], label: label('mouseZoom') },
        { keys: [[k('wheel')]], label: label('mousePan') },
      ],
    },
    {
      id: 'win',
      rows: [
        { keys: [[k('enter')]], label: label('winNext') },
        { keys: [['M']], label: label('winMap') },
        { keys: [['N']], label: label('winNew') },
      ],
    },
    {
      id: 'map',
      rows: [
        { keys: [arrows, move.value], label: label('mapMove'), cluster: true },
        { keys: [[k('enter')]], label: label('mapOpen') },
        { keys: [[k('enter')]], label: label('mapPlay') },
        { keys: [['C']], label: label('mapContinue') },
        { keys: [[k('pageUp')], [k('pageDown')]], label: label('mapChapter') },
        { keys: [['F']], label: label('mapFilter') },
        { keys: [[k('esc')]], label: label('mapClose') },
      ],
    },
    {
      id: 'everywhere',
      rows: [{ keys: [['?']], label: label('help') }],
    },
  ];
});

/** Au doigt : des gestes, décrits en phrases (pas de touches à afficher). */
const touchGroups: { id: string; rows: string[] }[] = [
  { id: 'draw', rows: ['tapFill', 'tapTool', 'drag', 'clue'] },
  { id: 'zoom', rows: ['pinch', 'slider', 'minimap', 'panZoomed', 'holdDraw', 'edge'] },
  { id: 'controls', rows: ['undoHold', 'hintTouch', 'leftHand'] },
];
</script>

<template>
  <BaseDialog :open="open" :title="t('shortcuts.title')" wide @close="$emit('close')">
    <div class="-mt-1">
      <div
        role="tablist"
        :aria-label="t('shortcuts.tabs.label')"
        class="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
        @keydown="onTabKey"
      >
        <button
          v-for="(name, i) in tabs"
          :id="`shortcuts-tab-${name}`"
          :key="name"
          :ref="(el) => (tabButtons[i] = el as HTMLButtonElement)"
          type="button"
          role="tab"
          data-silent
          :aria-selected="device === name"
          :aria-controls="`shortcuts-panel-${name}`"
          :tabindex="device === name ? 0 : -1"
          class="min-h-9 rounded-lg px-1 text-sm font-medium text-slate-600 transition hover:text-ink dark:text-slate-400 dark:hover:text-pearl"
          :class="
            device === name ? 'bg-white text-ink shadow-xs dark:bg-slate-700 dark:text-pearl' : ''
          "
          @click="chosen = name"
        >
          {{ t(`shortcuts.tabs.${name}`) }}
        </button>
      </div>

      <div
        :id="`shortcuts-panel-${device}`"
        role="tabpanel"
        :aria-labelledby="`shortcuts-tab-${device}`"
        class="space-y-5 text-sm text-slate-600 dark:text-slate-300"
      >
        <template v-if="device === 'keyboard'">
          <section v-for="group in keyboard" :key="group.id">
            <h3 class="field-label">{{ t(`shortcuts.groups.${group.id}`) }}</h3>
            <ul class="grid gap-2">
              <li
                v-for="row in group.rows"
                :key="row.label"
                class="flex items-start justify-between gap-4"
              >
                <span class="min-w-0 pt-0.5">{{ row.label }}</span>
                <span class="flex shrink-0 flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
                  <template v-for="(combo, i) in row.keys" :key="i">
                    <span v-if="i > 0" class="text-xs text-slate-400">{{ k('or') }}</span>
                    <span
                      class="inline-flex items-center"
                      :class="row.cluster ? 'gap-0.5' : 'gap-1'"
                    >
                      <template v-for="(key, j) in combo" :key="j">
                        <span
                          v-if="j > 0 && !row.cluster"
                          class="text-xs text-slate-400"
                          aria-hidden="true"
                          >+</span
                        >
                        <kbd class="kbd">{{ key }}</kbd>
                      </template>
                    </span>
                  </template>
                </span>
              </li>
            </ul>
          </section>
        </template>

        <template v-else>
          <section v-for="group in touchGroups" :key="group.id">
            <h3 class="field-label">{{ t(`shortcuts.groups.${group.id}`) }}</h3>
            <ul class="grid gap-2.5">
              <li v-for="row in group.rows" :key="row" class="flex gap-2.5">
                <span
                  class="mt-[0.45rem] size-1.5 shrink-0 rounded-full bg-slate-400 dark:bg-slate-500"
                  aria-hidden="true"
                />
                <span>{{ label(row) }}</span>
              </li>
            </ul>
          </section>
        </template>
      </div>
    </div>
  </BaseDialog>
</template>

<style scoped>
@reference '../assets/css/main.css';
.kbd {
  @apply inline-block min-w-6 rounded-md border border-b-2 border-slate-300 bg-white px-1.5 py-0.5 text-center font-mono text-xs leading-tight text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100;
}
</style>
