import { Injectable, computed, signal } from '@angular/core';

/** Combien de fois un picto a été touché, et quand pour la dernière fois. */
export interface UsagePicto {
  touches: number;
  dernier: number;
}

interface Donnees {
  depuis: number;
  pictos: Record<string, UsagePicto>;
  phrasesLues: number;
}

const CLE_USAGE = 'nahki.usage';
const CLE_FAVORIS = 'nahki.favoris';
export const FAVORIS_MAX = 6;

/**
 * Suivi d'utilisation du tableau et phrases favorites.
 * Tout reste sur l'appareil (localStorage) : rien n'est envoyé en ligne.
 */
@Injectable({ providedIn: 'root' })
export class UsageService {
  private readonly donnees = signal<Donnees>(
    lire(CLE_USAGE, { depuis: Date.now(), pictos: {}, phrasesLues: 0 }),
  );
  /** Phrases favorites : chaque phrase est une liste d'identifiants de pictos. */
  readonly favoris = signal<string[][]>(lire(CLE_FAVORIS, []));

  readonly usage = this.donnees.asReadonly();
  readonly totalTouches = computed(() =>
    Object.values(this.donnees().pictos).reduce((n, u) => n + u.touches, 0),
  );

  // ---------- Suivi ----------

  compterToucher(id: string): void {
    this.donnees.update((d) => {
      const actuel = d.pictos[id] ?? { touches: 0, dernier: 0 };
      return {
        ...d,
        pictos: { ...d.pictos, [id]: { touches: actuel.touches + 1, dernier: Date.now() } },
      };
    });
    ecrire(CLE_USAGE, this.donnees());
  }

  compterPhrase(): void {
    this.donnees.update((d) => ({ ...d, phrasesLues: d.phrasesLues + 1 }));
    ecrire(CLE_USAGE, this.donnees());
  }

  reinitialiser(): void {
    this.donnees.set({ depuis: Date.now(), pictos: {}, phrasesLues: 0 });
    ecrire(CLE_USAGE, this.donnees());
  }

  // ---------- Phrases favorites ----------

  estFavori(ids: readonly string[]): boolean {
    return ids.length > 0 && this.favoris().some((f) => memePhrase(f, ids));
  }

  /** Ajoute la phrase aux favoris, ou la retire si elle y est déjà. Renvoie le nouvel état. */
  basculerFavori(ids: readonly string[]): 'ajoute' | 'retire' | 'plein' {
    if (this.estFavori(ids)) {
      this.favoris.update((liste) => liste.filter((f) => !memePhrase(f, ids)));
      ecrire(CLE_FAVORIS, this.favoris());
      return 'retire';
    }
    if (this.favoris().length >= FAVORIS_MAX) return 'plein';
    this.favoris.update((liste) => [...liste, [...ids]]);
    ecrire(CLE_FAVORIS, this.favoris());
    return 'ajoute';
  }

  supprimerFavori(index: number): void {
    this.favoris.update((liste) => liste.filter((_, i) => i !== index));
    ecrire(CLE_FAVORIS, this.favoris());
  }
}

function memePhrase(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

function lire<T>(cle: string, defaut: T): T {
  try {
    const brut = localStorage.getItem(cle);
    return brut ? (JSON.parse(brut) as T) : defaut;
  } catch {
    return defaut;
  }
}

function ecrire(cle: string, valeur: unknown): void {
  try {
    localStorage.setItem(cle, JSON.stringify(valeur));
  } catch {
    /* navigation privée : les données durent le temps de la visite */
  }
}
