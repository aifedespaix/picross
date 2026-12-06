import { useEventListener } from '@vueuse/core';
import { isTyping } from '@/domain/keys';

/** Fenêtre « Raccourcis et gestes » : partagée par les mises en page, ouverte par le bouton ou « ? ». */
export function useShortcutsDialog() {
  const open = useState('shortcuts-open', () => false);
  useEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.defaultPrevented || isTyping(event.target)) return;
    const dialog = document.querySelector('dialog[open]');
    // Déjà ouverte : « ? » la referme ; une autre fenêtre : on ne l'empile pas.
    if (dialog && !open.value) return;
    event.preventDefault();
    open.value = !open.value;
  });
  return open;
}
