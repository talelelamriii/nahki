import { Injectable } from '@angular/core';
import { Picto } from '../models/picto';

/**
 * Fait parler le tableau.
 * 1. Si le picto a un fichier audio (voix tunisienne générée par scripts/voix, ou voix
 *    enregistrée par la famille), on le joue : la prononciation est la même sur tous les navigateurs.
 * 2. Si le fichier manque ou ne se lit pas, solution de secours : la synthèse vocale du navigateur,
 *    avec la meilleure voix arabe disponible et le mot écrit avec ses voyelles (motVoix).
 */
@Injectable({ providedIn: 'root' })
export class AudioService {
  private lecture?: HTMLAudioElement;
  private voixPretes?: Promise<SpeechSynthesisVoice[]>;

  async dire(picto: Picto): Promise<void> {
    this.arreter();
    if (picto.son && (await this.jouer(picto.son))) return;
    await this.synthese(picto);
  }

  /** Lit les pictos les uns après les autres ; `surMot` signale le mot en cours (pour le surligner). */
  async direPhrase(pictos: readonly Picto[], surMot: (index: number) => void): Promise<void> {
    for (let i = 0; i < pictos.length; i++) {
      surMot(i);
      await this.dire(pictos[i]);
    }
    surMot(-1);
  }

  arreter(): void {
    this.lecture?.pause();
    this.lecture = undefined;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) speechSynthesis.cancel();
  }

  /** Joue un fichier audio. Renvoie false s'il n'a pas pu être lu (fichier absent, format refusé…). */
  private jouer(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      const audio = new Audio(url);
      this.lecture = audio;
      audio.onended = () => resolve(true);
      audio.onerror = () => resolve(false);
      audio.play().catch((e: unknown) => resolve(e instanceof DOMException && e.name === 'AbortError'));
    });
  }

  /** Chrome charge la liste des voix après coup : on attend l'événement « voiceschanged » (1,5 s maximum). */
  private voix(): Promise<SpeechSynthesisVoice[]> {
    this.voixPretes ??= new Promise((resolve) => {
      const liste = speechSynthesis.getVoices();
      if (liste.length) return resolve(liste);
      const fin = () => resolve(speechSynthesis.getVoices());
      speechSynthesis.addEventListener('voiceschanged', fin, { once: true });
      setTimeout(fin, 1500);
    });
    return this.voixPretes;
  }

  /** Meilleure voix arabe : tunisienne, puis maghrébine, puis voix « naturelle », puis n'importe laquelle. */
  private meilleureVoixArabe(liste: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
    const arabes = liste.filter((v) => v.lang.toLowerCase().startsWith('ar'));
    const score = (v: SpeechSynthesisVoice) => {
      const lang = v.lang.toLowerCase();
      let s = 0;
      if (lang === 'ar-tn') s += 100;
      else if (['ar-dz', 'ar-ma', 'ar-ly'].includes(lang)) s += 50;
      if (/natural|online|neural|google/i.test(v.name)) s += 20;
      return s;
    };
    return arabes.sort((a, b) => score(b) - score(a))[0];
  }

  private async synthese(picto: Picto): Promise<void> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const voixArabe = this.meilleureVoixArabe(await this.voix());
    const texteArabe = picto.motVoix || picto.motAr;
    const enArabe = !!texteArabe && !!voixArabe;
    const enonce = new SpeechSynthesisUtterance(enArabe ? texteArabe : picto.mot);
    enonce.lang = enArabe ? voixArabe!.lang : 'fr-FR';
    if (enArabe) enonce.voice = voixArabe!;
    enonce.rate = 0.85;
    return new Promise((resolve) => {
      enonce.onend = () => resolve();
      enonce.onerror = () => resolve();
      // Sécurité : certains navigateurs ne déclenchent jamais « onend »
      setTimeout(resolve, 4000);
      speechSynthesis.speak(enonce);
    });
  }
}
