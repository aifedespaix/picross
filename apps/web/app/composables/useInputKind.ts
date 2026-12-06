import { layoutFromLanguage, layoutFromMap, moveLabels, type KeyLayout } from '@/domain/keys';

/**
 * Comment on joue : disposition du clavier (AZERTY / QWERTY) et appareil principal (souris ou doigt).
 * Devinés une fois au montage côté client ; `touch` suit aussi le dernier pointeur utilisé.
 */
export function useInputKind() {
  const layout = useState<KeyLayout>('key-layout', () => 'qwerty');
  const touch = useState('input-touch', () => false);

  onMounted(async () => {
    layout.value = layoutFromLanguage(navigator.language);
    try {
      // Chromium : la carte du clavier dit quelle lettre est sous la touche W physique.
      const map = await (
        navigator as Navigator & {
          keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> };
        }
      ).keyboard?.getLayoutMap?.();
      const guessed = layoutFromMap(map?.get('KeyW'));
      if (guessed) layout.value = guessed;
    } catch {
      // repli : la langue
    }
    touch.value = window.matchMedia('(hover: none), (pointer: coarse)').matches;
  });

  return { layout, touch, move: computed(() => moveLabels(layout.value)) };
}
