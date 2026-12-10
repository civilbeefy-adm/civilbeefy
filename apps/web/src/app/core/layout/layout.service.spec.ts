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

  it('ignora un valore salvato non valido', () => {
    localStorage.setItem(LAYOUT_STORAGE_KEY, '{rotto');
    expect(new LayoutService().disposizione()).toBe('laterale');
  });
});
