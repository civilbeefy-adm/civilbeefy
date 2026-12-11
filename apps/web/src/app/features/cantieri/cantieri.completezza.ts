import { Cantiere, DatiCantiere } from './cantieri.service';

/** Dati con cui si apre un cantiere: il nome basta, il resto si completa dalla scheda. */
export function datiNuovoCantiere(nome: string): DatiCantiere {
  return {
    code: '',
    name: nome.trim(),
    client: null,
    cig: null,
    cup: null,
    address: null,
    amount: 0,
    bidCost: 0,
    deliveryDate: null,
    endDate: null,
    status: 'running',
    progress: 0,
    managerId: null,
    costsManual: 0,
    invoicedManual: 0,
    collectedManual: 0,
    thresholds: {},
  };
}

type Parziale = Pick<Cantiere, 'client' | 'address' | 'amount' | 'deliveryDate' | 'endDate'>;

/** Dati utili che mancano ancora a un cantiere appena aperto (per il richiamo all'utente). */
export function datiMancanti(c: Parziale): string[] {
  const mancanti: string[] = [];
  if (!c.client?.trim()) mancanti.push('committente');
  if (!c.address?.trim()) mancanti.push('indirizzo');
  if (!(Number(c.amount) > 0)) mancanti.push('importo contrattuale');
  if (!c.deliveryDate) mancanti.push('data di consegna');
  if (!c.endDate) mancanti.push('fine prevista');
  return mancanti;
}
