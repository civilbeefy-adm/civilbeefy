import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

/** Da `yyyy-MM-dd` a data locale (mezzogiorno: nessuno slittamento per il fuso). */
export function isoInData(iso: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null;
}

/** Da data locale a `yyyy-MM-dd` (stringa vuota se non c'è). */
export function dataInIso(d: Date | null | undefined): string {
  if (!d || Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Campo data con il selettore di Angular Material. Il valore resta una stringa `yyyy-MM-dd`,
 * come lo usano le API e i filtri della console.
 */
@Component({
  selector: 'app-campo-data',
  imports: [FormsModule, MatDatepickerModule, MatFormFieldModule, MatInputModule],
  providers: [provideNativeDateAdapter()],
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    mat-form-field {
      width: 100%;
    }
  `,
  template: `
    <mat-form-field>
      <mat-label>{{ etichetta() }}</mat-label>
      <input
        matInput
        [matDatepicker]="picker"
        [ngModel]="data()"
        [ngModelOptions]="{ standalone: true }"
        [disabled]="disabilitato()"
        [required]="obbligatorio()"
        (ngModelChange)="valore.set(dataInIso($event))"
        [attr.data-testid]="testid()"
      />
      <mat-datepicker-toggle matIconSuffix [for]="picker" [disabled]="disabilitato()" />
      <mat-datepicker #picker />
    </mat-form-field>
  `,
})
export class CampoDataComponent {
  readonly etichetta = input.required<string>();
  readonly testid = input<string | null>(null);
  readonly disabilitato = input(false);
  readonly obbligatorio = input(false);
  readonly valore = model<string>('');
  protected readonly data = computed(() => isoInData(this.valore()));
  protected readonly dataInIso = dataInIso;
}
