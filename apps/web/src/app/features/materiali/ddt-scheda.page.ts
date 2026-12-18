import { Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { Cantiere, CantieriService } from '../cantieri/cantieri.service';
import { DatiSchedaDdt, DdtScheda } from './ddt-scheda.component';
import { Materiale, MaterialiService } from './materiali.service';

/** I materiali per abbinare le righe: servono solo a chi gestisce i DDT. */
export async function materialiPerScheda(
  profilo: ProfiloService,
  service: MaterialiService,
): Promise<Materiale[]> {
  if (!profilo.permissions().has('materiali-ddt:edit')) return [];
  return service
    .load()
    .then((r) => r.materiali)
    .catch(() => [] as Materiale[]);
}

/**
 * Un DDT caricato da me (`/materiali/carica-ddt/:id`, «Apri»): la scheda del DDT a pagina intera, in sola lettura per
 * chi non gestisce i DDT. Chi li gestisce li apre nel pannello laterale della pagina DDT (voce 4.6c).
 */
@Component({
  selector: 'app-ddt-scheda-pagina',
  imports: [RouterLink, MatButtonModule, MatIconModule, DdtScheda],
  template: `
    <div class="page">
      @if (dati(); as d) {
        <app-ddt-scheda [dati]="d" (esito)="torna()">
          <a
            indietro
            mat-icon-button
            routerLink="/materiali/carica-ddt"
            aria-label="Torna ai DDT caricati"
          >
            <mat-icon>arrow_back</mat-icon>
          </a>
        </app-ddt-scheda>
      }
    </div>
  `,
})
export class DdtSchedaPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cantieriService = inject(CantieriService);
  private readonly materialiService = inject(MaterialiService);
  private readonly profilo = inject(ProfiloService);

  protected readonly dati = signal<DatiSchedaDdt | null>(null);

  async ngOnInit(): Promise<void> {
    const [cantieri, materiali] = await Promise.all([
      this.cantieriService.load().catch(() => [] as Cantiere[]),
      materialiPerScheda(this.profilo, this.materialiService),
    ]);
    this.dati.set({ id: this.route.snapshot.paramMap.get('id'), cantieri, materiali });
  }

  protected torna(): void {
    void this.router.navigateByUrl('/materiali/carica-ddt');
  }
}
