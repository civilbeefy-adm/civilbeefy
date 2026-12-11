import { Routes } from '@angular/router';
import { featureGuard } from '../abilitazioni/funzionalita.guard';
import { permissionGuard } from '../profilo/permesso.guard';
import { MENU, VoceMenu } from './menu.config';

/**
 * Rotte delle voci segnaposto, generate dalla definizione del menu: stessa pagina «In arrivo»,
 * con le guardie dei permessi e delle funzionalità (anche quelle ereditate dal gruppo).
 */
export function rotteSegnaposto(
  voci: readonly VoceMenu[] = MENU,
  permessi: string[] = [],
  funzionalita: string[] = [],
): Routes {
  return voci.flatMap((v): Routes => {
    const p = v.permesso ? [...permessi, v.permesso] : permessi;
    const f = v.funzionalita ? [...funzionalita, v.funzionalita] : funzionalita;
    if (v.figli) {
      return rotteSegnaposto(v.figli, p, f);
    }
    if (!v.segnaposto || !v.rotta) {
      return [];
    }
    return [
      {
        path: v.rotta.slice(1),
        canActivate: [...p.map((x) => permissionGuard(x)), ...f.map((x) => featureGuard(x))],
        data: { titolo: v.etichetta },
        loadComponent: () =>
          import('../../features/in-arrivo/in-arrivo.page').then((m) => m.InArrivoPage),
      },
    ];
  });
}
