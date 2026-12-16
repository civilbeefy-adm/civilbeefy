import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Cantiere, CantieriService } from '../../features/cantieri/cantieri.service';
import { LOCAL_DB } from '../../db/db-locale';

const CHIAVE = 'cantiere-corrente';
/** Le scelte per pagina di prima dell'ADR 0064: si tolgono dal browser alla prima lettura. */
const CHIAVI_VECCHIE = [
  'attrezzature.cantiere',
  'materiali.usato.cantiere',
  'contabilita.cantiere',
];

/**
 * Il cantiere su cui lavora l'utente (ADR 0064): si sceglie una volta nell'intestazione e tutte le pagine
 * mostrano solo i dati di quel cantiere, senza una propria scelta. I cantieri sono quelli che il server
 * fa vedere all'utente (`GET /api/sites`, già filtrato per ambito); con uno solo è scelto da sé, con più
 * di uno parte il primo aperto e l'utente può cambiarlo. La scelta resta nei metadati locali (`meta`),
 * che appartengono all'utente e si cancellano all'uscita: nessun nuovo archivio nel browser.
 */
@Injectable({ providedIn: 'root' })
export class CantiereCorrenteService {
  private readonly cantieriService = inject(CantieriService);
  private readonly db = inject(LOCAL_DB);
  private readonly scelto = signal<string | null>(null);
  private letto = false;

  /** Cantieri tra cui scegliere: prima quelli non chiusi, poi i chiusi (per l'archivio). */
  readonly cantieri = computed<Cantiere[]>(() => {
    const elenco = this.cantieriService.elenco() ?? [];
    return [
      ...elenco.filter((c) => c.status !== 'closed'),
      ...elenco.filter((c) => c.status === 'closed'),
    ];
  });

  /** Vero quando l'elenco è stato letto almeno una volta. */
  readonly pronto = computed(() => this.cantieriService.elenco() !== null);

  /** Il cantiere scelto; se la scelta non c'è più (o non c'è mai stata), il primo dell'elenco. */
  readonly cantiere = computed<Cantiere | null>(() => {
    const elenco = this.cantieri();
    return elenco.find((c) => c.id === this.scelto()) ?? elenco[0] ?? null;
  });

  /** Id del cantiere corrente, null se l'utente non ne vede nessuno. */
  readonly id = computed(() => this.cantiere()?.id ?? null);

  constructor() {
    effect(() => {
      const id = this.id();
      if (this.letto && id) {
        void this.db.meta.put({ key: CHIAVE, value: id }).catch(() => undefined);
      }
    });
  }

  /** Legge la scelta salvata e l'elenco dei cantieri (dal server o, offline, dalla copia locale). */
  async carica(): Promise<void> {
    if (!this.letto) {
      const salvato = await this.db.meta.get(CHIAVE).catch(() => undefined);
      if (salvato?.value && !this.scelto()) {
        this.scelto.set(salvato.value);
      }
      this.letto = true;
      CHIAVI_VECCHIE.forEach((k) => localStorage.removeItem(k));
    }
    await this.cantieriService.load().catch(() => undefined);
  }

  scegli(id: string): void {
    this.scelto.set(id);
  }
}
