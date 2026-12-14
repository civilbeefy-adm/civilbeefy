import { LAYOUT_STORAGE_KEY, LayoutService } from './layout.service';

describe('LayoutService', () => {
  beforeEach(() => localStorage.removeItem(LAYOUT_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(LAYOUT_STORAGE_KEY));

  it('parte con il menu laterale esteso', () => {
    const s = new LayoutService();
    expect(s.disposizione()).toBe('laterale');
    expect(s.ridotto()).toBe(false);
  });

  it('ricorda disposizione e riduzione', () => {
    const s = new LayoutService();
    s.scegli('superiore');
    s.alternaRiduzione();
    const riletto = new LayoutService();
    expect(riletto.disposizione()).toBe('superiore');
    expect(riletto.ridotto()).toBe(true);
  });

  it('ricorda il pannello nei tre stati', () => {
    const s = new LayoutService();
    s.scegli('pannello');
    expect(s.statoPannello()).toBe('aperto');
    s.impostaPannello('ridotto');
    expect(s.statoPannello()).toBe('ridotto');
    s.impostaPannello('chiuso');
    expect(new LayoutService().statoPannello()).toBe('chiuso');
    s.impostaPannello('aperto');
    expect(new LayoutService().disposizione()).toBe('pannello');
    expect(new LayoutService().statoPannello()).toBe('aperto');
  });

  it('riapre dallo stato di prima: chiuso poi aperto ricorda se era ridotto', () => {
    const s = new LayoutService();
    s.impostaPannello('ridotto');
    s.impostaPannello('chiuso');
    expect(s.ridotto()).toBe(true);
  });

  it('ignora un valore salvato non valido', () => {
    localStorage.setItem(LAYOUT_STORAGE_KEY, '{rotto');
    expect(new LayoutService().disposizione()).toBe('laterale');
  });
});
