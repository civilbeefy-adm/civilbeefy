import { describe, expect, it } from 'vitest';
import { escapaHtml, htmlWbs, nomeFile } from './gantt.esporta';
import { RigaWbs } from './gantt.controllo';

describe('gantt.esporta', () => {
  it('escapa il testo e costruisce un nome di file sicuro', () => {
    expect(escapaHtml('<b>"a" & \'b\'</b>')).toBe(
      '&lt;b&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/b&gt;',
    );
    expect(nomeFile('Gantt', "C-01 · Ponte sull'Adige", 'WBS')).toBe(
      'gantt-c-01-ponte-sull-adige-wbs',
    );
    expect(nomeFile('···')).toBe('gantt');
  });

  it('la WBS stampabile non lascia passare HTML nei nomi', () => {
    const riga: RigaWbs = {
      attivita: {
        id: 'a',
        siteId: 's',
        parentId: null,
        name: '<img src=x onerror=alert(1)>',
        startDate: '2026-03-02',
        endDate: '2026-03-06',
        progress: 40,
        milestone: false,
        color: null,
        assignee: 'Rossi & C.',
        links: [],
        notes: null,
        version: 0,
        sortOrder: 0,
      },
      codice: '1',
      livello: 0,
      eGruppo: false,
      giorniLavorativi: 5,
    };
    const html = htmlWbs('WBS <C-01>', [riga]);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('02/03/2026');
    expect(html).toContain('Rossi &amp; C.');
    expect(html).toContain('<title>WBS &lt;C-01&gt;</title>');
  });
});
