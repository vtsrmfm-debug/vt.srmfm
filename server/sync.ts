import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import {
  clearSyncDeletion,
  db,
  getAllCustomFieldDefinitions,
  getAllSettings,
  getCustomFieldsMapForAllVehicles,
  getRepairInterventions,
  getRepairQuotes,
  getSyncMeta,
  parseRecipientConfig,
  replaceVehicleCustomFields,
  setSyncMeta,
  updateSettings,
  type CustomFieldType,
  type RepairQuoteDTO,
  type RepairRecipientConfig,
  type RepairRequestRow,
  type RepairStatusCode,
  type VehicleCustomFieldDTO,
  type VehicleRow,
} from './db.ts';
import { broadcastEvent, evaluateReminders } from './scheduler.ts';
import { getCasablancaNow } from './utils.ts';

export interface SyncVehiclePayload {
  syncUid: string;
  matricule: string;
  marqueModele: string;
  proprietaire: string;
  affectation: string;
  conducteur: string;
  telephone: string;
  derniereVisite: string;
  prochaineVisite: string;
  updatedDatesAt: string;
  lastRelanceDate: string;
  notes: string;
  customFieldValues: Record<string, string>;
  customFieldMeta: Record<
    string,
    {
      fieldName: string;
      fieldType: CustomFieldType;
      options: string[];
      sortOrder: number;
    }
  >;
  isDeleted: boolean;
  localCreatedAt: string;
  localUpdatedAt: string;
}

export interface SyncCustomFieldPayload {
  fieldKey: string;
  fieldName: string;
  fieldType: CustomFieldType;
  options: string[];
  sortOrder: number;
  isDeleted: boolean;
  localUpdatedAt: string;
}

export interface SyncRepairRequestPayload {
  syncUid: string;
  requestNumber: string;
  vehicleSyncUid: string;
  matricule: string;
  marqueModele: string;
  proprietaire: string;
  affectation: string;
  conducteur: string;
  telephone: string;
  natureIntervention: string;
  tireReference: string;
  kilometrage: number;
  prestataire: string;
  notes: string;
  status: string;
  outlookOpenedAt: string;
  outlookSentConfirmed: number;
  outlookSentAt: string;
  reminderCount: number;
  lastReminderSentAt: string;
  bcReceived: number;
  bcReceivedAt: string;
  avisEstablishedAt: string;
  avisSentAt: string;
  otReceived: number;
  otReceivedAt: string;
  whatsappPreparedAt: string;
  whatsappSentConfirmed: number;
  whatsappSentAt: string;
  closedAt: string;
  interventions: Array<{
    prestation: string;
    quantite: string;
    sortOrder: number;
  }>;
  quotes: Array<{
    quoteNumber: number;
    prestataire: string;
    adresse: string;
    numeroSntl: string;
    amounts: Array<number | null>;
  }>;
  isDeleted: boolean;
  localCreatedAt: string;
  localUpdatedAt: string;
}

export interface SyncSettingsPayload {
  timezone: string;
  defaultCountryCode: string;
  soundEnabled: string;
  autoBackupEnabled: string;
  companyName: string;
  updatedBadgeDays: string;
  repairReminderTime: string;
  repairStorageSubfolder: string;
  appPublicUrl: string;
  chaabiRecipients: RepairRecipientConfig;
  wafaRecipients: RepairRecipientConfig;
  mrougeRecipients: RepairRecipientConfig;
  localUpdatedAt: string;
}

export interface SyncSnapshot {
  vehicles: SyncVehiclePayload[];
  customFields: SyncCustomFieldPayload[];
  repairRequests: SyncRepairRequestPayload[];
  settings: SyncSettingsPayload;
  deletions: {
    vehicles: Array<{ syncUid: string; deletedAt: string }>;
    customFields: Array<{ syncUid: string; deletedAt: string }>;
    repairRequests: Array<{ syncUid: string; deletedAt: string }>;
  };
}

function normalizeVehicleSyncUid(v: VehicleRow): string {
  if (v.sync_uid && v.sync_uid.trim()) return v.sync_uid.trim();
  const generated = crypto.randomUUID();
  db.prepare('UPDATE vehicles SET sync_uid = ? WHERE id = ?').run(generated, v.id);
  return generated;
}

function normalizeRepairSyncUid(r: RepairRequestRow): string {
  if (r.sync_uid && r.sync_uid.trim()) return r.sync_uid.trim();
  const generated = crypto.randomUUID();
  db.prepare('UPDATE repair_requests SET sync_uid = ? WHERE id = ?').run(generated, r.id);
  return generated;
}

export function getSyncSnapshot(): SyncSnapshot {
  const vehicleRows = db
    .prepare('SELECT * FROM vehicles ORDER BY id ASC')
    .all() as VehicleRow[];
  const customFieldsMap = getCustomFieldsMapForAllVehicles();
  const vehicleSyncById = new Map<number, string>();
  const vehicleSyncByMatricule = new Map<string, string>();

  const vehicles: SyncVehiclePayload[] = vehicleRows.map((v) => {
    const syncUid = normalizeVehicleSyncUid(v);
    vehicleSyncById.set(v.id, syncUid);
    vehicleSyncByMatricule.set(v.matricule.toUpperCase(), syncUid);

    const fields = customFieldsMap.get(v.id) ?? [];
    const customFieldValues: Record<string, string> = {};
    const customFieldMeta: SyncVehiclePayload['customFieldMeta'] = {};

    for (const f of fields.slice(0, 50)) {
      customFieldValues[f.field_key] = String(f.field_value ?? '');
      customFieldMeta[f.field_key] = {
        fieldName: f.field_name,
        fieldType: f.field_type,
        options: Array.isArray(f.options) ? f.options.slice(0, 30) : [],
        sortOrder: Number(f.sort_order ?? 0),
      };
    }

    return {
      syncUid,
      matricule: v.matricule,
      marqueModele: v.marque_modele,
      proprietaire: v.proprietaire || '',
      affectation: v.affectation || '',
      conducteur: v.conducteur,
      telephone: v.telephone,
      derniereVisite: v.derniere_visite,
      prochaineVisite: v.prochaine_visite,
      updatedDatesAt: v.updated_dates_at || '',
      lastRelanceDate: v.last_relance_date || '',
      notes: v.notes || '',
      customFieldValues,
      customFieldMeta,
      isDeleted: false,
      localCreatedAt: v.created_at,
      localUpdatedAt: v.updated_at,
    };
  });

  const defRows = db
    .prepare('SELECT * FROM custom_field_definitions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all() as Array<{
    field_key: string;
    field_name: string;
    field_type: CustomFieldType;
    options_json: string;
    sort_order: number;
    updated_at: string;
  }>;

  const customFields: SyncCustomFieldPayload[] = defRows.map((d) => {
    let options: string[] = [];
    try {
      const parsed = JSON.parse(d.options_json);
      if (Array.isArray(parsed)) {
        options = parsed.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 30);
      }
    } catch {
      options = [];
    }
    return {
      fieldKey: d.field_key,
      fieldName: d.field_name,
      fieldType: d.field_type,
      options,
      sortOrder: Number(d.sort_order ?? 0),
      isDeleted: false,
      localUpdatedAt: d.updated_at,
    };
  });

  const repairRows = db
    .prepare('SELECT * FROM repair_requests ORDER BY id ASC')
    .all() as RepairRequestRow[];

  const repairRequests: SyncRepairRequestPayload[] = repairRows.map((r) => {
    const syncUid = normalizeRepairSyncUid(r);
    const vehicleSyncUid =
      (r.vehicle_id ? vehicleSyncById.get(r.vehicle_id) : undefined) ||
      vehicleSyncByMatricule.get(r.matricule.toUpperCase()) ||
      '';

    const interventions = getRepairInterventions(r.id)
      .slice(0, 30)
      .map((it, idx) => ({
        prestation: it.prestation,
        quantite: it.quantite,
        sortOrder: Number(it.sort_order ?? idx),
      }));

    const quoteDtos: RepairQuoteDTO[] = getRepairQuotes(r.id);
    const quotes = quoteDtos.slice(0, 3).map((q) => ({
      quoteNumber: q.quote_number,
      prestataire: q.prestataire || '',
      adresse: q.adresse || '',
      numeroSntl: q.numero_sntl || '',
      amounts: q.items.slice(0, 30).map((it) => it.montant),
    }));

    return {
      syncUid,
      requestNumber: r.request_number,
      vehicleSyncUid,
      matricule: r.matricule,
      marqueModele: r.marque_modele,
      proprietaire: r.proprietaire || '',
      affectation: r.affectation || '',
      conducteur: r.conducteur,
      telephone: r.telephone,
      natureIntervention: r.nature_intervention,
      tireReference: r.tire_reference || '',
      kilometrage: Number(r.kilometrage ?? 0),
      prestataire: r.prestataire || '',
      notes: r.notes || '',
      status: r.status,
      outlookOpenedAt: r.outlook_opened_at || '',
      outlookSentConfirmed: Number(r.outlook_sent_confirmed ?? 0),
      outlookSentAt: r.outlook_sent_at || '',
      reminderCount: Number(r.reminder_count ?? 0),
      lastReminderSentAt: r.last_reminder_sent_at || '',
      bcReceived: Number(r.bc_received ?? 0),
      bcReceivedAt: r.bc_received_at || '',
      avisEstablishedAt: r.avis_established_at || '',
      avisSentAt: r.avis_sent_at || '',
      otReceived: Number(r.ot_received ?? 0),
      otReceivedAt: r.ot_received_at || '',
      whatsappPreparedAt: r.whatsapp_prepared_at || '',
      whatsappSentConfirmed: Number(r.whatsapp_sent_confirmed ?? 0),
      whatsappSentAt: r.whatsapp_sent_at || '',
      closedAt: r.closed_at || '',
      interventions,
      quotes,
      isDeleted: false,
      localCreatedAt: r.created_at,
      localUpdatedAt: r.updated_at,
    };
  });

  const rawSettings = getAllSettings();
  const settingsUpdatedAt = getSyncMeta('settings_updated_at') || '';
  const settings: SyncSettingsPayload = {
    timezone: rawSettings.timezone || 'Africa/Casablanca',
    defaultCountryCode: rawSettings.default_country_code || '212',
    soundEnabled: rawSettings.sound_enabled || 'true',
    autoBackupEnabled: rawSettings.auto_backup_enabled || 'true',
    companyName: rawSettings.company_name || 'Parc Automobile',
    updatedBadgeDays: rawSettings.updated_badge_days || '7',
    repairReminderTime: rawSettings.repair_reminder_time || '10:30',
    repairStorageSubfolder: rawSettings.repair_storage_subfolder || 'bons-commande',
    appPublicUrl: rawSettings.app_public_url || '',
    chaabiRecipients: parseRecipientConfig(
      rawSettings.chaabi_recipients_json,
      rawSettings.chaabi_lld_emails
    ),
    wafaRecipients: parseRecipientConfig(
      rawSettings.wafa_recipients_json,
      rawSettings.wafa_lld_emails
    ),
    mrougeRecipients: parseRecipientConfig(rawSettings.mrouge_recipients_json),
    localUpdatedAt: settingsUpdatedAt,
  };

  const deletionRows = db
    .prepare('SELECT entity_type, sync_uid, deleted_at FROM sync_deletions')
    .all() as Array<{ entity_type: string; sync_uid: string; deleted_at: string }>;

  return {
    vehicles,
    customFields,
    repairRequests,
    settings,
    deletions: {
      vehicles: deletionRows
        .filter((d) => d.entity_type === 'vehicle')
        .map((d) => ({ syncUid: d.sync_uid, deletedAt: d.deleted_at })),
      customFields: deletionRows
        .filter((d) => d.entity_type === 'customField')
        .map((d) => ({ syncUid: d.sync_uid, deletedAt: d.deleted_at })),
      repairRequests: deletionRows
        .filter((d) => d.entity_type === 'repairRequest')
        .map((d) => ({ syncUid: d.sync_uid, deletedAt: d.deleted_at })),
    },
  };
}

function isRemoteNewer(remoteUpdatedAt: string, localUpdatedAt: string | null | undefined): boolean {
  if (!localUpdatedAt) return true;
  if (!remoteUpdatedAt) return false;
  return remoteUpdatedAt > localUpdatedAt;
}

export function applyRemoteSync(payload: {
  vehicles?: SyncVehiclePayload[];
  customFields?: SyncCustomFieldPayload[];
  repairRequests?: SyncRepairRequestPayload[];
  settings?: SyncSettingsPayload | null;
}): {
  changedVehicles: boolean;
  changedCustomFields: boolean;
  changedRepairs: boolean;
  changedSettings: boolean;
} {
  let changedVehicles = false;
  let changedCustomFields = false;
  let changedRepairs = false;
  let changedSettings = false;

  const deletionMap = new Map<string, string>();
  const delRows = db
    .prepare('SELECT entity_type, sync_uid, deleted_at FROM sync_deletions')
    .all() as Array<{ entity_type: string; sync_uid: string; deleted_at: string }>;
  for (const row of delRows) {
    deletionMap.set(`${row.entity_type}:${row.sync_uid}`, row.deleted_at);
  }

  const nowIso = getCasablancaNow().iso;

  let hasRemoteSystemFields = false;

  const tx = db.transaction(() => {
    // 1. Custom field definitions
    for (const cf of Array.isArray(payload.customFields) ? payload.customFields : []) {
      const fieldKey = String(cf?.fieldKey || '').trim();
      if (!fieldKey) continue;

      const localDelAt = deletionMap.get(`customField:${fieldKey}`);
      const existingDef = db
        .prepare('SELECT id, updated_at FROM custom_field_definitions WHERE field_key = ?')
        .get(fieldKey) as { id: number; updated_at: string } | undefined;

      if (cf.isDeleted) {
        if (
          existingDef &&
          (!existingDef.updated_at || String(cf.localUpdatedAt || '') >= existingDef.updated_at)
        ) {
          db.prepare('DELETE FROM vehicle_custom_fields WHERE definition_id = ? OR field_key = ?').run(
            existingDef.id,
            fieldKey
          );
          db.prepare('DELETE FROM custom_field_definitions WHERE id = ?').run(existingDef.id);
          changedCustomFields = true;
        }
        continue;
      }

      if (fieldKey.startsWith('__sys_')) {
        hasRemoteSystemFields = true;
      }

      const remoteUpdatedAt = String(cf.localUpdatedAt || '');
      if (localDelAt && localDelAt > remoteUpdatedAt) {
        continue;
      }
      clearSyncDeletion('customField', fieldKey);

      const fieldName = String(cf.fieldName || fieldKey).trim() || fieldKey;
      const fieldType = cf.fieldType || 'text';
      const rawOptions = Array.isArray(cf.options)
        ? cf.options.map((x) => String(x ?? '').trim()).filter(Boolean)
        : [];
      const normalizedOptions =
        fieldKey === '__sys_proprietaire'
          ? Array.from(
              new Set(
                rawOptions.map((opt) => {
                  const u = opt.toUpperCase();
                  return u.includes('ROUGE') || u.includes('SRM') ? 'SRM-FM (M-rouge)' : opt;
                })
              )
            )
          : rawOptions;
      const optionsJson = JSON.stringify(normalizedOptions);
      const sortOrder = Number.isFinite(Number(cf.sortOrder)) ? Number(cf.sortOrder) : 0;

      if (!existingDef) {
        db.prepare(
          `INSERT INTO custom_field_definitions (
            field_key, field_name, field_type, options_json, sort_order, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        ).run(
          fieldKey,
          fieldName,
          fieldType,
          optionsJson,
          sortOrder,
          remoteUpdatedAt || nowIso,
          remoteUpdatedAt || nowIso
        );
        changedCustomFields = true;
      } else if (isRemoteNewer(remoteUpdatedAt, existingDef.updated_at)) {
        db.prepare(
          `UPDATE custom_field_definitions
           SET field_name = ?, field_type = ?, options_json = ?, sort_order = ?, is_active = 1, updated_at = ?
           WHERE id = ?`
        ).run(
          fieldName,
          fieldType,
          optionsJson,
          sortOrder,
          remoteUpdatedAt || nowIso,
          existingDef.id
        );
        changedCustomFields = true;
      }
    }

    if (hasRemoteSystemFields) {
      setSyncMeta('default_form_schema_v1_seeded', '1');
    }

    // 2. Vehicles
    const currentDefs = getAllCustomFieldDefinitions();
    const defIdByKey = new Map(currentDefs.map((d) => [d.field_key, d.id]));

    for (const rv of Array.isArray(payload.vehicles) ? payload.vehicles : []) {
      const syncUid = String(rv?.syncUid || '').trim();
      if (!syncUid) continue;

      const localDelAt = deletionMap.get(`vehicle:${syncUid}`);
      const bySyncUid = db
        .prepare('SELECT * FROM vehicles WHERE sync_uid = ?')
        .get(syncUid) as VehicleRow | undefined;

      const remoteUpdatedAt = String(rv.localUpdatedAt || '');
      if (rv.isDeleted) {
        if (bySyncUid && (!bySyncUid.updated_at || remoteUpdatedAt >= bySyncUid.updated_at)) {
          db.prepare('DELETE FROM vehicles WHERE id = ?').run(bySyncUid.id);
          changedVehicles = true;
        }
        continue;
      }

      if (localDelAt && localDelAt > remoteUpdatedAt) {
        continue;
      }
      clearSyncDeletion('vehicle', syncUid);

      const matricule = String(rv.matricule || '').trim().toUpperCase();
      if (!matricule) continue;

      const byMatricule = !bySyncUid
        ? (db.prepare('SELECT * FROM vehicles WHERE matricule = ?').get(matricule) as
            | VehicleRow
            | undefined)
        : undefined;
      const existing = bySyncUid || byMatricule;

      const customFieldList: VehicleCustomFieldDTO[] = Object.entries(
        rv.customFieldValues && typeof rv.customFieldValues === 'object' ? rv.customFieldValues : {}
      ).map(([key, val], idx) => {
        const meta = rv.customFieldMeta?.[key];
        return {
          definition_id: defIdByKey.get(key) ?? null,
          field_key: key,
          field_name: String(meta?.fieldName || key),
          field_type: (meta?.fieldType as CustomFieldType) || 'text',
          field_value: String(val ?? ''),
          options: Array.isArray(meta?.options) ? meta.options.map((x) => String(x ?? '')) : [],
          sort_order: Number.isFinite(Number(meta?.sortOrder)) ? Number(meta?.sortOrder) : idx,
          register_globally: true,
        };
      });

      const marqueModele = String(rv.marqueModele ?? '');
      const rawProp = String(rv.proprietaire ?? '').trim();
      const rawPropUpper = rawProp.toUpperCase();
      const proprietaire =
        rawPropUpper.includes('ROUGE') || rawPropUpper.includes('SRM')
          ? 'SRM-FM (M-rouge)'
          : rawProp;
      const affectation = String(rv.affectation ?? '');
      const conducteur = String(rv.conducteur ?? '');
      const telephone = String(rv.telephone ?? '');
      const derniereVisite = String(rv.derniereVisite ?? '');
      const prochaineVisite = String(rv.prochaineVisite ?? '');
      const updatedDatesAt = rv.updatedDatesAt ? String(rv.updatedDatesAt) : null;
      const lastRelanceDate = rv.lastRelanceDate ? String(rv.lastRelanceDate) : null;
      const notes = String(rv.notes ?? '');
      const localCreatedAt = String(rv.localCreatedAt || remoteUpdatedAt || nowIso);

      if (!existing) {
        const info = db
          .prepare(
            `INSERT INTO vehicles (
              sync_uid, matricule, marque_modele, proprietaire, affectation,
              conducteur, telephone, derniere_visite, prochaine_visite,
              updated_dates_at, last_relance_date, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            syncUid,
            matricule,
            marqueModele,
            proprietaire,
            affectation,
            conducteur,
            telephone,
            derniereVisite,
            prochaineVisite,
            updatedDatesAt,
            lastRelanceDate,
            notes,
            localCreatedAt,
            remoteUpdatedAt || nowIso
          );
        const newId = Number(info.lastInsertRowid);
        if (customFieldList.length > 0) {
          replaceVehicleCustomFields(newId, customFieldList, remoteUpdatedAt || nowIso);
        }
        changedVehicles = true;
      } else if (isRemoteNewer(remoteUpdatedAt, existing.updated_at)) {
        const conflictingMatricule = db
          .prepare('SELECT id FROM vehicles WHERE matricule = ? AND id != ?')
          .get(matricule, existing.id) as { id: number } | undefined;
        const conflictingSyncUid = db
          .prepare('SELECT id FROM vehicles WHERE sync_uid = ? AND id != ?')
          .get(syncUid, existing.id) as { id: number } | undefined;

        if (!conflictingMatricule && !conflictingSyncUid) {
          db.prepare(
            `UPDATE vehicles SET
              sync_uid = ?, matricule = ?, marque_modele = ?, proprietaire = ?, affectation = ?,
              conducteur = ?, telephone = ?, derniere_visite = ?, prochaine_visite = ?,
              updated_dates_at = ?, last_relance_date = ?, notes = ?, updated_at = ?
             WHERE id = ?`
          ).run(
            syncUid,
            matricule,
            marqueModele,
            proprietaire,
            affectation,
            conducteur,
            telephone,
            derniereVisite,
            prochaineVisite,
            updatedDatesAt,
            lastRelanceDate,
            notes,
            remoteUpdatedAt || nowIso,
            existing.id
          );
          replaceVehicleCustomFields(existing.id, customFieldList, remoteUpdatedAt || nowIso);
          changedVehicles = true;
        }
      }
    }

    // 3. Settings
    if (payload.settings && typeof payload.settings === 'object') {
      const rs = payload.settings;
      const localSettingsUpdated = getSyncMeta('settings_updated_at');
      const localRecipientsEmpty = (() => {
        const s = getAllSettings();
        const c = parseRecipientConfig(s.chaabi_recipients_json, s.chaabi_lld_emails);
        const w = parseRecipientConfig(s.wafa_recipients_json, s.wafa_lld_emails);
        const m = parseRecipientConfig(s.mrouge_recipients_json);
        return (
          c.to.length + c.cc.length + c.bcc.length === 0 &&
          w.to.length + w.cc.length + w.bcc.length === 0 &&
          m.to.length + m.cc.length + m.bcc.length === 0
        );
      })();
      const remoteHasRecipients =
        (rs.chaabiRecipients?.to?.length ?? 0) +
          (rs.wafaRecipients?.to?.length ?? 0) +
          (rs.mrougeRecipients?.to?.length ?? 0) >
        0;

      if (
        isRemoteNewer(String(rs.localUpdatedAt || ''), localSettingsUpdated) ||
        (!localSettingsUpdated && localRecipientsEmpty && remoteHasRecipients)
      ) {
        updateSettings(
          {
            timezone: String(rs.timezone || 'Africa/Casablanca'),
            default_country_code: String(rs.defaultCountryCode || '212'),
            sound_enabled: String(rs.soundEnabled || 'true'),
            auto_backup_enabled: String(rs.autoBackupEnabled || 'true'),
            company_name: String(rs.companyName ?? 'Parc Automobile'),
            updated_badge_days: String(rs.updatedBadgeDays || '7'),
            repair_reminder_time: String(rs.repairReminderTime || '10:30'),
            repair_storage_subfolder: String(rs.repairStorageSubfolder || 'bons-commande'),
            app_public_url: String(rs.appPublicUrl ?? ''),
            chaabi_recipients_json: JSON.stringify(
              rs.chaabiRecipients || { to: [], cc: [], bcc: [] }
            ),
            wafa_recipients_json: JSON.stringify(
              rs.wafaRecipients || { to: [], cc: [], bcc: [] }
            ),
            mrouge_recipients_json: JSON.stringify(
              rs.mrougeRecipients || { to: [], cc: [], bcc: [] }
            ),
            chaabi_lld_emails: JSON.stringify(rs.chaabiRecipients?.to || []),
            wafa_lld_emails: JSON.stringify(rs.wafaRecipients?.to || []),
          },
          true
        );
        if (rs.localUpdatedAt) {
          setSyncMeta('settings_updated_at', String(rs.localUpdatedAt));
        }
        changedSettings = true;
      }
    }

    // 4. Repair requests
    const currentSettings = getAllSettings();
    for (const rr of Array.isArray(payload.repairRequests) ? payload.repairRequests : []) {
      const syncUid = String(rr?.syncUid || '').trim();
      const requestNumber = String(rr?.requestNumber || '').trim();
      if (!syncUid || !requestNumber) continue;

      const localDelAt = deletionMap.get(`repairRequest:${syncUid}`);
      const bySyncUid = db
        .prepare('SELECT * FROM repair_requests WHERE sync_uid = ?')
        .get(syncUid) as RepairRequestRow | undefined;

      const remoteUpdatedAt = String(rr.localUpdatedAt || '');
      if (rr.isDeleted) {
        if (bySyncUid && (!bySyncUid.updated_at || remoteUpdatedAt >= bySyncUid.updated_at)) {
          db.prepare('DELETE FROM repair_requests WHERE id = ?').run(bySyncUid.id);
          changedRepairs = true;
        }
        continue;
      }

      if (localDelAt && localDelAt > remoteUpdatedAt) {
        continue;
      }
      clearSyncDeletion('repairRequest', syncUid);

      const matricule = String(rr.matricule || '').trim().toUpperCase();
      if (!matricule) continue;

      const matchedVehicle =
        (rr.vehicleSyncUid
          ? (db
              .prepare('SELECT id FROM vehicles WHERE sync_uid = ?')
              .get(String(rr.vehicleSyncUid)) as { id: number } | undefined)
          : undefined) ||
        (db
          .prepare('SELECT id FROM vehicles WHERE matricule = ?')
          .get(matricule) as { id: number } | undefined);

      const byReqNum = !bySyncUid
        ? (db
            .prepare('SELECT * FROM repair_requests WHERE request_number = ?')
            .get(requestNumber) as RepairRequestRow | undefined)
        : undefined;
      const existing = bySyncUid || byReqNum;

      const ownerNorm = String(rr.proprietaire || '').trim().toUpperCase();
      const recConfig =
        ownerNorm.includes('CHAABI')
          ? parseRecipientConfig(
              currentSettings.chaabi_recipients_json,
              currentSettings.chaabi_lld_emails
            )
          : ownerNorm.includes('WAFA')
            ? parseRecipientConfig(
                currentSettings.wafa_recipients_json,
                currentSettings.wafa_lld_emails
              )
            : ownerNorm.includes('ROUGE') || ownerNorm.includes('SRM')
              ? parseRecipientConfig(currentSettings.mrouge_recipients_json)
              : { to: [], cc: [], bcc: [] };

      const marqueModele = String(rr.marqueModele ?? '');
      const proprietaire =
        ownerNorm.includes('ROUGE') || ownerNorm.includes('SRM')
          ? 'SRM-FM (M-rouge)'
          : String(rr.proprietaire ?? '');
      const affectation = String(rr.affectation ?? '');
      const conducteur = String(rr.conducteur ?? '');
      const telephone = String(rr.telephone ?? '');
      const natureIntervention = String(rr.natureIntervention ?? '');
      const tireReference = String(rr.tireReference ?? '');
      const kilometrage = Number.isFinite(Number(rr.kilometrage))
        ? Math.max(0, Number(rr.kilometrage))
        : 0;
      const prestataire = String(rr.prestataire ?? '');
      const notes = String(rr.notes ?? '');
      const status = String(rr.status || 'DEMANDE_ENREGISTREE') as RepairStatusCode;
      const localCreatedAt = String(rr.localCreatedAt || remoteUpdatedAt || nowIso);

      let repairId = existing?.id ?? 0;
      let shouldWriteChildren = false;

      if (!existing) {
        const info = db
          .prepare(
            `INSERT INTO repair_requests (
              sync_uid, request_number, vehicle_id, matricule, marque_modele, proprietaire,
              affectation, conducteur, telephone, nature_intervention, tire_reference,
              kilometrage, prestataire, notes, status,
              outlook_opened_at, outlook_sent_confirmed, outlook_sent_at,
              outlook_recipients, outlook_cc, outlook_bcc,
              reminder_count, last_reminder_sent_at,
              bc_received, bc_received_at, avis_established_at, avis_sent_at,
              ot_received, ot_received_at, whatsapp_prepared_at,
              whatsapp_sent_confirmed, whatsapp_sent_at, closed_at,
              created_at, updated_at
            ) VALUES (
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            )`
          )
          .run(
            syncUid,
            requestNumber,
            matchedVehicle?.id ?? null,
            matricule,
            marqueModele,
            proprietaire,
            affectation,
            conducteur,
            telephone,
            natureIntervention,
            tireReference,
            kilometrage,
            prestataire,
            notes,
            status,
            rr.outlookOpenedAt ? String(rr.outlookOpenedAt) : null,
            rr.outlookSentConfirmed ? 1 : 0,
            rr.outlookSentAt ? String(rr.outlookSentAt) : null,
            JSON.stringify(recConfig.to),
            JSON.stringify(recConfig.cc),
            JSON.stringify(recConfig.bcc),
            Number.isFinite(Number(rr.reminderCount)) ? Math.max(0, Number(rr.reminderCount)) : 0,
            rr.lastReminderSentAt ? String(rr.lastReminderSentAt) : null,
            rr.bcReceived ? 1 : 0,
            rr.bcReceivedAt ? String(rr.bcReceivedAt) : null,
            rr.avisEstablishedAt ? String(rr.avisEstablishedAt) : null,
            rr.avisSentAt ? String(rr.avisSentAt) : null,
            rr.otReceived ? 1 : 0,
            rr.otReceivedAt ? String(rr.otReceivedAt) : null,
            rr.whatsappPreparedAt ? String(rr.whatsappPreparedAt) : null,
            rr.whatsappSentConfirmed ? 1 : 0,
            rr.whatsappSentAt ? String(rr.whatsappSentAt) : null,
            rr.closedAt ? String(rr.closedAt) : null,
            localCreatedAt,
            remoteUpdatedAt || nowIso
          );
        repairId = Number(info.lastInsertRowid);
        changedRepairs = true;
        shouldWriteChildren = true;
      } else if (isRemoteNewer(remoteUpdatedAt, existing.updated_at)) {
        const conflictingSyncUid = db
          .prepare('SELECT id FROM repair_requests WHERE sync_uid = ? AND id != ?')
          .get(syncUid, existing.id) as { id: number } | undefined;

        if (!conflictingSyncUid) {
          db.prepare(
            `UPDATE repair_requests SET
              sync_uid = ?, vehicle_id = ?, matricule = ?, marque_modele = ?, proprietaire = ?,
              affectation = ?, conducteur = ?, telephone = ?, nature_intervention = ?,
              tire_reference = ?, kilometrage = ?, prestataire = ?, notes = ?, status = ?,
              outlook_opened_at = ?, outlook_sent_confirmed = ?, outlook_sent_at = ?,
              outlook_recipients = ?, outlook_cc = ?, outlook_bcc = ?,
              reminder_count = ?, last_reminder_sent_at = ?,
              bc_received = ?, bc_received_at = ?, avis_established_at = ?, avis_sent_at = ?,
              ot_received = ?, ot_received_at = ?, whatsapp_prepared_at = ?,
              whatsapp_sent_confirmed = ?, whatsapp_sent_at = ?, closed_at = ?,
              updated_at = ?
             WHERE id = ?`
          ).run(
            syncUid,
            matchedVehicle?.id ?? existing.vehicle_id,
            matricule,
            marqueModele,
            proprietaire,
            affectation,
            conducteur,
            telephone,
            natureIntervention,
            tireReference,
            kilometrage,
            prestataire,
            notes,
            status,
            rr.outlookOpenedAt ? String(rr.outlookOpenedAt) : null,
            rr.outlookSentConfirmed ? 1 : 0,
            rr.outlookSentAt ? String(rr.outlookSentAt) : null,
            JSON.stringify(recConfig.to),
            JSON.stringify(recConfig.cc),
            JSON.stringify(recConfig.bcc),
            Number.isFinite(Number(rr.reminderCount)) ? Math.max(0, Number(rr.reminderCount)) : 0,
            rr.lastReminderSentAt ? String(rr.lastReminderSentAt) : null,
            rr.bcReceived ? 1 : 0,
            rr.bcReceivedAt ? String(rr.bcReceivedAt) : null,
            rr.avisEstablishedAt ? String(rr.avisEstablishedAt) : null,
            rr.avisSentAt ? String(rr.avisSentAt) : null,
            rr.otReceived ? 1 : 0,
            rr.otReceivedAt ? String(rr.otReceivedAt) : null,
            rr.whatsappPreparedAt ? String(rr.whatsappPreparedAt) : null,
            rr.whatsappSentConfirmed ? 1 : 0,
            rr.whatsappSentAt ? String(rr.whatsappSentAt) : null,
            rr.closedAt ? String(rr.closedAt) : null,
            remoteUpdatedAt || nowIso,
            existing.id
          );
          repairId = existing.id;
          changedRepairs = true;
          shouldWriteChildren = true;
        }
      }

      if (repairId > 0 && shouldWriteChildren) {
        const interventions = Array.isArray(rr.interventions) ? rr.interventions : [];
        if (interventions.length > 0) {
          db.prepare('DELETE FROM repair_quotes WHERE repair_request_id = ?').run(repairId);
          db.prepare('DELETE FROM repair_interventions WHERE repair_request_id = ?').run(repairId);

          const intervIds: number[] = [];
          const insInterv = db.prepare(
            `INSERT INTO repair_interventions (repair_request_id, prestation, quantite, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          );
          interventions.forEach((it, idx) => {
            const prestation = String(it?.prestation ?? '');
            const quantite = String(it?.quantite || '1');
            const sortOrder = Number.isFinite(Number(it?.sortOrder)) ? Number(it.sortOrder) : idx;
            const iRes = insInterv.run(
              repairId,
              prestation,
              quantite,
              sortOrder,
              remoteUpdatedAt || nowIso,
              remoteUpdatedAt || nowIso
            );
            intervIds.push(Number(iRes.lastInsertRowid));
          });

          const insQuote = db.prepare(
            `INSERT INTO repair_quotes (repair_request_id, quote_number, prestataire, adresse, numero_sntl, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          );
          const insItem = db.prepare(
            `INSERT INTO repair_quote_items (quote_id, intervention_id, prestation, quantite, montant, sort_order)
             VALUES (?, ?, ?, ?, ?, ?)`
          );
          const seenQuoteNumbers = new Set<number>();
          const quotesList = Array.isArray(rr.quotes) ? rr.quotes : [];
          quotesList.forEach((q, qIdx) => {
            const qNum =
              Number.isInteger(Number(q?.quoteNumber)) && Number(q.quoteNumber) > 0
                ? Number(q.quoteNumber)
                : qIdx + 1;
            if (seenQuoteNumbers.has(qNum)) return;
            seenQuoteNumbers.add(qNum);

            const qRes = insQuote.run(
              repairId,
              qNum,
              String(q?.prestataire ?? ''),
              String(q?.adresse ?? ''),
              String(q?.numeroSntl ?? ''),
              remoteUpdatedAt || nowIso,
              remoteUpdatedAt || nowIso
            );
            const qId = Number(qRes.lastInsertRowid);
            interventions.forEach((it, idx) => {
              const rawAmt = Array.isArray(q?.amounts) ? q.amounts[idx] : null;
              const amt =
                rawAmt !== null && rawAmt !== undefined && Number.isFinite(Number(rawAmt))
                  ? Number(rawAmt)
                  : null;
              insItem.run(
                qId,
                intervIds[idx],
                String(it?.prestation ?? ''),
                String(it?.quantite || '1'),
                amt,
                idx
              );
            });
          });
        }
      }
    }
  });

  tx();

  if (changedVehicles || changedCustomFields || changedSettings) {
    try {
      evaluateReminders();
    } catch (err) {
      console.error('[Sync evaluateReminders Error]', err);
    }
    broadcastEvent('vehicle_updated', { source: 'firebase_sync' });
  }
  if (changedRepairs) {
    broadcastEvent('repairs_updated', { source: 'firebase_sync' });
  }

  return {
    changedVehicles,
    changedCustomFields,
    changedRepairs,
    changedSettings,
  };
}

export function registerSyncRoutes(app: Express): void {
  app.get('/api/sync/snapshot', (_req: Request, res: Response) => {
    try {
      res.json(getSyncSnapshot());
    } catch (err) {
      console.error('[Sync Snapshot Error]', err);
      res.status(500).json({
        error: 'Impossible de lire le snapshot de synchronisation.',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/sync/apply', (req: Request, res: Response) => {
    try {
      const result = applyRemoteSync(req.body ?? {});
      res.json({ ok: true, ...result });
    } catch (err) {
      console.error('[Sync Apply Error]', err);
      res.status(500).json({
        error: 'Impossible d’appliquer la synchronisation distante.',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
