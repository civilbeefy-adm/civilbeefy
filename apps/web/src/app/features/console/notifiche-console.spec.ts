import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CONSOLE_BASE } from './console-base';
import { ConsoleApiService, NotificaConsole } from './console-api.service';
import { NotificheConsoleComponent } from './notifiche-console.component';

const notifica: NotificaConsole = {
  id: 'n1',
  tenantId: 't1',
  tenantName: 'Rossi S.r.l.',
  type: 'profile.updated-by-owner',
  actorName: 'Paola Proprietaria',
  changes: [{ field: 'city', from: 'Milano', to: 'Torino' }],
  createdAt: '2026-12-10T10:00:00Z',
  readAt: null,
};

describe('Notifiche della console', () => {
  const lette: string[] = [];
  const api = {
    notifications: () => Promise.resolve({ unread: 1, items: [notifica] }),
    markNotificationRead: (id: string) => {
      lette.push(id);
      return Promise.resolve();
    },
    markAllNotificationsRead: () => Promise.resolve(),
  };

  beforeEach(() => {
    lette.length = 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'console/aziende/:id', children: [] }]),
        { provide: ConsoleApiService, useValue: api },
        { provide: CONSOLE_BASE, useValue: '/console' },
      ],
    });
  });

  it('conta le non lette e traduce i campi con le etichette italiane', async () => {
    const fixture = TestBed.createComponent(NotificheConsoleComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.nonLette()).toBe(1);
    expect(fixture.componentInstance.etichetta('city')).toBe('Città');
    expect(fixture.componentInstance.etichetta('vatNumber')).toBe('Partita IVA');
    fixture.destroy();
  });

  it('aprire una notifica la segna come letta', async () => {
    const fixture = TestBed.createComponent(NotificheConsoleComponent);
    await fixture.whenStable();
    await fixture.componentInstance.apri(notifica);
    expect(lette).toEqual(['n1']);
    fixture.destroy();
  });
});
