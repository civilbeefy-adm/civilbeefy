import { InjectionToken } from '@angular/core';

/**
 * Prefisso della console in cui si sta navigando (`/console`, o le varianti di prova
 * `/console1`, `/console2`): i link tra le pagine partono da qui, così le pagine non cambiano.
 */
export const CONSOLE_BASE = new InjectionToken<string>('CONSOLE_BASE', {
  providedIn: 'root',
  factory: () => '/console',
});
