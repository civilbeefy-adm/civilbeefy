import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { ProfiloService } from '../../core/profilo/profilo.service';
import { SincronizzazioneService } from '../../core/sincronizzazione/sincronizzazione.service';
import { FatturaManutenzioneLocale, LOCAL_DB } from '../../db/db-locale';
import {
  DatiFattura,
  FatturaManutenzione,
  LetturaFattura,
  SegnalazioneAperta,
  VoceManutenzione,
  totale,
} from './fatture.model';
import { tipoDocumento } from './fornitori.service';

const FATTURE = 'equipment-maintenance-invoices';

/**
 * Fatture di manutenzione dei mezzi (voce 1.16e). Letture dal server con copia locale per lavorare offline; scritture
 * solo dalla outbox (`PUT /api/equipment-maintenance-invoices/{id}`). Lettura con IA, segnalazioni aperte e riga
 * «Manutenzioni» del mezzo sono solo online.
 */
@Injectable({ providedIn: 'root' })
export class FattureManutenzioneService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  private readonly db = inject(LOCAL_DB);
  private readonly sync = inject(SincronizzazioneService);
  private readonly profile = inject(ProfiloService);

  async load(): Promise<{ fatture: FatturaManutenzione[]; offline: boolean }> {
    const pending = await this.sync.pendingByEntity(FATTURE);
    let remote: FatturaManutenzione[];
    try {
      remote = await firstValueFrom(this.http.get<FatturaManutenzione[]>(`${this.api}/${FATTURE}`));
    } catch {
      return { fatture: await this.locali(), offline: true };
    }
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const toPut = remote.filter((f) => !pending.has(f.id)).map((f) => ({ ...f, tenantId }));
    await this.db.transaction('rw', this.db.equipment_maintenance_invoices, async () => {
      const keep = new Set([...pending.keys(), ...toPut.map((f) => f.id)]);
      const stale = (
        await this.db.equipment_maintenance_invoices.toCollection().primaryKeys()
      ).filter((k) => !keep.has(k));
      await this.db.equipment_maintenance_invoices.bulkDelete(stale);
      await this.db.equipment_maintenance_invoices.bulkPut(toPut);
    });
    return { fatture: await this.locali(), offline: false };
  }

  /** Nuova fattura (id dal modulo, così il file letto si allega subito) o modifica di una esistente. */
  async save(id: string, dati: DatiFattura, esistente: boolean): Promise<void> {
    const tenantId = (await this.profile.load())?.tenant?.id ?? '';
    const locale: FatturaManutenzioneLocale = {
      ...dati,
      id,
      tenantId,
      total: totale(dati.lines),
    };
    await this.db.equipment_maintenance_invoices.put(locale);
    await this.sync.enqueue(FATTURE, esistente ? 'update' : 'create', { id, ...dati });
    void this.sync.flush();
  }

  async remove(f: FatturaManutenzione): Promise<void> {
    await this.db.equipment_maintenance_invoices.delete(f.id);
    await this.sync.enqueue(FATTURE, 'delete', { id: f.id });
    void this.sync.flush();
  }

  /** «Leggi con IA»: il server fa leggere la fattura all'IA e risponde con i dati, senza salvare. */
  async leggi(file: File): Promise<LetturaFattura> {
    const data = await new Promise<string>((resolve, reject) => {
      const lettore = new FileReader();
      lettore.onload = () => resolve(String(lettore.result).replace(/^data:[^,]*,/, ''));
      lettore.onerror = () => reject(lettore.error);
      lettore.readAsDataURL(file);
    });
    return firstValueFrom(
      this.http.post<LetturaFattura>(`${this.api}/${FATTURE}/read`, {
        mimeType: tipoDocumento(file),
        data,
      }),
    );
  }

  /** Segnalazioni aperte dei mezzi, da collegare a una riga; vuoto senza rete. */
  async segnalazioniAperte(): Promise<SegnalazioneAperta[]> {
    try {
      return await firstValueFrom(
        this.http.get<SegnalazioneAperta[]>(`${this.api}/${FATTURE}/open-reports`),
      );
    } catch {
      return [];
    }
  }

  /** Riga «Manutenzioni» della scheda del mezzo (solo online). */
  delMezzo(equipmentId: string): Promise<VoceManutenzione[]> {
    return firstValueFrom(
      this.http.get<VoceManutenzione[]>(
        `${this.api}/equipment/${encodeURIComponent(equipmentId)}/maintenance`,
      ),
    );
  }

  private async locali(): Promise<FatturaManutenzione[]> {
    const righe =
      (await this.db.equipment_maintenance_invoices.toArray()) as unknown as FatturaManutenzione[];
    return righe.sort(
      (a, b) =>
        b.invoiceDate.localeCompare(a.invoiceDate) ||
        (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
    );
  }
}
