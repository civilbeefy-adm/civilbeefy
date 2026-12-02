import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { API_URL } from '../../core/api/api-url';
import { AndroidRelease, DesktopDownloadPage, WindowsRelease } from './desktop-download.page';

const windows: WindowsRelease = {
  version: '0.1.0',
  commit: 'abc',
  date: '2026-11-23T10:00:00Z',
  setup: {
    file: 'civilbeefy-setup.exe',
    size: 5_242_880,
    sha256: 'aa'.repeat(32),
    url: 'https://s3.example/releases/windows/abc/civilbeefy-setup.exe?firma=x',
  },
  msi: {
    file: 'civilbeefy.msi',
    size: 6_291_456,
    sha256: 'bb'.repeat(32),
    url: 'https://s3.example/releases/windows/abc/civilbeefy.msi?firma=x',
  },
};

const android: AndroidRelease = {
  version: '0.1.0',
  commit: 'abc',
  date: '2026-11-23T10:00:00Z',
  file: 'civilbeefy.apk',
  size: 7_340_032,
  sha256: 'cc'.repeat(32),
  url: 'https://s3.example/releases/android/abc/civilbeefy.apk?firma=x',
};

const json = (corpo: unknown) => new Response(JSON.stringify(corpo));
const assente = () => new Response('', { status: 404 });

/** Le due API rispondono in modo indipendente: una Response si legge una volta sola, quindi si crea a ogni richiesta. */
function api(windowsRisposta: () => Response, androidRisposta: () => Response) {
  return vi.fn(async (url: string) =>
    url.endsWith('/releases/android') ? androidRisposta() : windowsRisposta(),
  );
}

async function crea(fetchMock: ReturnType<typeof api>) {
  vi.stubGlobal('fetch', fetchMock);
  TestBed.configureTestingModule({
    imports: [DesktopDownloadPage],
    providers: [provideRouter([]), { provide: API_URL, useValue: 'https://api.example/api' }],
  });
  const fixture = TestBed.createComponent(DesktopDownloadPage);
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  return fixture;
}

describe('DesktopDownloadPage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("offre l'installer, il pacchetto MSI, l'APK e l'indirizzo del server da inserire", async () => {
    const fixture = await crea(
      api(
        () => json(windows),
        () => json(android),
      ),
    );
    const page = fixture.nativeElement as HTMLElement;

    expect(page.querySelector('[data-testid=download-setup]')).not.toBeNull();
    expect(page.querySelector('[data-testid=download-msi]')?.textContent).toContain(
      'civilbeefy.msi',
    );
    expect(page.querySelector('[data-testid=download-apk]')).not.toBeNull();
    expect(page.querySelector('[data-testid=windows-not-available]')).toBeNull();
    expect(page.querySelector('[data-testid=android-not-available]')).toBeNull();
    expect(page.querySelector('[data-testid=server-url]')?.textContent).toBe(
      new URL('.', document.baseURI).href.replace(/\/$/, ''),
    );
    expect(page.textContent).toContain('5 MB');
    expect(page.textContent).toContain('7 MB');
    expect(page.textContent).toContain('aa'.repeat(32));
    expect(page.textContent).toContain('cc'.repeat(32));
  });

  it("senza APK pubblicato offre comunque Windows e spiega che l'app Android non c'è", async () => {
    const fixture = await crea(api(() => json(windows), assente));
    const page = fixture.nativeElement as HTMLElement;

    expect(page.querySelector('[data-testid=download-setup]')).not.toBeNull();
    expect(page.querySelector('[data-testid=download-apk]')).toBeNull();
    expect(page.querySelector('[data-testid=android-not-available]')).not.toBeNull();
  });

  it("senza installer Windows offre l'APK e spiega che l'app Windows non c'è", async () => {
    const fixture = await crea(api(assente, () => json(android)));
    const page = fixture.nativeElement as HTMLElement;

    expect(page.querySelector('[data-testid=download-apk]')).not.toBeNull();
    expect(page.querySelector('[data-testid=download-setup]')).toBeNull();
    expect(page.querySelector('[data-testid=windows-not-available]')).not.toBeNull();
  });

  it('senza nessun pacchetto pubblicato spiega che il download non è disponibile', async () => {
    const fixture = await crea(api(assente, assente));
    const page = fixture.nativeElement as HTMLElement;

    expect(page.querySelector('[data-testid=not-available]')).not.toBeNull();
    expect(page.querySelector('[data-testid=download-setup]')).toBeNull();
  });

  it('ignora una risposta che non è un elenco di pacchetti (es. la pagina della SPA)', async () => {
    const fixture = await crea(
      api(
        () => new Response('<!doctype html>'),
        () => new Response('<!doctype html>'),
      ),
    );
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[data-testid=not-available]'),
    ).not.toBeNull();
  });

  it.each([
    ['apk', android.url],
    ['setup', windows.setup.url],
    ['msi', windows.msi.url],
  ] as const)(
    'al clic su «%s» chiede un URL firmato nuovo e avvia il download',
    async (pacchetto, url) => {
      const fetchMock = api(
        () => json(windows),
        () => json(android),
      );
      const assign = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
      const fixture = await crea(fetchMock);
      fetchMock.mockClear();

      await fixture.componentInstance.download(pacchetto);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(assign).toHaveBeenCalledWith(url);
    },
  );
});
