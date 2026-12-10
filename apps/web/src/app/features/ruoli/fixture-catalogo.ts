import { PermessoConcedibile, Ruolo } from './ruoli.service';

const p = (
  code: string,
  module: string,
  level: PermessoConcedibile['level'],
  extra: Partial<PermessoConcedibile> = {},
): PermessoConcedibile => ({
  code,
  module,
  level,
  label: `Etichetta ${code}`,
  implies: [],
  interfaceOnly: false,
  grantable: true,
  reason: null,
  ...extra,
});

/** Catalogo di prova: allegati (vedere ← modificare), un permesso solo menu, uno escluso dal piano e uno che chi agisce non ha. */
export const CATALOGO: PermessoConcedibile[] = [
  p('attachments:write', 'allegati', 'EDIT', { implies: ['attachments:read'] }),
  p('attachments:read', 'allegati', 'VIEW'),
  p('management:view', 'direzione', 'VIEW', { interfaceOnly: true }),
  p('assistant:use', 'assistente', 'EDIT', { grantable: false, reason: 'escluso dal piano' }),
  p('users:manage', 'utenti', 'MANAGE', { grantable: false, reason: 'non lo hai' }),
];

export const ruolo = (extra: Partial<Ruolo> & Pick<Ruolo, 'code' | 'kind'>): Ruolo => ({
  label: `Ruolo ${extra.code}`,
  customized: false,
  dataScope: 'all',
  version: 1,
  templateCode: null,
  templateVersion: null,
  permissions: [],
  userCount: 0,
  hierarchyLevel: 5,
  ...extra,
});
