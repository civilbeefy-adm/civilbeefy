import { idEsito, linkMappa } from './compiti.service';

describe('lista da fare', () => {
  it('fa il link alla mappa solo con la posizione', () => {
    expect(linkMappa({ latitude: null, longitude: null })).toBeNull();
    expect(linkMappa({ latitude: 45.5, longitude: 9.25 })).toContain('mlat=45.5&mlon=9.25');
  });

  it("dà lo stesso id all'esito della stessa persona sullo stesso compito", async () => {
    const a = await idEsito('t1', 'w1');
    expect(await idEsito('t1', 'w1')).toBe(a);
    expect(await idEsito('t1', 'w2')).not.toBe(a);
  });
});
