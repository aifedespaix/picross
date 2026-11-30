/**
 * Maladresses : une case fausse remplie puis retirée tout de suite (annuler, ou re-toucher la case)
 * ressemble à un doigt qui a glissé, pas à une erreur de raisonnement. Elle est pardonnée, mais un
 * nombre limité de fois par grille : sinon on pourrait tester chaque case sans risque, le son
 * d'erreur disant déjà si elle est fausse.
 */
export const SLIP_WINDOW_MS = 2000;
export const SLIPS_PER_PUZZLE = 2;

export interface SlipUpdate {
  /** Erreurs nouvelles (cases fausses qui viennent d'être remplies). */
  added: number;
  /** Erreurs pardonnées par cette modification. */
  forgiven: number;
}

export function createSlipTracker(window = SLIP_WINDOW_MS, max = SLIPS_PER_PUZZLE) {
  /** Cases fausses actuellement remplies, avec l'heure à laquelle elles l'ont été. */
  let wrong = new Map<string, number>();
  let used = 0;

  return {
    get used() {
      return used;
    },
    get left() {
      return Math.max(0, max - used);
    },
    /**
     * Nouvel état (clés des cases fausses remplies). `count: false` : chargement d'une sauvegarde,
     * annulation d'un effacement… rien n'est compté ni pardonné, et ces cases ne sont plus récentes.
     */
    update(keys: Iterable<string>, now: number, { count = true } = {}): SlipUpdate {
      const next = new Map<string, number>();
      let added = 0;
      for (const key of keys) {
        const since = wrong.get(key);
        if (since === undefined && count) added++;
        next.set(key, since ?? (count ? now : -Infinity));
      }
      let forgiven = 0;
      if (count) {
        for (const [key, since] of wrong) {
          if (next.has(key) || now - since > window || used >= max) continue;
          used++;
          forgiven++;
        }
      }
      wrong = next;
      return { added, forgiven };
    },
    /** Nouvelle partie (`used` : pardons déjà accordés, pour une partie reprise). */
    reset(alreadyUsed = 0, keys: Iterable<string> = []) {
      used = alreadyUsed;
      wrong = new Map([...keys].map((key) => [key, -Infinity]));
    },
  };
}
