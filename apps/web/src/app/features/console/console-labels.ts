import { ROLE_LABELS } from '../../core/profilo/profilo.service';

export const STATUS_LABELS: Record<string, string> = {
  active: 'Attiva',
  suspended: 'Sospesa',
  expired: 'Scaduta',
  archived: 'Archiviata',
};

export const FEATURE_LABELS: Record<string, string> = {
  aiAssistant: 'Assistente AI',
};

export const ACTION_LABELS: Record<string, string> = {
  'tenant.create': 'Azienda creata',
  'tenant.update': 'Dati aggiornati',
  'tenant.suspend': 'Azienda sospesa',
  'tenant.activate': 'Azienda riattivata',
  'tenant.archive': 'Azienda archiviata',
  'profile.update': 'Anagrafica aggiornata',
  'contact.save': 'Referente salvato',
  'contact.delete': 'Referente eliminato',
  'license.update': 'Licenza aggiornata',
  'user.create': 'Utente creato',
  'user.enable': 'Utente riattivato',
  'user.disable': 'Utente disattivato',
  'user.role': 'Ruolo cambiato',
  'user.password-reset': 'Nuova password provvisoria',
  'role.save': 'Ruolo salvato',
  'role.delete': 'Ruolo eliminato',
  'role.assign': 'Ruolo assegnato',
  'role.unassign': 'Ruolo tolto',
  'role.emergency-owner': 'Rimedio di emergenza: ruolo di sistema',
  'roles.backfill': 'Ruoli allineati al database',
  'roles.reconcile': 'Modelli di ruolo riconciliati',
  'pricing.create': 'Condizione economica registrata',
  'due.create': 'Scadenza creata',
  'due.generate': 'Scadenza generata',
  'due.update': 'Scadenza corretta',
  'receipt.create': 'Incasso registrato',
  'receipt.reverse': 'Incasso stornato',
  'billing.update': 'Soglia di sospensione cambiata',
};

/** Stati calcolati di una scadenza (voce 1.5). */
export const DUE_STATE_LABELS: Record<string, string> = {
  free: 'Gratuita',
  to_collect: 'Da incassare',
  partial: 'Parziale',
  paid: 'Incassata',
  overdue: 'In ritardo',
  cancelled: 'Annullata',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  transfer: 'Bonifico',
  card: 'Carta',
  cash: 'Contanti',
  other: 'Altro',
};

/** Mese di competenza (`yyyy-MM` o `yyyy-MM-dd`) come «novembre 2026». */
export function monthLabel(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
}

/**
 * Etichetta di un ruolo: quella dei ruoli base; per un ruolo personalizzato `<sigla>.<nome>` il solo
 * nome breve (la sigla è quella dell'azienda che si sta guardando).
 */
export function roleLabel(role: string | null): string {
  if (!role) {
    return '—';
  }
  if (ROLE_LABELS[role]) {
    return ROLE_LABELS[role];
  }
  const dot = role.indexOf('.');
  return dot >= 0 ? role.slice(dot + 1) : role;
}

/** Ruoli d'account: un utente ne ha al più uno, più al più uno di sito (ruoli specifici di un verticale). */
export const ACCOUNT_ROLES: readonly string[] = ['admin', 'operator', 'viewer'];
/** Ruoli di sito: vuoti nella base, i ruoli di un verticale (con `Ruolo.isDiAccount()` false nel backend) si elencano qui. */
export const SITE_ROLES: readonly string[] = [];

export function rolesLabel(roles: readonly string[] | null | undefined): string {
  return roles && roles.length ? roles.map(roleLabel).join(' + ') : '—';
}

function roleGroup(role: string): 'account' | 'site' | 'custom' {
  return ACCOUNT_ROLES.includes(role) ? 'account' : SITE_ROLES.includes(role) ? 'site' : 'custom';
}

/**
 * Dopo aver scelto un ruolo toglie dagli altri quello dello stesso gruppo (account o sito).
 * I ruoli personalizzati non sono esclusivi: se ne possono avere quanti si vuole.
 */
export function normalizeRoles(selected: readonly string[], previous: readonly string[]): string[] {
  const added = selected.filter((r) => !previous.includes(r));
  const result = [...selected.filter((r) => previous.includes(r)), ...added];
  for (const role of added) {
    const group = roleGroup(role);
    if (group === 'custom') {
      continue;
    }
    for (let i = result.length - 1; i >= 0; i--) {
      if (result[i] !== role && roleGroup(result[i]) === group) {
        result.splice(i, 1);
      }
    }
  }
  return result;
}

/** Sigla da un nome: minuscole, cifre e trattini (es. "Rossi S.r.l." → "rossi-srl"). */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** Data della scadenza (fine giornata, ora locale) come istante ISO, o null. */
export function endOfDayIso(date: Date | null): string | null {
  if (!date) {
    return null;
  }
  const end = new Date(date);
  end.setHours(23, 59, 59, 0);
  return end.toISOString();
}

/** Giorno `yyyy-MM-dd` come «5 nov 2026», senza scarti di fuso. */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
