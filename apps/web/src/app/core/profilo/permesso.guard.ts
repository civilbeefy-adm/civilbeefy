import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ProfiloService } from './profilo.service';

/** Blocca la rotta se l'utente non ha almeno uno dei permessi e riporta alla home. */
export function permissionGuard(...permissions: string[]): CanActivateFn {
  return async () => {
    const profile = inject(ProfiloService);
    const router = inject(Router);
    await profile.load();
    return permissions.some((p) => profile.hasPermission(p)) ? true : router.parseUrl('/');
  };
}
