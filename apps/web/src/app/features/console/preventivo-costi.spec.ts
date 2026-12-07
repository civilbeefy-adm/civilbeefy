import { TestBed } from '@angular/core/testing';
import {
  calcola,
  IMPREVISTI,
  IPOTESI_BASE,
  Ipotesi,
  Scenario,
  SCENARI,
  VOCI,
} from './preventivo-costi';
import { PreventivoCostiPage } from './preventivo-costi.page';

const vps: Scenario = { hosting: 'vps', database: 'docker' };

describe('preventivo costi', () => {
  it('somma le voci e aggiunge gli imprevisti', () => {
    const p = calcola(VOCI, {}, IPOTESI_BASE, vps);
    expect(p.subtotale).toBeGreaterThan(0);
    expect(p.imprevisti).toBeCloseTo(p.subtotale * IMPREVISTI);
    expect(p.mensile).toBeCloseTo(p.subtotale + p.imprevisti);
    expect(p.annuo).toBeCloseTo(p.mensile * 12);
    expect(p.perAzienda).toBeCloseTo(p.mensile / IPOTESI_BASE.aziende);
  });

  it('conta solo le voci dello scenario scelto', () => {
    const ids = (s: Scenario) =>
      calcola(VOCI, {}, IPOTESI_BASE, s).sezioni.flatMap((x) => x.righe.map((r) => r.voce.id));
    expect(ids(vps)).toContain('vps-produzione');
    expect(ids(vps)).not.toContain('k8s-nodi');
    expect(ids(vps)).toContain('db-docker');
    expect(ids({ hosting: 'kubernetes', database: 'gestito' })).toContain('k8s-nodi');
    expect(ids({ hosting: 'kubernetes', database: 'gestito' })).toContain('db-gestito');
    expect(ids({ hosting: 'kubernetes', database: 'gestito' })).not.toContain('db-docker');
  });

  it('divide per dodici le voci annuali', () => {
    const riga = calcola(VOCI, { dominio: 120 }, IPOTESI_BASE, vps)
      .sezioni.flatMap((s) => s.righe)
      .find((r) => r.voce.id === 'dominio')!;
    expect(riga.mensile).toBeCloseTo(10);
  });

  it('usa il prezzo corretto al posto di quello di partenza', () => {
    const base = calcola(VOCI, {}, IPOTESI_BASE, vps).mensile;
    const piuCaro = calcola(VOCI, { 'vps-produzione': 125 }, IPOTESI_BASE, vps).mensile;
    expect(piuCaro - base).toBeCloseTo(100 * (1 + IMPREVISTI));
  });

  it('senza aziende il costo per azienda è zero e non divide per zero', () => {
    const ip: Ipotesi = { ...IPOTESI_BASE, aziende: 0 };
    const p = calcola(VOCI, {}, ip, vps);
    expect(p.perAzienda).toBe(0);
    expect(Number.isFinite(p.mensile)).toBe(true);
  });

  it('le risposte WhatsApp entro 24 ore non costano', () => {
    const riga = calcola(VOCI, {}, IPOTESI_BASE, vps)
      .sezioni.flatMap((s) => s.righe)
      .find((r) => r.voce.id === 'wa-risposte')!;
    expect(riga.quantita).toBeGreaterThan(0);
    expect(riga.mensile).toBe(0);
  });

  it('ignora prezzi e quantità negativi o non numerici', () => {
    const p = calcola(VOCI, { 'vps-produzione': -50 }, { ...IPOTESI_BASE, gbPerAzienda: NaN }, vps);
    expect(p.mensile).toBeGreaterThan(0);
    expect(p.sezioni.flatMap((s) => s.righe).every((r) => r.mensile >= 0)).toBe(true);
  });

  it('ogni categoria del catalogo ha almeno una voce in ciascuno scenario', () => {
    for (const { scenario } of SCENARI) {
      expect(calcola(VOCI, {}, IPOTESI_BASE, scenario).sezioni).toHaveLength(8);
    }
  });
});

describe('PreventivoCostiPage', () => {
  function crea() {
    TestBed.configureTestingModule({ imports: [PreventivoCostiPage] });
    const fixture = TestBed.createComponent(PreventivoCostiPage);
    fixture.detectChanges();
    return fixture;
  }

  it('mostra il totale mensile e si aggiorna cambiando scenario', () => {
    const fixture = crea();
    const el = fixture.nativeElement as HTMLElement;
    const prima = el.querySelector('[data-testid="totale-mensile"]')!.textContent;
    fixture.componentInstance.imposta('hosting', 'kubernetes');
    fixture.detectChanges();
    const dopo = el.querySelector('[data-testid="totale-mensile"]')!.textContent;
    expect(prima).toContain('€');
    expect(dopo).not.toBe(prima);
  });

  it('ripristina i valori di partenza', () => {
    const fixture = crea();
    const c = fixture.componentInstance;
    c.impostaIpotesi('aziende', 50);
    c.impostaPrezzo('vps-produzione', 99);
    c.ripristina();
    expect(c.ipotesi().aziende).toBe(IPOTESI_BASE.aziende);
    expect(c.prezzi()).toEqual({});
  });
});
