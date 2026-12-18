import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

/** Scelta dell'utente: `sistema` segue l'impostazione del dispositivo. */
export type Tema = 'sistema' | 'chiaro' | 'scuro';

/** Le tre scelte del tema, nell'ordine in cui si mostrano. */
export const TEMI: readonly { tema: Tema; label: string; icon: string }[] = [
  { tema: 'chiaro', label: 'Chiaro', icon: 'light_mode' },
  { tema: 'scuro', label: 'Scuro', icon: 'dark_mode' },
  { tema: 'sistema', label: 'Come il dispositivo', icon: 'brightness_auto' },
];

/** Chiave (localStorage) della preferenza: archivio tecnico, elencato in /privacy. */
export const TEMA_STORAGE_KEY = 'civil-beefy.tema';

/**
 * Tema chiaro/scuro. La palette usa `light-dark()` (vedi styles.scss): basta impostare
 * `color-scheme` sull'elemento radice. La preferenza è del dispositivo, non dell'utente
 * né dell'azienda, quindi resta anche dopo l'uscita.
 */
@Injectable({ providedIn: 'root' })
export class TemaService {
  private readonly document = inject(DOCUMENT);

  readonly tema = signal<Tema>(this.read());

  constructor() {
    this.apply(this.tema());
  }

  set(tema: Tema): void {
    this.tema.set(tema);
    this.apply(tema);
    try {
      localStorage.setItem(TEMA_STORAGE_KEY, tema);
    } catch {
      // Archivio non disponibile: la scelta vale solo per questa sessione.
    }
  }

  private apply(tema: Tema): void {
    this.document.documentElement.style.colorScheme =
      tema === 'chiaro' ? 'light' : tema === 'scuro' ? 'dark' : 'light dark';
  }

  private read(): Tema {
    try {
      const value = localStorage.getItem(TEMA_STORAGE_KEY) as Tema | null;
      return value && TEMI.some((t) => t.tema === value) ? value : 'sistema';
    } catch {
      return 'sistema';
    }
  }
}
