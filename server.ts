import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  clearSyncDeletion,
  createCustomFieldDefinition,
  createDatabaseBackup,
  db,
  deleteCustomFieldDefinition,
  getAllCustomFieldDefinitions,
  getAllSettings,
  getAllVehicleFormFields,
  getBackupFilePath,
  getCustomFieldCatalog,
  getCustomFieldsForVehicle,
  getCustomFieldsMapForAllVehicles,
  getHiddenSystemFields,
  logHistory,
  type NotificationRow,
  recordSyncDeletion,
  reorderCustomFieldDefinitions,
  replaceVehicleCustomFields,
  resetDefaultVehicleFormSchema,
  restoreSystemVehicleField,
  sanitizeCustomFieldsInput,
  updateCustomFieldDefinition,
  updateSettings,
  upsertVehicleCustomFieldsFromImport,
  type VehicleCustomFieldDTO,
  type VehicleRow,
} from './server/db.ts';
import { registerSyncRoutes } from './server/sync.ts';
import {
  buildTemplateExcelBuffer,
  buildVehiclesExcelBuffer,
  parseVehiclesExcelBuffer,
} from './server/excel.ts';
import {
  getRepairDashboardSummary,
  normalizeOwnerValue,
  registerRepairRoutes,
} from './server/repairs.ts';
import {
  addSseClient,
  broadcastEvent,
  evaluateReminders,
  startScheduler,
} from './server/scheduler.ts';
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  computeVehicleStatus,
  getCasablancaNow,
  isValidYMD,
  parseFlexibleDate,
} from './server/utils.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function enrichVehicle(
  v: VehicleRow,
  todayYMD: string,
  settings: Record<string, string>,
  customFields?: VehicleCustomFieldDTO[]
) {
  const updatedBadgeDays = Number(settings.updated_badge_days || '7');
  const countryCode = settings.default_country_code || '212';
  const status = computeVehicleStatus(
    v.prochaine_visite,
    todayYMD,
    v.updated_dates_at,
    updatedBadgeDays
  );

  // Prepare appropriate WhatsApp quick link depending on vehicle urgency
  let suggestedTrigger: 'J_MINUS_7' | 'J_MINUS_3' | 'JOUR_J' | 'J_PLUS_1' = 'J_MINUS_7';
  if (status.daysRemaining < 0) suggestedTrigger = 'J_PLUS_1';
  else if (status.daysRemaining === 0) suggestedTrigger = 'JOUR_J';
  else if (status.daysRemaining <= 3) suggestedTrigger = 'J_MINUS_3';
  else suggestedTrigger = 'J_MINUS_7';

  const whatsappMessage = buildWhatsAppMessage(
    suggestedTrigger,
    v.matricule,
    v.prochaine_visite
  );

  return {
    ...v,
    custom_fields: customFields ?? getCustomFieldsForVehicle(v.id),
    ...status,
    suggestedTrigger,
    whatsappMessage,
    whatsappUrl: buildWhatsAppUrl(v.telephone, whatsappMessage, countryCode),
  };
}

function enrichNotification(n: NotificationRow, settings: Record<string, string>) {
  const countryCode = settings.default_country_code || '212';
  const formattedMessage = buildWhatsAppMessage(
    n.trigger_type,
    n.matricule,
    n.target_due_date
  );
  const cleanMotif =
    n.trigger_type === 'J_PLUS_1'
      ? `Bonjour, les informations relatives à la visite technique du véhicule ${n.matricule} (conducteur : ${n.conducteur}) nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.`
      : n.motif;
  return {
    ...n,
    motif: cleanMotif,
    whatsapp_message: formattedMessage,
    whatsappUrl: buildWhatsAppUrl(n.telephone, formattedMessage, countryCode),
  };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '20mb' }));

  // SSE endpoint for real-time server-triggered notifications
  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ now: getCasablancaNow() })}\n\n`);
    addSseClient(res);
  });

  // Dashboard summary & full state bootstrap
  app.get('/api/dashboard', (req: Request, res: Response) => {
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY prochaine_visite ASC, matricule ASC')
      .all() as VehicleRow[];

    const customFieldsMap = getCustomFieldsMapForAllVehicles();
    const enriched = rows.map((v) =>
      enrichVehicle(v, now.dateStr, settings, customFieldsMap.get(v.id) ?? [])
    );

    const stats = {
      total: enriched.length,
      dueWithin7Days: enriched.filter(
        (v) => v.daysRemaining >= 1 && v.daysRemaining <= 7
      ).length,
      dueWithin3Days: enriched.filter(
        (v) => v.daysRemaining >= 1 && v.daysRemaining <= 3
      ).length,
      dueArrived: enriched.filter((v) => v.daysRemaining <= 0).length,
      pendingUpdate: enriched.filter((v) => v.daysRemaining < 0).length,
      upToDate: enriched.filter((v) => v.daysRemaining > 7).length,
      recentlyUpdated: enriched.filter((v) => v.statusCode === 'UPDATED').length,
    };

    const pendingNotifications = (
      db
        .prepare(
          `SELECT * FROM notifications
           WHERE status = 'PENDING'
           ORDER BY target_due_date ASC, trigger_date ASC, id ASC`
        )
        .all() as NotificationRow[]
    ).map((n) => enrichNotification(n, settings));

    const repairSummary = getRepairDashboardSummary(settings, req);

    res.json({
      now,
      stats,
      vehicles: enriched,
      pendingNotifications,
      settings,
      repairStats: repairSummary.repairStats,
      pendingRepairNotifications: repairSummary.pendingRepairNotifications,
    });
  });

  // Unified vehicle form schema (all configurable fields in user's preferred order)
  app.get('/api/vehicle-form-fields', (_req: Request, res: Response) => {
    res.json({
      fields: getAllVehicleFormFields(),
      hiddenSystemFields: getHiddenSystemFields(),
    });
  });

  app.post('/api/vehicle-form-fields', (req: Request, res: Response) => {
    const body = req.body ?? {};
    const insertIndex =
      body.insert_index !== undefined && body.insert_index !== null
        ? Number(body.insert_index)
        : undefined;
    const result = createCustomFieldDefinition({
      field_name: String(body.field_name ?? ''),
      field_type: body.field_type,
      options: Array.isArray(body.options) ? body.options : [],
      insert_index: insertIndex,
    });
    if (result.error) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.status(201).json({
      definition: result.definition,
      fields: getAllVehicleFormFields(),
      hiddenSystemFields: getHiddenSystemFields(),
    });
  });

  app.put('/api/vehicle-form-fields/reorder', (req: Request, res: Response) => {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map((x: unknown) => Number(x))
      : [];
    const fields = reorderCustomFieldDefinitions(ids);
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.json({ fields, hiddenSystemFields: getHiddenSystemFields() });
  });

  app.post('/api/vehicle-form-fields/reset-default', (_req: Request, res: Response) => {
    const fields = resetDefaultVehicleFormSchema();
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.json({ fields, hiddenSystemFields: getHiddenSystemFields() });
  });

  app.post('/api/vehicle-form-fields/restore/:key', (req: Request, res: Response) => {
    const result = restoreSystemVehicleField(String(req.params.key || ''));
    if (result.error) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.json({
      field: result.field,
      fields: result.fields ?? getAllVehicleFormFields(),
      hiddenSystemFields: getHiddenSystemFields(),
    });
  });

  app.put('/api/vehicle-form-fields/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant de champ invalide.' });
      return;
    }
    const body = req.body ?? {};
    const result = updateCustomFieldDefinition(id, {
      field_name: String(body.field_name ?? ''),
      field_type: body.field_type,
      options: Array.isArray(body.options) ? body.options : [],
    });
    if (result.error) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.json({
      definition: result.definition,
      fields: getAllVehicleFormFields(),
      hiddenSystemFields: getHiddenSystemFields(),
    });
  });

  app.delete('/api/vehicle-form-fields/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant de champ invalide.' });
      return;
    }
    const deleteValues = req.query.keepValues !== '1';
    const result = deleteCustomFieldDefinition(id, deleteValues);
    if (result.error) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.json({
      deleted: true,
      fields: getAllVehicleFormFields(),
      hiddenSystemFields: getHiddenSystemFields(),
    });
  });

  // Global custom field definitions (shared across all vehicle forms & Settings)
  app.get('/api/custom-field-definitions', (_req: Request, res: Response) => {
    res.json({ definitions: getAllCustomFieldDefinitions() });
  });

  app.post('/api/custom-field-definitions', (req: Request, res: Response) => {
    const body = req.body ?? {};
    const result = createCustomFieldDefinition({
      field_name: String(body.field_name ?? ''),
      field_type: body.field_type,
      options: Array.isArray(body.options) ? body.options : [],
    });
    if (result.error) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.status(201).json({
      definition: result.definition,
      definitions: getAllCustomFieldDefinitions(),
    });
  });

  app.put('/api/custom-field-definitions/reorder', (req: Request, res: Response) => {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map((x: unknown) => Number(x))
      : [];
    reorderCustomFieldDefinitions(ids);
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.json({ definitions: getAllCustomFieldDefinitions() });
  });

  app.put('/api/custom-field-definitions/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant de champ invalide.' });
      return;
    }
    const body = req.body ?? {};
    const result = updateCustomFieldDefinition(id, {
      field_name: String(body.field_name ?? ''),
      field_type: body.field_type,
      options: Array.isArray(body.options) ? body.options : [],
    });
    if (result.error) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.json({
      definition: result.definition,
      definitions: getAllCustomFieldDefinitions(),
    });
  });

  app.delete('/api/custom-field-definitions/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant de champ invalide.' });
      return;
    }
    const deleteValues = req.query.keepValues !== '1';
    const result = deleteCustomFieldDefinition(id, deleteValues);
    if (result.error) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }
    broadcastEvent('sync_needed', { entity: 'customField' });
    res.json({ deleted: true, definitions: getAllCustomFieldDefinitions() });
  });

  // Catalog of existing custom fields across the fleet (for reuse & consistency)
  app.get('/api/vehicle-custom-field-catalog', (_req: Request, res: Response) => {
    res.json({ fields: getCustomFieldCatalog() });
  });

  // List vehicles
  app.get('/api/vehicles', (_req: Request, res: Response) => {
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY prochaine_visite ASC, matricule ASC')
      .all() as VehicleRow[];
    const customFieldsMap = getCustomFieldsMapForAllVehicles();

    res.json({
      now,
      vehicles: rows.map((v) =>
        enrichVehicle(v, now.dateStr, settings, customFieldsMap.get(v.id) ?? [])
      ),
    });
  });

  // Get single vehicle + vehicle history + notifications
  app.get('/api/vehicles/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant véhicule invalide.' });
      return;
    }
    const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as
      | VehicleRow
      | undefined;
    if (!vehicle) {
      res.status(404).json({ error: 'Véhicule introuvable.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const notifications = (
      db
        .prepare(
          'SELECT * FROM notifications WHERE vehicle_id = ? ORDER BY created_at DESC LIMIT 100'
        )
        .all(id) as NotificationRow[]
    ).map((n) => enrichNotification(n, settings));

    const history = db
      .prepare(
        'SELECT * FROM history_logs WHERE vehicle_id = ? ORDER BY created_at DESC, id DESC LIMIT 100'
      )
      .all(id);

    res.json({
      vehicle: enrichVehicle(vehicle, now.dateStr, settings),
      notifications,
      history,
    });
  });

  // Create vehicle manually
  app.post('/api/vehicles', (req: Request, res: Response) => {
    const body = req.body ?? {};
    const matricule = String(body.matricule ?? '').trim().toUpperCase();
    const marqueModele = String(body.marque_modele ?? '').trim();
    const rawProprietaire = String(body.proprietaire ?? '').trim();
    const proprietaire = normalizeOwnerValue(rawProprietaire) || rawProprietaire.toUpperCase();
    const affectation = String(body.affectation ?? '').trim();
    const conducteur = String(body.conducteur ?? '').trim();
    const telephone = String(body.telephone ?? '').trim();
    const rawDerniere = String(body.derniere_visite ?? '').trim();
    const rawProchaine = String(body.prochaine_visite ?? '').trim();
    const derniereVisite = rawDerniere ? parseFlexibleDate(rawDerniere) : '';
    const prochaineVisite = rawProchaine ? parseFlexibleDate(rawProchaine) : '';
    const notes = String(body.notes ?? '').trim();

    if (!matricule) {
      res.status(400).json({
        error: 'Veuillez renseigner l’immatriculation (matricule) du véhicule.',
      });
      return;
    }
    if ((rawDerniere && !derniereVisite) || (rawProchaine && !prochaineVisite)) {
      res.status(400).json({
        error: 'Veuillez fournir des dates valides pour la dernière et la prochaine visite.',
      });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM vehicles WHERE matricule = ?')
      .get(matricule) as { id: number } | undefined;
    if (existing) {
      res.status(409).json({
        error: `Un véhicule avec le matricule ${matricule} existe déjà.`,
      });
      return;
    }

    const customFieldsParsed = sanitizeCustomFieldsInput(body.custom_fields);
    if (customFieldsParsed.error) {
      res.status(400).json({ error: customFieldsParsed.error });
      return;
    }

    const now = getCasablancaNow();
    const syncUid = crypto.randomUUID();
    let vehicleId = 0;

    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO vehicles (
            sync_uid, matricule, marque_modele, proprietaire, affectation, conducteur, telephone,
            derniere_visite, prochaine_visite, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          syncUid,
          matricule,
          marqueModele,
          proprietaire,
          affectation,
          conducteur,
          telephone,
          derniereVisite || '',
          prochaineVisite || '',
          notes,
          now.iso,
          now.iso
        );

      vehicleId = Number(info.lastInsertRowid);
      clearSyncDeletion('vehicle', syncUid);
      if (customFieldsParsed.fields.length > 0) {
        replaceVehicleCustomFields(vehicleId, customFieldsParsed.fields, now.iso);
      }

      logHistory(
        vehicleId,
        matricule,
        'CREATION',
        `Véhicule ${matricule}${marqueModele ? ` (${marqueModele})` : ''} ajouté manuellement${conducteur ? ` — Conducteur : ${conducteur}` : ''}`,
        {
          proprietaire,
          affectation,
          derniere_visite: derniereVisite || '',
          prochaine_visite: prochaineVisite || '',
          customFieldsCount: customFieldsParsed.fields.length,
        }
      );
    });

    tx();
    evaluateReminders();
    broadcastEvent('sync_needed', { entity: 'vehicle', vehicleId });

    const created = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId) as VehicleRow;
    res.status(201).json({
      vehicle: enrichVehicle(created, now.dateStr, getAllSettings()),
    });
  });

  // Update vehicle manually
  app.put('/api/vehicles/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant véhicule invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as
      | VehicleRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Véhicule introuvable.' });
      return;
    }

    const body = req.body ?? {};
    const matricule = String(body.matricule ?? existing.matricule).trim().toUpperCase();
    const marqueModele = String(body.marque_modele ?? existing.marque_modele).trim();
    const rawProprietaire = String(body.proprietaire ?? existing.proprietaire ?? '').trim();
    const proprietaire = normalizeOwnerValue(rawProprietaire) || rawProprietaire.toUpperCase();
    const affectation = String(body.affectation ?? existing.affectation ?? '').trim();
    const conducteur = String(body.conducteur ?? existing.conducteur).trim();
    const telephone = String(body.telephone ?? existing.telephone).trim();

    const rawDerniere =
      body.derniere_visite !== undefined ? String(body.derniere_visite ?? '').trim() : existing.derniere_visite;
    const rawProchaine =
      body.prochaine_visite !== undefined ? String(body.prochaine_visite ?? '').trim() : existing.prochaine_visite;
    const derniereVisite = rawDerniere ? parseFlexibleDate(rawDerniere) : '';
    const prochaineVisite = rawProchaine ? parseFlexibleDate(rawProchaine) : '';
    const notes = String(body.notes ?? existing.notes ?? '').trim();

    if (!matricule || (rawDerniere && !derniereVisite) || (rawProchaine && !prochaineVisite)) {
      res.status(400).json({ error: 'Données véhicule invalides ou incomplètes.' });
      return;
    }

    const conflict = db
      .prepare('SELECT id FROM vehicles WHERE matricule = ? AND id != ?')
      .get(matricule, id) as { id: number } | undefined;
    if (conflict) {
      res.status(409).json({ error: `Le matricule ${matricule} est déjà utilisé par un autre véhicule.` });
      return;
    }

    const hasCustomFieldsPayload = body.custom_fields !== undefined;
    const customFieldsParsed = hasCustomFieldsPayload
      ? sanitizeCustomFieldsInput(body.custom_fields)
      : { fields: [] };
    if (customFieldsParsed.error) {
      res.status(400).json({ error: customFieldsParsed.error });
      return;
    }

    const now = getCasablancaNow();
    const datesChanged =
      derniereVisite !== existing.derniere_visite ||
      prochaineVisite !== existing.prochaine_visite;

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE vehicles SET
          matricule = ?, marque_modele = ?, proprietaire = ?, affectation = ?,
          conducteur = ?, telephone = ?,
          derniere_visite = ?, prochaine_visite = ?,
          updated_dates_at = ?, last_relance_date = ?, notes = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        matricule,
        marqueModele,
        proprietaire,
        affectation,
        conducteur,
        telephone,
        derniereVisite,
        prochaineVisite,
        datesChanged ? now.iso : existing.updated_dates_at,
        datesChanged ? null : existing.last_relance_date,
        notes,
        now.iso,
        id
      );

      if (hasCustomFieldsPayload) {
        replaceVehicleCustomFields(id, customFieldsParsed.fields, now.iso);
      }

      if (datesChanged) {
        db.prepare(
          `UPDATE notifications
           SET status = 'SUPERSEDED', resolved_action = 'CYCLE_REINITIALISE', resolved_at = ?
           WHERE vehicle_id = ? AND status IN ('PENDING', 'WHATSAPP_SENT')`
        ).run(now.iso, id);
      }

      logHistory(
        id,
        matricule,
        datesChanged ? 'MISE_A_JOUR_DATES' : 'MODIFICATION',
        datesChanged
          ? `Modification de la fiche et nouvelles dates enregistrées (Prochaine visite : ${prochaineVisite})`
          : `Modification des informations du véhicule ${matricule}`,
        {
          previous: {
            matricule: existing.matricule,
            proprietaire: existing.proprietaire,
            affectation: existing.affectation,
            conducteur: existing.conducteur,
            derniere_visite: existing.derniere_visite,
            prochaine_visite: existing.prochaine_visite,
          },
          next: {
            matricule,
            proprietaire,
            affectation,
            conducteur,
            derniere_visite: derniereVisite,
            prochaine_visite: prochaineVisite,
          },
          ...(hasCustomFieldsPayload
            ? { customFieldsCount: customFieldsParsed.fields.length }
            : {}),
        }
      );
    });

    tx();
    evaluateReminders();
    broadcastEvent('sync_needed', { entity: 'vehicle', vehicleId: id });

    const updated = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as VehicleRow;
    res.json({
      vehicle: enrichVehicle(updated, now.dateStr, getAllSettings()),
    });
  });

  // Update inspection dates specifically (OUI button flow from J+1 or direct action)
  app.post('/api/vehicles/:id/update-inspection', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant véhicule invalide.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as
      | VehicleRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Véhicule introuvable.' });
      return;
    }

    const body = req.body ?? {};
    const derniereVisite = parseFlexibleDate(body.derniere_visite);
    const prochaineVisite = parseFlexibleDate(body.prochaine_visite);
    const notificationId = body.notification_id ? Number(body.notification_id) : null;

    if (!derniereVisite || !prochaineVisite) {
      res.status(400).json({
        error: 'Veuillez saisir des dates valides pour la dernière et la prochaine visite technique.',
      });
      return;
    }

    if (prochaineVisite <= derniereVisite) {
      res.status(400).json({
        error: 'La date de la prochaine visite technique doit être postérieure à la date de la dernière visite.',
      });
      return;
    }

    const now = getCasablancaNow();

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE vehicles SET
          derniere_visite = ?,
          prochaine_visite = ?,
          updated_dates_at = ?,
          last_relance_date = NULL,
          updated_at = ?
         WHERE id = ?`
      ).run(derniereVisite, prochaineVisite, now.iso, now.iso, id);

      // Stop all active reminders/relances for the previous due date
      db.prepare(
        `UPDATE notifications
         SET status = 'RESOLVED',
             user_choice = 'OUI',
             dates_updated = 1,
             resolved_action = CASE WHEN id = ? THEN 'OUI_MIS_A_JOUR' ELSE 'CYCLE_REINITIALISE' END,
             resolved_at = ?
         WHERE vehicle_id = ? AND status IN ('PENDING', 'WHATSAPP_SENT')`
      ).run(notificationId, now.iso, id);

      logHistory(
        id,
        existing.matricule,
        'MISE_A_JOUR_DATES',
        `Nouvelles dates enregistrées : Dernière visite ${derniereVisite}, Prochaine visite ${prochaineVisite}. Cycle des rappels réinitialisé.`,
        {
          old_prochaine_visite: existing.prochaine_visite,
          new_derniere_visite: derniereVisite,
          new_prochaine_visite: prochaineVisite,
          notificationId,
        }
      );
    });

    tx();
    evaluateReminders();

    const updated = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as VehicleRow;
    broadcastEvent('vehicle_updated', { vehicleId: id });
    broadcastEvent('sync_needed', { entity: 'vehicle', vehicleId: id });
    res.json({
      vehicle: enrichVehicle(updated, now.dateStr, getAllSettings()),
    });
  });

  // Record "NON" relance for J+1 flow
  app.post('/api/vehicles/:id/relance', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant véhicule invalide.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as
      | VehicleRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Véhicule introuvable.' });
      return;
    }

    const body = req.body ?? {};
    const notificationId = body.notification_id ? Number(body.notification_id) : null;
    const confirmWhatsapp = body.confirm_whatsapp === true;
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const message = buildWhatsAppMessage('J_PLUS_1', existing.matricule, existing.prochaine_visite);
    const whatsappUrl = buildWhatsAppUrl(
      existing.telephone,
      message,
      settings.default_country_code || '212'
    );

    if (confirmWhatsapp) {
      const tx = db.transaction(() => {
        db.prepare(
          `UPDATE vehicles SET last_relance_date = ?, updated_at = ? WHERE id = ?`
        ).run(now.dateStr, now.iso, id);

        if (notificationId) {
          db.prepare(
            `UPDATE notifications
             SET status = 'WHATSAPP_SENT',
                 user_choice = 'NON',
                 whatsapp_confirmed = 1,
                 whatsapp_confirmed_at = ?,
                 dates_updated = 0,
                 resolved_action = 'NON_RELANCE',
                 resolved_at = ?
             WHERE id = ? AND vehicle_id = ?`
          ).run(now.iso, now.iso, notificationId, id);
        }

        logHistory(
          id,
          existing.matricule,
          'RELANCE_NON',
          `Relance WhatsApp envoyée pour ${existing.matricule}`,
          { relanceDate: now.dateStr, notificationId, choice: 'NON', whatsappConfirmed: true }
        );
      });

      tx();
      broadcastEvent('sync_needed', { entity: 'vehicle', vehicleId: id });
    } else if (notificationId) {
      // Simple click on NON: record user_choice='NON' without closing the notification yet
      db.prepare(
        `UPDATE notifications
         SET user_choice = 'NON'
         WHERE id = ? AND vehicle_id = ? AND status = 'PENDING'`
      ).run(notificationId, id);
    }

    res.json({
      relanceDate: now.dateStr,
      whatsappMessage: message,
      whatsappUrl,
      confirmed: confirmWhatsapp,
    });
  });

  // Delete vehicle
  app.delete('/api/vehicles/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant véhicule invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as
      | VehicleRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Véhicule introuvable.' });
      return;
    }

    db.prepare('DELETE FROM vehicles WHERE id = ?').run(id);
    if (existing.sync_uid) {
      recordSyncDeletion('vehicle', existing.sync_uid, getCasablancaNow().iso);
    }
    logHistory(
      null,
      existing.matricule,
      'SUPPRESSION',
      `Véhicule ${existing.matricule} (${existing.marque_modele}) supprimé`
    );
    broadcastEvent('sync_needed', { entity: 'vehicle', deletedId: id });
    res.json({ deleted: true });
  });

  // Excel import (preview or commit)
  app.post('/api/import-excel', upload.single('file'), (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Aucun fichier Excel fourni.' });
      return;
    }

    const mode = req.query.mode === 'preview' ? 'preview' : 'commit';
    const formFields = getAllVehicleFormFields();
    const customDefinitions = getAllCustomFieldDefinitions();
    const parsed = parseVehiclesExcelBuffer(req.file.buffer, formFields);

    if (mode === 'preview') {
      res.json(parsed);
      return;
    }

    if (parsed.validRows.length === 0) {
      res.status(400).json({
        error: 'Aucune ligne valide trouvée dans le fichier Excel.',
        errors: parsed.errors,
      });
      return;
    }

    const now = getCasablancaNow();
    let inserted = 0;
    let updated = 0;

    const findStmt = db.prepare('SELECT * FROM vehicles WHERE matricule = ?');
    const insertStmt = db.prepare(`
      INSERT INTO vehicles (
        sync_uid, matricule, marque_modele, proprietaire, affectation, conducteur, telephone,
        derniere_visite, prochaine_visite, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE vehicles SET
        marque_modele = CASE WHEN ? != '' THEN ? ELSE marque_modele END,
        proprietaire = CASE WHEN ? != '' THEN ? ELSE proprietaire END,
        affectation = CASE WHEN ? != '' THEN ? ELSE affectation END,
        conducteur = CASE WHEN ? != '' THEN ? ELSE conducteur END,
        telephone = CASE WHEN ? != '' THEN ? ELSE telephone END,
        derniere_visite = CASE WHEN ? != '' THEN ? ELSE derniere_visite END,
        prochaine_visite = CASE WHEN ? != '' THEN ? ELSE prochaine_visite END,
        notes = CASE WHEN ? != '' THEN ? ELSE notes END,
        updated_at = ?
      WHERE id = ?
    `);

    const tx = db.transaction(() => {
      for (const row of parsed.validRows) {
        const existing = findStmt.get(row.matricule) as VehicleRow | undefined;
        if (existing) {
          updateStmt.run(
            row.marque_modele,
            row.marque_modele,
            row.proprietaire,
            row.proprietaire,
            row.affectation,
            row.affectation,
            row.conducteur,
            row.conducteur,
            row.telephone,
            row.telephone,
            row.derniere_visite,
            row.derniere_visite,
            row.prochaine_visite,
            row.prochaine_visite,
            row.notes,
            row.notes,
            now.iso,
            existing.id
          );
          upsertVehicleCustomFieldsFromImport(
            existing.id,
            row.customFields,
            customDefinitions,
            now.iso
          );
          if (row.prochaine_visite && existing.prochaine_visite !== row.prochaine_visite) {
            db.prepare(
              `UPDATE notifications
               SET status = 'SUPERSEDED', resolved_action = 'CYCLE_REINITIALISE', resolved_at = ?
               WHERE vehicle_id = ? AND status IN ('PENDING', 'WHATSAPP_SENT')`
            ).run(now.iso, existing.id);
          }
          updated++;
        } else {
          const newSyncUid = crypto.randomUUID();
          const info = insertStmt.run(
            newSyncUid,
            row.matricule,
            row.marque_modele,
            row.proprietaire,
            row.affectation,
            row.conducteur,
            row.telephone,
            row.derniere_visite,
            row.prochaine_visite,
            row.notes,
            now.iso,
            now.iso
          );
          const newVehicleId = Number(info.lastInsertRowid);
          upsertVehicleCustomFieldsFromImport(
            newVehicleId,
            row.customFields,
            customDefinitions,
            now.iso
          );
          logHistory(
            newVehicleId,
            row.matricule,
            'IMPORT_EXCEL',
            `Importation Excel : véhicule ${row.matricule} intégré${row.conducteur ? ` (${row.conducteur})` : ''}`,
            {
              proprietaire: row.proprietaire,
              affectation: row.affectation,
              derniere_visite: row.derniere_visite,
              prochaine_visite: row.prochaine_visite,
              customFieldsCount: Object.keys(row.customFields).length,
            }
          );
          inserted++;
        }
      }

      logHistory(
        null,
        'IMPORT EXCEL',
        'IMPORT_EXCEL',
        `Importation Excel terminée : ${inserted} ajouté(s), ${updated} mis à jour, ${parsed.errors.length} erreur(s)`,
        { inserted, updated, errorCount: parsed.errors.length }
      );
    });

    tx();
    evaluateReminders();
    broadcastEvent('vehicles_imported', { inserted, updated });
    broadcastEvent('sync_needed', { entity: 'vehicle', inserted, updated });

    res.json({
      inserted,
      updated,
      errors: parsed.errors,
      totalValid: parsed.validRows.length,
    });
  });

  // Download Excel export
  app.get('/api/export-excel', (_req: Request, res: Response) => {
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const formFields = getAllVehicleFormFields();
    const customFieldsMap = getCustomFieldsMapForAllVehicles();
    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY prochaine_visite ASC, matricule ASC')
      .all() as VehicleRow[];

    const enriched = rows.map((v) =>
      enrichVehicle(v, now.dateStr, settings, customFieldsMap.get(v.id) ?? [])
    );
    const buffer = buildVehiclesExcelBuffer(enriched, formFields);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="visites_techniques_${now.dateStr}.xlsx"`
    );
    res.send(buffer);
  });

  // Download Excel template
  app.get('/api/export-template', (_req: Request, res: Response) => {
    const formFields = getAllVehicleFormFields();
    const buffer = buildTemplateExcelBuffer(formFields);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="modele_import_vehicules.xlsx"'
    );
    res.send(buffer);
  });

  // Notifications list & history
  app.get('/api/notifications', (_req: Request, res: Response) => {
    const settings = getAllSettings();
    const notifications = (
      db
        .prepare('SELECT * FROM notifications ORDER BY created_at DESC, id DESC LIMIT 300')
        .all() as NotificationRow[]
    ).map((n) => enrichNotification(n, settings));

    const history = db
      .prepare('SELECT * FROM history_logs ORDER BY created_at DESC, id DESC LIMIT 300')
      .all();

    res.json({ notifications, history });
  });

  // Mark notification WhatsApp clicked / resolved / sound played
  app.post('/api/notifications/:id/action', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant notification invalide.' });
      return;
    }

    const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id) as
      | NotificationRow
      | undefined;
    if (!notif) {
      res.status(404).json({ error: 'Notification introuvable.' });
      return;
    }

    const action = String(req.body?.action ?? '');
    const now = getCasablancaNow();

    if (action === 'sound_played') {
      db.prepare('UPDATE notifications SET sound_played = 1 WHERE id = ?').run(id);
    } else if (action === 'whatsapp_sent') {
      db.prepare(
        `UPDATE notifications
         SET status = CASE WHEN status = 'PENDING' THEN 'WHATSAPP_SENT' ELSE status END,
             whatsapp_confirmed = 1,
             whatsapp_confirmed_at = COALESCE(whatsapp_confirmed_at, ?),
             resolved_action = COALESCE(resolved_action, 'WHATSAPP_OUVERT'),
             resolved_at = COALESCE(resolved_at, ?)
         WHERE id = ?`
      ).run(now.iso, now.iso, id);
      logHistory(
        notif.vehicle_id,
        notif.matricule,
        'WHATSAPP_ENVOYE',
        `Message WhatsApp ouvert pour ${notif.matricule}`,
        { notificationId: id, triggerType: notif.trigger_type, whatsappConfirmed: true }
      );
    } else if (action === 'dismiss') {
      db.prepare(
        `UPDATE notifications
         SET status = 'RESOLVED', resolved_action = 'TRAITE', resolved_at = ?
         WHERE id = ?`
      ).run(now.iso, id);
    } else {
      res.status(400).json({ error: 'Action non reconnue.' });
      return;
    }

    const updated = db
      .prepare('SELECT * FROM notifications WHERE id = ?')
      .get(id) as NotificationRow;
    res.json({
      notification: enrichNotification(updated, getAllSettings()),
    });
  });

  // Trigger manual evaluation of scheduled reminders (or simulate specific date/time for verification)
  app.post('/api/scheduler/run', (req: Request, res: Response) => {
    const body = req.body ?? {};
    let override;
    if (body.simulateDate && isValidYMD(String(body.simulateDate))) {
      const timeStr = typeof body.simulateTime === 'string' && /^\d{2}:\d{2}$/.test(body.simulateTime)
        ? body.simulateTime
        : '09:00';
      const [hh, mm] = timeStr.split(':').map(Number);
      override = {
        dateStr: String(body.simulateDate),
        timeStr,
        hour: hh,
        minute: mm,
        iso: `${body.simulateDate}T${timeStr}:00`,
      };
    }

    const result = evaluateReminders(override);
    const settings = getAllSettings();
    res.json({
      evaluatedAt: result.evaluatedAt,
      createdCount: result.created.length,
      created: result.created.map((n) => enrichNotification(n, settings)),
    });
  });

  // Settings
  app.get('/api/settings', (_req: Request, res: Response) => {
    res.json({ settings: getAllSettings(), now: getCasablancaNow() });
  });

  app.put('/api/settings', (req: Request, res: Response) => {
    const incoming = { ...(req.body ?? {}) } as Record<string, string>;
    // Keep legacy email keys in sync with *_recipients_json.to
    const syncToLegacy = (jsonKey: string, legacyKey: string) => {
      if (incoming[jsonKey]) {
        try {
          const parsed = JSON.parse(incoming[jsonKey]);
          if (parsed && Array.isArray(parsed.to)) {
            incoming[legacyKey] = JSON.stringify(parsed.to);
          }
        } catch {
          // ignore
        }
      }
    };
    syncToLegacy('chaabi_recipients_json', 'chaabi_lld_emails');
    syncToLegacy('wafa_recipients_json', 'wafa_lld_emails');
    const updated = updateSettings(incoming);
    broadcastEvent('sync_needed', { entity: 'settings' });
    res.json({ settings: updated });
  });

  // Backups list & manual trigger & download
  app.get('/api/backups', (_req: Request, res: Response) => {
    const backups = db
      .prepare('SELECT * FROM backups_log ORDER BY created_at DESC, id DESC LIMIT 50')
      .all();
    res.json({ backups });
  });

  app.post('/api/backups', async (_req: Request, res: Response) => {
    try {
      const backup = await createDatabaseBackup('MANUEL');
      res.status(201).json({ backup });
    } catch (err) {
      console.error('[Backup Error]', err);
      res.status(500).json({ error: 'Impossible de créer la sauvegarde.' });
    }
  });

  app.get('/api/backups/:filename/download', (req: Request, res: Response) => {
    const filePath = getBackupFilePath(req.params.filename);
    if (!filePath) {
      res.status(404).json({ error: 'Fichier de sauvegarde introuvable.' });
      return;
    }
    res.download(filePath);
  });

  // Register Repair & Maintenance module routes
  registerRepairRoutes(app);

  // Register Firebase Sync bridge routes
  registerSyncRoutes(app);

  return app;
}

async function main() {
  const app = createApp();

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexPath = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build introuvable. Exécutez npm run build.');
      }
    });
  }

  startScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FlotteContrôle serveur actif sur http://0.0.0.0:${PORT} (Africa/Casablanca)`);
  });
}

// Start server when run directly (not when imported by test runner)
const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]).endsWith('server.ts');
if (isMainModule) {
  main().catch((err) => {
    console.error('Erreur fatale serveur:', err);
    process.exit(1);
  });
}
