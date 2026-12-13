import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  type AuthenticatedRequest,
  authenticateUser,
  checkLoginRateLimit,
  consumeSseTicket,
  createSessionToken,
  createSseTicket,
  extractBearerToken,
  recordLoginAttempt,
  requireAuth,
  revokeSessionToken,
  verifySessionToken,
} from './server/auth.ts';
import {
  createDatabaseBackup,
  db,
  getAllSettings,
  getBackupFilePath,
  logHistory,
  type NotificationRow,
  updateSettings,
  type VehicleRow,
} from './server/db.ts';
import {
  buildTemplateExcelBuffer,
  buildVehiclesExcelBuffer,
  parseVehiclesExcelBuffer,
} from './server/excel.ts';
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

function enrichVehicle(v: VehicleRow, todayYMD: string, settings: Record<string, string>) {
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
  app.use(express.json({ limit: '5mb' }));

  // Authentication endpoints (public login, authenticated session/logout/ticket)
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
    if (!checkLoginRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Trop de tentatives de connexion. Veuillez patienter quelques minutes.',
      });
      return;
    }

    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      res.status(400).json({
        error: 'Veuillez saisir votre nom d’utilisateur et votre mot de passe.',
      });
      return;
    }

    const valid = authenticateUser(username, password);
    recordLoginAttempt(clientIp, valid);

    if (!valid) {
      res.status(401).json({
        error: 'Nom d’utilisateur ou mot de passe incorrect.',
      });
      return;
    }

    const token = createSessionToken(username);
    res.json({ token, username });
  });

  app.post('/api/auth/logout', requireAuth, (req: Request, res: Response) => {
    revokeSessionToken(extractBearerToken(req));
    res.json({ loggedOut: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ username: req.authUser });
  });

  app.post('/api/auth/sse-ticket', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const ticket = createSseTicket(req.authUser || 'user');
    res.json({ ticket });
  });

  // SSE endpoint for real-time server-triggered notifications (Bearer or single-use ticket)
  app.get('/api/events', (req: Request, res: Response) => {
    const bearerUser = verifySessionToken(extractBearerToken(req));
    const ticketParam = typeof req.query.ticket === 'string' ? req.query.ticket : null;
    const ticketUser = bearerUser ? null : consumeSseTicket(ticketParam);
    if (!bearerUser && !ticketUser) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ now: getCasablancaNow() })}\n\n`);
    addSseClient(res);
  });

  // Require valid authentication for all remaining /api/* endpoints
  app.use('/api', requireAuth);

  // Dashboard summary & full state bootstrap
  app.get('/api/dashboard', (_req: Request, res: Response) => {
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY prochaine_visite ASC, matricule ASC')
      .all() as VehicleRow[];

    const enriched = rows.map((v) => enrichVehicle(v, now.dateStr, settings));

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

    res.json({
      now,
      stats,
      vehicles: enriched,
      pendingNotifications,
      settings,
    });
  });

  // List vehicles
  app.get('/api/vehicles', (_req: Request, res: Response) => {
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY prochaine_visite ASC, matricule ASC')
      .all() as VehicleRow[];

    res.json({
      now,
      vehicles: rows.map((v) => enrichVehicle(v, now.dateStr, settings)),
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
    const conducteur = String(body.conducteur ?? '').trim();
    const telephone = String(body.telephone ?? '').trim();
    const derniereVisite = parseFlexibleDate(body.derniere_visite);
    const prochaineVisite = parseFlexibleDate(body.prochaine_visite);
    const notes = String(body.notes ?? '').trim();

    if (!matricule || !marqueModele || !conducteur || !telephone) {
      res.status(400).json({
        error: 'Veuillez renseigner le matricule, la marque/modèle, le conducteur et le téléphone.',
      });
      return;
    }
    if (!derniereVisite || !prochaineVisite) {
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

    const now = getCasablancaNow();
    const info = db
      .prepare(
        `INSERT INTO vehicles (
          matricule, marque_modele, conducteur, telephone,
          derniere_visite, prochaine_visite, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        matricule,
        marqueModele,
        conducteur,
        telephone,
        derniereVisite,
        prochaineVisite,
        notes,
        now.iso,
        now.iso
      );

    const vehicleId = Number(info.lastInsertRowid);
    logHistory(
      vehicleId,
      matricule,
      'CREATION',
      `Véhicule ${matricule} (${marqueModele}) ajouté manuellement — Conducteur : ${conducteur}`,
      { derniere_visite: derniereVisite, prochaine_visite: prochaineVisite }
    );

    evaluateReminders();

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
    const conducteur = String(body.conducteur ?? existing.conducteur).trim();
    const telephone = String(body.telephone ?? existing.telephone).trim();
    const derniereVisite = parseFlexibleDate(body.derniere_visite ?? existing.derniere_visite);
    const prochaineVisite = parseFlexibleDate(body.prochaine_visite ?? existing.prochaine_visite);
    const notes = String(body.notes ?? existing.notes ?? '').trim();

    if (!matricule || !marqueModele || !conducteur || !telephone || !derniereVisite || !prochaineVisite) {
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

    const now = getCasablancaNow();
    const datesChanged =
      derniereVisite !== existing.derniere_visite ||
      prochaineVisite !== existing.prochaine_visite;

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE vehicles SET
          matricule = ?, marque_modele = ?, conducteur = ?, telephone = ?,
          derniere_visite = ?, prochaine_visite = ?,
          updated_dates_at = ?, last_relance_date = ?, notes = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        matricule,
        marqueModele,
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
            conducteur: existing.conducteur,
            derniere_visite: existing.derniere_visite,
            prochaine_visite: existing.prochaine_visite,
          },
          next: {
            matricule,
            conducteur,
            derniere_visite: derniereVisite,
            prochaine_visite: prochaineVisite,
          },
        }
      );
    });

    tx();
    evaluateReminders();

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
    logHistory(
      null,
      existing.matricule,
      'SUPPRESSION',
      `Véhicule ${existing.matricule} (${existing.marque_modele}) supprimé`
    );
    res.json({ deleted: true });
  });

  // Excel import (preview or commit)
  app.post('/api/import-excel', upload.single('file'), (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Aucun fichier Excel fourni.' });
      return;
    }

    const mode = req.query.mode === 'preview' ? 'preview' : 'commit';
    const parsed = parseVehiclesExcelBuffer(req.file.buffer);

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
        matricule, marque_modele, conducteur, telephone,
        derniere_visite, prochaine_visite, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE vehicles SET
        marque_modele = ?, conducteur = ?, telephone = ?,
        derniere_visite = ?, prochaine_visite = ?, updated_at = ?
      WHERE id = ?
    `);

    const tx = db.transaction(() => {
      for (const row of parsed.validRows) {
        const existing = findStmt.get(row.matricule) as VehicleRow | undefined;
        if (existing) {
          updateStmt.run(
            row.marque_modele,
            row.conducteur,
            row.telephone,
            row.derniere_visite,
            row.prochaine_visite,
            now.iso,
            existing.id
          );
          if (existing.prochaine_visite !== row.prochaine_visite) {
            db.prepare(
              `UPDATE notifications
               SET status = 'SUPERSEDED', resolved_action = 'CYCLE_REINITIALISE', resolved_at = ?
               WHERE vehicle_id = ? AND status IN ('PENDING', 'WHATSAPP_SENT')`
            ).run(now.iso, existing.id);
          }
          updated++;
        } else {
          const info = insertStmt.run(
            row.matricule,
            row.marque_modele,
            row.conducteur,
            row.telephone,
            row.derniere_visite,
            row.prochaine_visite,
            now.iso,
            now.iso
          );
          logHistory(
            Number(info.lastInsertRowid),
            row.matricule,
            'IMPORT_EXCEL',
            `Importation Excel : véhicule ${row.matricule} intégré (${row.conducteur})`,
            {
              derniere_visite: row.derniere_visite,
              prochaine_visite: row.prochaine_visite,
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
    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY prochaine_visite ASC, matricule ASC')
      .all() as VehicleRow[];

    const enriched = rows.map((v) => enrichVehicle(v, now.dateStr, settings));
    const buffer = buildVehiclesExcelBuffer(enriched);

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
    const buffer = buildTemplateExcelBuffer();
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
    const updated = updateSettings(req.body ?? {});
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
