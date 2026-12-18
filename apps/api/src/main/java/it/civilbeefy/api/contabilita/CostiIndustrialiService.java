package it.civilbeefy.api.contabilita;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Date;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import it.civilbeefy.api.condiviso.CalendariCantieri;
import it.civilbeefy.api.condiviso.CalendarioLavorativo;
import it.civilbeefy.api.condiviso.CostoNoleggio;
import it.civilbeefy.api.tenant.ContestoTenant;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Calcolo dei costi industriali di un cantiere (voce 1.17a, scheda {@code docs/moduli/contabilita.md}, ADR 0049).
 * Legge ore, persone, DDT, materiali, attrezzature e SAL con query proprie (stesso livello dominio: nessuna dipendenza
 * Java verso gli altri moduli, ADR 0023). Regole contro il doppio conteggio (§15.3 di Jorge.md):
 * <ol>
 *   <li>le ditte di subappalto e cottimo con almeno un SAL confermato sul cantiere contano per i SAL, non per le ore;</li>
 *   <li>i DDT compresi in un SAL confermato di fornitura e posa non contano nei materiali (sono già nel SAL).</li>
 * </ol>
 * I mezzi di proprietà costano ore × costo orario (ore attrezzature, 1.16c); i noleggi restano a canone; il gasolio
 * costa litri × prezzo dei carichi nelle cisterne (1.16d).
 */
@Service
public class CostiIndustrialiService {

    static final List<String> CATEGORIE = List.of("labour", "subcontract", "materials", "equipment", "other");
    private static final ZoneId FUSO = ZoneId.of("Europe/Rome");
    private static final BigDecimal CENTO = BigDecimal.valueOf(100);

    private final VerificheContabilita verifiche;
    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final CalendariCantieri calendari;

    public CostiIndustrialiService(VerificheContabilita verifiche, JdbcTemplate jdbc, Clock clock,
                                   CalendariCantieri calendari) {
        this.verifiche = verifiche;
        this.jdbc = jdbc;
        this.clock = clock;
        this.calendari = calendari;
    }

    @Transactional(readOnly = true)
    public CostiIndustrialiDto calcola(UUID siteId, LocalDate from, LocalDate to, String utente) {
        UUID tenantId = ContestoTenant.require();
        verifiche.cantiereVisibile(tenantId, siteId, utente);
        LocalDate oggi = LocalDate.now(clock.withZone(FUSO));
        Date dal = from == null ? null : Date.valueOf(from);
        Date al = to == null ? null : Date.valueOf(to);
        Map<String, List<CostiIndustrialiDto.Riga>> righe = new LinkedHashMap<>();
        CATEGORIE.forEach(c -> righe.put(c, new ArrayList<>()));
        List<String> avvisi = new ArrayList<>();
        List<String> note = new ArrayList<>();

        // Ditte pagate a SAL: un SAL confermato sul cantiere, in qualunque data.
        Set<String> ditteASal = new HashSet<>(jdbc.queryForList("""
                SELECT DISTINCT lower(btrim(company_name)) FROM subcontract_sals
                WHERE tenant_id = ? AND site_id = ? AND status = 'confirmed' AND deleted_at IS NULL
                """, String.class, tenantId, siteId));

        ore(tenantId, siteId, dal, al, ditteASal, righe, avvisi, note);
        sal(tenantId, siteId, dal, al, righe);
        materiali(tenantId, siteId, dal, al, righe, avvisi, note);
        attrezzature(tenantId, siteId, from, to, oggi, righe, avvisi);
        manuali(tenantId, siteId, dal, al, righe);

        List<CostiIndustrialiDto.Categoria> categorie = new ArrayList<>();
        BigDecimal totale = BigDecimal.ZERO;
        for (Map.Entry<String, List<CostiIndustrialiDto.Riga>> e : righe.entrySet()) {
            BigDecimal somma = e.getValue().stream().map(CostiIndustrialiDto.Riga::amount)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            categorie.add(new CostiIndustrialiDto.Categoria(e.getKey(), somma, e.getValue()));
            totale = totale.add(somma);
        }
        Map<String, Object> contratto = jdbc.queryForMap(
                "SELECT overhead_pct, profit_pct FROM sites WHERE id = ? AND tenant_id = ?", siteId, tenantId);
        BigDecimal sgPct = (BigDecimal) contratto.get("overhead_pct");
        BigDecimal uPct = (BigDecimal) contratto.get("profit_pct");
        BigDecimal sg = percentuale(totale, sgPct);
        BigDecimal utile = percentuale(totale.add(sg), uPct);
        return new CostiIndustrialiDto(siteId, from, to, categorie, euro(totale), sgPct, sg, uPct, utile,
                euro(totale.add(sg).add(utile)), avvisi, note, clock.instant());
    }

    private void ore(UUID tenantId, UUID siteId, Date dal, Date al, Set<String> ditteASal,
                     Map<String, List<CostiIndustrialiDto.Riga>> righe, List<String> avvisi, List<String> note) {
        List<String> senzaCosto = new ArrayList<>();
        Set<String> escluse = new java.util.TreeSet<>();
        jdbc.query("""
                SELECT w.id, w.kind, w.first_name, w.last_name, w.company_name, w.hourly_cost,
                       sum(coalesce(h.manager_hours, h.worker_hours, 0)) AS ore
                FROM work_hours h
                JOIN workers w ON w.id = h.worker_id AND w.tenant_id = h.tenant_id
                WHERE h.tenant_id = ? AND h.site_id = ? AND h.deleted_at IS NULL
                  AND (?::date IS NULL OR h.work_date >= ?) AND (?::date IS NULL OR h.work_date <= ?)
                GROUP BY w.id, w.kind, w.first_name, w.last_name, w.company_name, w.hourly_cost
                HAVING sum(coalesce(h.manager_hours, h.worker_hours, 0)) > 0
                ORDER BY w.last_name, w.first_name
                """, rs -> {
                    String nome = (rs.getString("first_name") + " " + rs.getString("last_name")).strip();
                    String ditta = rs.getString("company_name");
                    boolean ditteEsterne = !"company".equals(rs.getString("kind"));
                    String chiave = ditta == null || ditta.isBlank() ? nome : ditta.strip();
                    if (ditteEsterne && ditteASal.contains(chiave.toLowerCase(Locale.ITALIAN))) {
                        escluse.add(chiave);
                        return;
                    }
                    BigDecimal ore = rs.getBigDecimal("ore");
                    BigDecimal costo = rs.getBigDecimal("hourly_cost");
                    if (costo.signum() == 0) {
                        senzaCosto.add(nome);
                    }
                    String etichetta = ditteEsterne && ditta != null && !ditta.isBlank() ? ditta.strip() + " · " + nome
                            : nome;
                    righe.get(ditteEsterne ? "subcontract" : "labour").add(new CostiIndustrialiDto.Riga("hours",
                            rs.getObject("id", UUID.class), etichetta, null, ore, "h", costo,
                            euro(ore.multiply(costo))));
                }, tenantId, siteId, dal, dal, al, al);
        if (!senzaCosto.isEmpty()) {
            avvisi.add("Persone senza costo orario: " + String.join(", ", senzaCosto));
        }
        if (!escluse.isEmpty()) {
            note.add("Ore non contate perché la ditta è pagata a SAL: " + String.join(", ", escluse));
        }
    }

    private void sal(UUID tenantId, UUID siteId, Date dal, Date al,
                     Map<String, List<CostiIndustrialiDto.Riga>> righe) {
        jdbc.query("""
                SELECT id, company_name, number, sal_date, amount FROM subcontract_sals
                WHERE tenant_id = ? AND site_id = ? AND status = 'confirmed' AND deleted_at IS NULL
                  AND (?::date IS NULL OR sal_date >= ?) AND (?::date IS NULL OR sal_date <= ?)
                ORDER BY company_name, number
                """, rs -> {
                    righe.get("subcontract").add(new CostiIndustrialiDto.Riga("sal", rs.getObject("id", UUID.class),
                            rs.getString("company_name") + " · SAL n. " + rs.getInt("number"),
                            rs.getObject("sal_date", LocalDate.class), null, null, null,
                            euro(rs.getBigDecimal("amount"))));
                }, tenantId, siteId, dal, dal, al, al);
    }

    private void materiali(UUID tenantId, UUID siteId, Date dal, Date al,
                           Map<String, List<CostiIndustrialiDto.Riga>> righe, List<String> avvisi, List<String> note) {
        List<String> senzaCosto = new ArrayList<>();
        jdbc.query("""
                SELECT mat.id, mat.name, mat.unit, sum(m.quantity) AS quantita,
                       sum(m.quantity * coalesce(m.unit_price, mat.unit_cost, 0)) AS importo,
                       bool_or(coalesce(m.unit_price, mat.unit_cost) IS NULL) AS senza_costo
                FROM material_movements m
                JOIN materials mat ON mat.id = m.material_id AND mat.tenant_id = m.tenant_id
                JOIN delivery_notes d ON d.id = m.delivery_note_id AND d.tenant_id = m.tenant_id
                     AND d.status = 'confirmed' AND d.deleted_at IS NULL
                WHERE m.tenant_id = ? AND m.site_id = ? AND m.kind = 'in' AND m.deleted_at IS NULL
                  AND (?::date IS NULL OR m.movement_date >= ?) AND (?::date IS NULL OR m.movement_date <= ?)
                  AND NOT EXISTS (
                      SELECT 1 FROM subcontract_sal_delivery_notes x
                      JOIN subcontract_sals s ON s.id = x.sal_id AND s.tenant_id = x.tenant_id
                      WHERE x.tenant_id = m.tenant_id AND x.delivery_note_id = m.delivery_note_id
                        AND s.status = 'confirmed' AND s.supply_and_install AND s.deleted_at IS NULL)
                GROUP BY mat.id, mat.name, mat.unit
                ORDER BY mat.name
                """, rs -> {
                    BigDecimal quantita = rs.getBigDecimal("quantita");
                    BigDecimal importo = euro(rs.getBigDecimal("importo"));
                    if (rs.getBoolean("senza_costo")) {
                        senzaCosto.add(rs.getString("name"));
                    }
                    BigDecimal medio = quantita.signum() == 0 ? null
                            : rs.getBigDecimal("importo").divide(quantita, 4, RoundingMode.HALF_UP);
                    righe.get("materials").add(new CostiIndustrialiDto.Riga("ddt", rs.getObject("id", UUID.class),
                            rs.getString("name"), null, quantita, rs.getString("unit"), medio, importo));
                }, tenantId, siteId, dal, dal, al, al);
        if (!senzaCosto.isEmpty()) {
            avvisi.add("Materiali senza costo: " + String.join(", ", senzaCosto));
        }
        Integer inSal = jdbc.queryForObject("""
                SELECT count(DISTINCT x.delivery_note_id) FROM subcontract_sal_delivery_notes x
                JOIN subcontract_sals s ON s.id = x.sal_id AND s.tenant_id = x.tenant_id
                WHERE x.tenant_id = ? AND s.site_id = ? AND s.status = 'confirmed' AND s.supply_and_install
                  AND s.deleted_at IS NULL AND x.delivery_note_id IS NOT NULL
                """, Integer.class, tenantId, siteId);
        if (inSal != null && inSal > 0) {
            note.add(inSal == 1 ? "1 DDT è compreso in un SAL di fornitura e posa: conta nel subappalto"
                    : inSal + " DDT sono compresi in SAL di fornitura e posa: contano nel subappalto");
        }
    }

    private void attrezzature(UUID tenantId, UUID siteId, LocalDate from, LocalDate to, LocalDate oggi,
                              Map<String, List<CostiIndustrialiDto.Riga>> righe, List<String> avvisi) {
        List<String> senzaCosto = new ArrayList<>();
        CalendarioLavorativo calendario = calendari.perCantiere(tenantId, siteId);
        jdbc.query("""
                SELECT id, name, origin, rental_from, rental_to, returned_on, rental_rate, rental_rate_unit,
                       purchase_date, purchase_price
                FROM equipment
                WHERE tenant_id = ? AND site_id = ? AND origin IN ('rented', 'purchased') AND deleted_at IS NULL
                ORDER BY name
                """, rs -> {
                    String nome = rs.getString("name");
                    if ("rented".equals(rs.getString("origin"))) {
                        LocalDate inizio = rs.getObject("rental_from", LocalDate.class);
                        BigDecimal tariffa = rs.getBigDecimal("rental_rate");
                        if (inizio == null || tariffa == null) {
                            senzaCosto.add(nome);
                            return;
                        }
                        LocalDate restituito = rs.getObject("returned_on", LocalDate.class);
                        LocalDate termine = rs.getObject("rental_to", LocalDate.class);
                        // Come il maturato della pagina Noleggi: fino alla restituzione, alla fine prevista se è già
                        // passata, altrimenti fino a oggi; poi ritagliato sul periodo richiesto.
                        LocalDate fine = restituito != null ? restituito
                                : termine != null && termine.isBefore(oggi) ? termine : oggi;
                        LocalDate dal = from != null && from.isAfter(inizio) ? from : inizio;
                        LocalDate al = to != null && to.isBefore(fine) ? to : fine;
                        // A giorno lavorativo del calendario del cantiere, indipendente dalle ore (voce 1.16f).
                        int giorni = calendario.lavorativi(dal, al);
                        BigDecimal costo = CostoNoleggio.costo(tariffa, rs.getString("rental_rate_unit"), dal, al,
                                calendario);
                        if (costo.signum() == 0) {
                            return;
                        }
                        BigDecimal alGiorno = giorni == 0 ? null
                                : costo.divide(BigDecimal.valueOf(giorni), 2, RoundingMode.HALF_UP);
                        righe.get("equipment").add(new CostiIndustrialiDto.Riga("rental",
                                rs.getObject("id", UUID.class), nome, dal, BigDecimal.valueOf(giorni), "day",
                                alGiorno, euro(costo)));
                    } else {
                        LocalDate data = rs.getObject("purchase_date", LocalDate.class);
                        BigDecimal prezzo = rs.getBigDecimal("purchase_price");
                        if (prezzo == null) {
                            senzaCosto.add(nome);
                            return;
                        }
                        if (data != null && ((from != null && data.isBefore(from)) || (to != null && data.isAfter(to)))) {
                            return;
                        }
                        righe.get("equipment").add(new CostiIndustrialiDto.Riga("purchase",
                                rs.getObject("id", UUID.class), nome, data, null, null, null, euro(prezzo)));
                    }
                }, tenantId, siteId);
        if (!senzaCosto.isEmpty()) {
            avvisi.add("Attrezzature senza costo: " + String.join(", ", senzaCosto));
        }
        // Mezzi di proprietà: ore segnate (rapportino o registro, una riga per mezzo e giorno) × costo orario. Le ore
        // dei noleggi non costano: il noleggio è già a canone (voce 1.16c, decisione di Alex del 14/12/2026). Contano
        // solo le ore confermate dal capocantiere: una proposta del caposquadra no (voce 1.16g, decisione 20).
        Date dal = from == null ? null : Date.valueOf(from);
        Date al = to == null ? null : Date.valueOf(to);
        List<String> senzaCostoOrario = new ArrayList<>();
        jdbc.query("""
                SELECT e.id, e.name, e.hourly_cost, sum(h.approved_hours) AS ore
                FROM equipment_hours h
                JOIN equipment e ON e.id = h.equipment_id AND e.tenant_id = h.tenant_id
                WHERE h.tenant_id = ? AND h.site_id = ? AND h.deleted_at IS NULL AND h.approved_hours IS NOT NULL
                  AND e.origin = 'owned'
                  AND e.deleted_at IS NULL
                  AND (?::date IS NULL OR h.work_date >= ?) AND (?::date IS NULL OR h.work_date <= ?)
                GROUP BY e.id, e.name, e.hourly_cost
                ORDER BY e.name
                """, rs -> {
                    BigDecimal ore = rs.getBigDecimal("ore");
                    BigDecimal costo = rs.getBigDecimal("hourly_cost");
                    if (costo == null || costo.signum() == 0) {
                        senzaCostoOrario.add(rs.getString("name"));
                        costo = BigDecimal.ZERO;
                    }
                    righe.get("equipment").add(new CostiIndustrialiDto.Riga("hours", rs.getObject("id", UUID.class),
                            rs.getString("name"), null, ore, "h", costo, euro(ore.multiply(costo))));
                }, tenantId, siteId, dal, dal, al, al);
        if (!senzaCostoOrario.isEmpty()) {
            avvisi.add("Mezzi di proprietà con ore ma senza costo orario: " + String.join(", ", senzaCostoOrario));
        }
        // Gasolio: litri × prezzo dei carichi nelle cisterne del cantiere; i rifornimenti ai mezzi spostano gasolio
        // già pagato e non costano di nuovo (voce 1.16d).
        int[] senzaPrezzo = { 0 };
        jdbc.query("""
                SELECT m.id, t.name, m.movement_date, m.liters, m.unit_price
                FROM fuel_movements m
                JOIN fuel_tanks t ON t.id = m.tank_id AND t.tenant_id = m.tenant_id
                WHERE m.tenant_id = ? AND m.site_id = ? AND m.kind = 'load' AND m.deleted_at IS NULL
                  AND (?::date IS NULL OR m.movement_date >= ?) AND (?::date IS NULL OR m.movement_date <= ?)
                ORDER BY m.movement_date, t.name
                """, rs -> {
                    BigDecimal prezzo = rs.getBigDecimal("unit_price");
                    if (prezzo == null) {
                        senzaPrezzo[0]++;
                        return;
                    }
                    BigDecimal litri = rs.getBigDecimal("liters");
                    righe.get("equipment").add(new CostiIndustrialiDto.Riga("fuel", rs.getObject("id", UUID.class),
                            "Gasolio · " + rs.getString("name"), rs.getObject("movement_date", LocalDate.class),
                            litri, "l", prezzo, euro(litri.multiply(prezzo))));
                }, tenantId, siteId, dal, dal, al, al);
        if (senzaPrezzo[0] > 0) {
            avvisi.add(senzaPrezzo[0] == 1 ? "1 carico di gasolio senza prezzo"
                    : senzaPrezzo[0] + " carichi di gasolio senza prezzo");
        }
    }

    private void manuali(UUID tenantId, UUID siteId, Date dal, Date al,
                         Map<String, List<CostiIndustrialiDto.Riga>> righe) {
        jdbc.query("""
                SELECT id, category, description, cost_date, amount FROM site_costs
                WHERE tenant_id = ? AND site_id = ? AND deleted_at IS NULL
                  AND (?::date IS NULL OR cost_date >= ?) AND (?::date IS NULL OR cost_date <= ?)
                ORDER BY cost_date, description
                """, rs -> {
                    righe.get(rs.getString("category")).add(new CostiIndustrialiDto.Riga("manual",
                            rs.getObject("id", UUID.class), rs.getString("description"),
                            rs.getObject("cost_date", LocalDate.class), null, null, null,
                            euro(rs.getBigDecimal("amount"))));
                }, tenantId, siteId, dal, dal, al, al);
    }

    private static BigDecimal percentuale(BigDecimal base, BigDecimal pct) {
        return pct == null ? BigDecimal.ZERO.setScale(2) : euro(base.multiply(pct).divide(CENTO, 6, RoundingMode.HALF_UP));
    }

    private static BigDecimal euro(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP);
    }
}
