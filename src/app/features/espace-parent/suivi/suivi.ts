import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { CATEGORIES } from '../../../core/data/categories';
import { Picto } from '../../../core/models/picto';
import { PictosService } from '../../../core/services/pictos.service';
import { ToastService } from '../../../core/services/toast.service';
import { UsageService } from '../../../core/services/usage.service';
import { PictoCard } from '../../../shared/components/picto-card/picto-card';

/**
 * Suivi d'utilisation : les pictos que l'enfant utilise le plus, par catégorie,
 * et ses phrases favorites. Utile pour en parler avec l'orthophoniste.
 */
@Component({
  selector: 'app-suivi',
  imports: [PictoCard, DatePipe],
  templateUrl: './suivi.html',
  styleUrls: ['../espace-parent.css', './suivi.css'],
})
export class Suivi implements OnInit {
  protected readonly usage = inject(UsageService);
  private readonly pictos = inject(PictosService);
  private readonly toast = inject(ToastService);

  protected readonly charge = this.pictos.charge;
  protected readonly confirmer = signal(false);

  /** Les 10 pictos les plus touchés, avec leur part par rapport au premier (pour la longueur des barres). */
  protected readonly top = computed(() => {
    const parId = new Map(this.pictos.tous().map((p) => [p.id, p]));
    const liste = Object.entries(this.usage.usage().pictos)
      .map(([id, u]) => ({ picto: parId.get(id), ...u }))
      .filter((x): x is { picto: Picto; touches: number; dernier: number } => !!x.picto)
      .sort((a, b) => b.touches - a.touches)
      .slice(0, 10);
    const max = liste[0]?.touches ?? 1;
    return liste.map((x) => ({ ...x, part: Math.round((x.touches / max) * 100) }));
  });

  /** Touches par catégorie, de la plus utilisée à la moins utilisée. */
  protected readonly parCategorie = computed(() => {
    const parId = new Map(this.pictos.tous().map((p) => [p.id, p]));
    const totaux = new Map<string, number>();
    for (const [id, u] of Object.entries(this.usage.usage().pictos)) {
      const cat = parId.get(id)?.categorie;
      if (cat) totaux.set(cat, (totaux.get(cat) ?? 0) + u.touches);
    }
    const total = [...totaux.values()].reduce((a, b) => a + b, 0) || 1;
    return CATEGORIES.filter((c) => totaux.has(c.id))
      .map((c) => ({
        categorie: c,
        touches: totaux.get(c.id)!,
        part: Math.round((totaux.get(c.id)! / total) * 100),
      }))
      .sort((a, b) => b.touches - a.touches);
  });

  /** Phrases favorites, avec leurs pictos (une phrase dont un picto a été supprimé est signalée). */
  protected readonly phrases = computed(() => {
    const parId = new Map(this.pictos.tous().map((p) => [p.id, p]));
    return this.usage
      .favoris()
      .map((ids) => ids.map((id) => parId.get(id)).filter((p): p is Picto => !!p));
  });

  protected readonly nombrePictosUtilises = computed(
    () => Object.keys(this.usage.usage().pictos).length,
  );

  /** Texte lu par les lecteurs d'écran à la place de la barre de couleurs. */
  protected resume(): string {
    return this.parCategorie()
      .map((c) => `${c.categorie.libelle} ${c.part} %`)
      .join(', ');
  }

  ngOnInit(): void {
    void this.pictos.charger();
  }

  protected reinitialiser(): void {
    this.usage.reinitialiser();
    this.confirmer.set(false);
    this.toast.succes('Le suivi repart de zéro.');
  }
}
