/**
 * Dernière grille du parcours ouverte, pour que la carte s'y replace au retour (rejouer une grille
 * pour ses étoiles ne doit pas renvoyer en haut de la liste). Mémorisée pour l'onglet seulement.
 */
const KEY = 'picross:journey-focus';

export function setJourneyFocus(slug: string): void {
  try {
    sessionStorage.setItem(KEY, slug);
  } catch {
    // Stockage indisponible (navigation privée…) : la carte se placera sur la prochaine grille.
  }
}

export function getJourneyFocus(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearJourneyFocus(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Rien à faire.
  }
}
