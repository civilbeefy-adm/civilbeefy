import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TabelleResponsiveService } from './core/layout/tabelle-responsive.service';
import { TemaService } from './core/tema/tema.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: `<router-outlet />`,
})
export class App {
  constructor() {
    // Il tema si applica subito (anche alla pagina di accesso); le tabelle si adattano ai telefoni.
    inject(TemaService);
    inject(TabelleResponsiveService).start();
  }
}
