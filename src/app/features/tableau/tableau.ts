import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CategorieId, Picto } from '../../core/models/picto';
import { AudioService } from '../../core/services/audio.service';
import { PictosService } from '../../core/services/pictos.service';
import { ParentLockService } from '../../core/services/parent-lock.service';
import { ReglagesService } from '../../core/services/reglages.service';
import { ToastService } from '../../core/services/toast.service';
import { FAVORIS_MAX, UsageService } from '../../core/services/usage.service';
import { CategoryTabs } from '../../shared/components/category-tabs/category-tabs';
import { PictoCard } from '../../shared/components/picto-card/picto-card';
import { SentenceBar } from '../../shared/components/sentence-bar/sentence-bar';

/**
 * Écrans 02 et 03 : le tableau de l'enfant, en plein écran, sans menu.
 * Toucher une case dit le mot et l'ajoute à la phrase ; le bouton vert lit toute la phrase.
 */
@Component({
  selector: 'app-tableau',
  imports: [CategoryTabs, PictoCard, SentenceBar],
  templateUrl: './tableau.html',
  styleUrl: './tableau.css',
})
export class Tableau implements OnInit, OnDestroy {
  private readonly pictos = inject(PictosService);
  private readonly audio = inject(AudioService);
  private readonly router = inject(Router);
  private readonly verrou = inject(ParentLockService);
  protected readonly reglages = inject(ReglagesService);
  private readonly usage = inject(UsageService);
  private readonly toast = inject(ToastService);

  protected readonly categorie = signal<CategorieId>('manger');
  protected readonly phrase = signal<Picto[]>([]);
  protected readonly lectureIndex = signal(-1);
  protected readonly erreur = signal(false);
  protected readonly charge = this.pictos.charge;

  /** La phrase en cours est-elle une phrase favorite ? (étoile pleine) */
  protected readonly phraseFavorite = computed(() => this.usage.estFavori(this.phrase().map((p) => p.id)));

  /** Phrases favorites retrouvées parmi les pictos de l'appareil (un picto supprimé fait disparaître la phrase). */
  protected readonly mesPhrases = computed(() => {
    const parId = new Map(this.pictos.tous().map((p) => [p.id, p]));
    return this.usage
      .favoris()
      .map((ids) => ids.map((id) => parId.get(id)))
      .filter((pictos): pictos is Picto[] => pictos.length > 0 && pictos.every((p) => p !== undefined));
  });

  protected readonly grille = computed(() =>
    this.pictos.visibles().filter((p) => p.categorie === this.categorie()),
  );

  ngOnInit(): void {
    // Arriver sur le tableau referme toujours l'espace parent
    this.verrou.fermer();
    this.pictos.charger().catch(() => this.erreur.set(true));
  }

  ngOnDestroy(): void {
    this.audio.arreter();
  }

  protected toucher(picto: Picto): void {
    const { longueurPhrase, direAuToucher } = this.reglages.valeurs();
    this.phrase.update((p) => (p.length < longueurPhrase ? [...p, picto] : p));
    if (direAuToucher) this.audio.dire(picto);
    this.usage.compterToucher(picto.id);
  }

  protected lire(): void {
    this.usage.compterPhrase();
    this.audio.direPhrase(this.phrase(), (i) => this.lectureIndex.set(i));
  }

  /** Étoile de la barre : garde la phrase (ou la retire) dans « Mes phrases ». */
  protected basculerFavori(): void {
    const resultat = this.usage.basculerFavori(this.phrase().map((p) => p.id));
    if (resultat === 'plein') this.toast.erreur(`${FAVORIS_MAX} phrases maximum : retirez-en une dans l'espace parent.`);
    else if (resultat === 'ajoute') this.toast.succes('Phrase gardée dans « Mes phrases ».');
  }

  /** Touche une phrase favorite : elle remplace la phrase en cours et elle est lue. */
  protected direPhraseFavorite(pictos: Picto[]): void {
    this.audio.arreter();
    this.phrase.set(pictos);
    this.lire();
  }

  protected readonly motDe = (p: Picto): string => p.mot;

  protected effacerDernier(): void {
    this.phrase.update((p) => p.slice(0, -1));
  }

  protected toutEffacer(): void {
    this.audio.arreter();
    this.lectureIndex.set(-1);
    this.phrase.set([]);
  }

  /** Case « ajouter » : verrou, puis directement le formulaire (3 clics au total). */
  protected ajouter(): void {
    this.router.navigate(['/parent/verrou'], { queryParams: { suite: '/parent/ajouter' } });
  }

  /** Cadenas : verrou, puis « Mes pictos ». */
  protected espaceParent(): void {
    this.router.navigate(['/parent/verrou'], { queryParams: { suite: '/parent/mes-pictos' } });
  }
}
