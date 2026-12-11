import { describe, expect, it } from 'vitest';
import { RigaCantiere, ordina } from './cantieri.ordine';
import { Cantiere } from './cantieri.service';

const riga = (
  id: string,
  name: string,
  code = '',
  progress = 0,
  amount = 0,
  g: RigaCantiere['esito']['complessivo'] = 'ok',
): RigaCantiere => ({
  c: { id, name, code, progress, amount } as unknown as Cantiere,
  esito: { complessivo: g },
});

const nomi = (r: { c: Cantiere }[]) => r.map((x) => x.c.name);

describe('ordina', () => {
  const righe = [
    riga('1', 'Ponte', 'B-2', 40, 500, 'attenzione'),
    riga('2', 'Argine', '', 10, 900, 'critico'),
    riga('3', 'scuola', 'A-10', 90, 100, 'ok'),
    riga('4', 'Cantina', 'A-9', 90, 100, 'chiuso'),
  ];

  it('per nome, senza distinguere le maiuscole, in entrambe le direzioni', () => {
    expect(nomi(ordina(righe, 'nome', 'asc'))).toEqual(['Argine', 'Cantina', 'Ponte', 'scuola']);
    expect(nomi(ordina(righe, 'nome', 'desc'))).toEqual(['scuola', 'Ponte', 'Cantina', 'Argine']);
  });

  it('per codice con i numeri in ordine naturale e i senza codice sempre in fondo', () => {
    expect(nomi(ordina(righe, 'codice', 'asc'))).toEqual(['Cantina', 'scuola', 'Ponte', 'Argine']);
    expect(nomi(ordina(righe, 'codice', 'desc'))).toEqual(['Ponte', 'scuola', 'Cantina', 'Argine']);
  });

  it('per semaforo dai più critici, per importo e avanzamento con il nome a parità', () => {
    expect(nomi(ordina(righe, 'gravita', 'asc'))).toEqual(['Argine', 'Ponte', 'scuola', 'Cantina']);
    expect(nomi(ordina(righe, 'importo', 'desc'))).toEqual([
      'Argine',
      'Ponte',
      'Cantina',
      'scuola',
    ]);
    expect(nomi(ordina(righe, 'avanzamento', 'asc'))).toEqual([
      'Argine',
      'Ponte',
      'Cantina',
      'scuola',
    ]);
  });

  it('non modifica l’elenco di partenza', () => {
    const copia = [...righe];
    ordina(righe, 'nome', 'asc');
    expect(righe).toEqual(copia);
  });
});
