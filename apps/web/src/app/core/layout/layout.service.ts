import { Injectable, signal } from '@angular/core';

/** Le due disposizioni del menu: barra laterale (D) oppure barra orizzontale con tendine (B). */
export type DisposizioneMenu = 'laterale' | 'superiore';

/** Chiave (localStorage) della preferenza: archivio tecnico, elencato in /privacy. */
export const LAYOUT_STORAGE_KEY = 'civil-beefy.layout';

interface Preferenza {
  disposizione: DisposizioneMenu;
  ridotto: boolean;
}

/**
 * Preferenza di layout dell'utente su questo dispositivo: dove sta il menu e se la barra laterale è
 * ridotta alle sole icone. Come il tema, appartiene al dispositivo e resta anche dopo l'uscita.
 */
@Injectable({ providedIn: 'root' })
export class LayoutService {
  private readonly iniziale = this.leggi();

  readonly disposizione = signal<DisposizioneMenu>(this.iniziale.disposizione);
  /** Barra laterale ridotta alle icone (vale solo per la disposizione laterale). */
  readonly ridotto = signal(this.iniziale.ridotto);

  scegli(disposizione: DisposizioneMenu): void {
    this.disposizione.set(disposizione);
    this.salva();
  }

  alternaRiduzione(ridotto = !this.ridotto()): void {
    this.ridotto.set(ridotto);
    this.salva();
  }

  private salva(): void {
    try {
      const valore: Preferenza = { disposizione: this.disposizione(), ridotto: this.ridotto() };
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(valore));
    } catch {
      // Archivio non disponibile: la scelta vale solo per questa sessione.
    }
  }

  private leggi(): Preferenza {
    const predefinita: Preferenza = { disposizione: 'laterale', ridotto: false };
    try {
      const grezzo = localStorage.getItem(LAYOUT_STORAGE_KEY);
      if (!grezzo) return predefinita;
      const v = JSON.parse(grezzo) as Partial<Preferenza>;
      return {
        disposizione: v.disposizione === 'superiore' ? 'superiore' : 'laterale',
        ridotto: v.ridotto === true,
      };
    } catch {
      return predefinita;
    }
  }
}
