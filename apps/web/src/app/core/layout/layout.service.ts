import { Injectable, computed, signal } from '@angular/core';

/**
 * Le tre disposizioni del menu: barra laterale (D), barra orizzontale con tendine (B) oppure pannello
 * tonale a tre stati (ADR 0061).
 */
export type DisposizioneMenu = 'laterale' | 'superiore' | 'pannello';

/** Stato del pannello: aperto, ridotto alle icone o chiuso in un pulsante tondo. */
export type StatoPannello = 'aperto' | 'ridotto' | 'chiuso';

/** Chiave (localStorage) della preferenza: archivio tecnico, elencato in /privacy. */
/** Le tre disposizioni del menu (ADR 0039, ADR 0061), scelte dal menu del profilo. */
export const DISPOSIZIONI: readonly {
  valore: DisposizioneMenu;
  etichetta: string;
  icona: string;
  aiuto: string;
}[] = [
  {
    valore: 'laterale',
    etichetta: 'Laterale',
    icona: 'view_sidebar',
    aiuto: 'Barra a sinistra, riducibile alle icone',
  },
  {
    valore: 'superiore',
    etichetta: 'Superiore',
    icona: 'web_asset',
    aiuto: 'Barra orizzontale sotto la testata',
  },
  {
    valore: 'pannello',
    etichetta: 'Pannello',
    icona: 'left_panel_open',
    aiuto: 'Pannello a colori, apribile o ridotto',
  },
];

export const LAYOUT_STORAGE_KEY = 'civil-beefy.layout';

interface Preferenza {
  disposizione: DisposizioneMenu;
  ridotto: boolean;
  chiuso: boolean;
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
  /** Pannello chiuso a pulsante tondo (vale solo per la disposizione «pannello»). */
  readonly chiuso = signal(this.iniziale.chiuso);
  /** Stato del pannello, ricavato da `ridotto` e `chiuso`. */
  readonly statoPannello = computed<StatoPannello>(() =>
    this.chiuso() ? 'chiuso' : this.ridotto() ? 'ridotto' : 'aperto',
  );

  scegli(disposizione: DisposizioneMenu): void {
    this.disposizione.set(disposizione);
    this.salva();
  }

  alternaRiduzione(ridotto = !this.ridotto()): void {
    this.ridotto.set(ridotto);
    this.salva();
  }

  impostaPannello(stato: StatoPannello): void {
    this.chiuso.set(stato === 'chiuso');
    if (stato !== 'chiuso') this.ridotto.set(stato === 'ridotto');
    this.salva();
  }

  private salva(): void {
    try {
      const valore: Preferenza = {
        disposizione: this.disposizione(),
        ridotto: this.ridotto(),
        chiuso: this.chiuso(),
      };
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(valore));
    } catch {
      // Archivio non disponibile: la scelta vale solo per questa sessione.
    }
  }

  private leggi(): Preferenza {
    const predefinita: Preferenza = { disposizione: 'laterale', ridotto: false, chiuso: false };
    try {
      const grezzo = localStorage.getItem(LAYOUT_STORAGE_KEY);
      if (!grezzo) return predefinita;
      const v = JSON.parse(grezzo) as Partial<Preferenza>;
      return {
        disposizione:
          v.disposizione === 'superiore' || v.disposizione === 'pannello'
            ? v.disposizione
            : 'laterale',
        ridotto: v.ridotto === true,
        chiuso: v.chiuso === true,
      };
    } catch {
      return predefinita;
    }
  }
}
