import cron from 'node-cron';
import type { Response } from 'express';
import {
  createDatabaseBackup,
  db,
  getAllSettings,
  logHistory,
  logRepairHistory,
  type NotificationRow,
  type RepairNotificationRow,
  type RepairRequestRow,
  type VehicleRow,
} from './db.ts';
import {
  buildWhatsAppMessage,
  type CasablancaTime,
  diffDaysYMD,
  formatDateFR,
  getCasablancaNow,
  isValidYMD,
  parseTimeHHMM,
  type TriggerType,
} from './utils.ts';

const sseClients = new Set<Response>();

export function addSseClient(res: Response): void {
  sseClients.add(res);
  res.on('close', () => {
    sseClients.delete(res);
  });
}

export function broadcastEvent(eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(data);
    } catch {
      sseClients.delete(client);
    }
  }
}

function getMotif(
  triggerType: TriggerType,
  matricule: string,
  conducteur: string,
  prochaineVisiteYMD: string
): string {
  const dateFR = formatDateFR(prochaineVisiteYMD);
  const driverLabel = conducteur?.trim() || 'Non renseigné';
  switch (triggerType) {
    case 'J_MINUS_7':
      return `La visite technique du véhicule ${matricule} (${driverLabel}) arrive à échéance le ${dateFR}.`;
    case 'J_MINUS_3':
      return `Rappel : la visite technique du véhicule ${matricule} (${driverLabel}) est prévue le ${dateFR}.`;
    case 'JOUR_J':
      return `La date prévue pour la visite technique du véhicule ${matricule} (${driverLabel}) est arrivée (${dateFR}).`;
    case 'J_PLUS_1':
      return `Bonjour, les informations relatives à la visite technique du véhicule ${matricule} (conducteur : ${driverLabel}) nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.`;
  }
}

export function evaluateReminders(nowOverride?: CasablancaTime): {
  created: NotificationRow[];
  evaluatedAt: CasablancaTime;
} {
  const now = nowOverride ?? getCasablancaNow();
  const currentMinutes = now.hour * 60 + now.minute;
  const vehicles = db.prepare('SELECT * FROM vehicles').all() as VehicleRow[];

  const insertNotifStmt = db.prepare(`
    INSERT OR IGNORE INTO notifications (
      vehicle_id, matricule, conducteur, telephone,
      target_due_date, trigger_type, trigger_date, scheduled_time,
      motif, whatsapp_message, status, sound_played, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?)
  `);

  const created: NotificationRow[] = [];

  const runTx = db.transaction(() => {
    for (const v of vehicles) {
      if (!isValidYMD(v.prochaine_visite)) continue;
      const daysRemaining = diffDaysYMD(now.dateStr, v.prochaine_visite);
      let triggerType: TriggerType | null = null;
      let scheduledTime = '09:00';

      if (daysRemaining === 7 && currentMinutes >= 9 * 60) {
        triggerType = 'J_MINUS_7';
        scheduledTime = '09:00';
      } else if (daysRemaining === 3 && currentMinutes >= 9 * 60) {
        triggerType = 'J_MINUS_3';
        scheduledTime = '09:00';
      } else if (daysRemaining === 0 && currentMinutes >= 15 * 60) {
        triggerType = 'JOUR_J';
        scheduledTime = '15:00';
      } else if (daysRemaining < 0 && currentMinutes >= 9 * 60) {
        triggerType = 'J_PLUS_1';
        scheduledTime = '09:00';
      }

      if (!triggerType) continue;

      const motif = getMotif(
        triggerType,
        v.matricule,
        v.conducteur,
        v.prochaine_visite
      );
      const whatsappMessage = buildWhatsAppMessage(
        triggerType,
        v.matricule,
        v.prochaine_visite
      );

      if (triggerType === 'J_PLUS_1') {
        db.prepare(
          `UPDATE notifications
           SET status = 'SUPERSEDED',
               resolved_action = COALESCE(resolved_action, 'REMPLACEE_NOUVELLE_RELANCE'),
               resolved_at = COALESCE(resolved_at, ?)
           WHERE vehicle_id = ?
             AND target_due_date = ?
             AND trigger_type = 'J_PLUS_1'
             AND trigger_date < ?
             AND status = 'PENDING'`
        ).run(now.iso, v.id, v.prochaine_visite, now.dateStr);
      }

      const info = insertNotifStmt.run(
        v.id,
        v.matricule,
        v.conducteur,
        v.telephone,
        v.prochaine_visite,
        triggerType,
        now.dateStr,
        scheduledTime,
        motif,
        whatsappMessage,
        now.iso
      );

      if (info.changes > 0) {
        const notifRow = db
          .prepare('SELECT * FROM notifications WHERE id = ?')
          .get(info.lastInsertRowid) as NotificationRow;
        created.push(notifRow);
        logHistory(
          v.id,
          v.matricule,
          'NOTIFICATION',
          motif,
          {
            notificationId: notifRow.id,
            triggerType,
            triggerDate: now.dateStr,
            targetDueDate: v.prochaine_visite,
          }
        );
      }
    }
  });

  runTx();

  if (created.length > 0) {
    broadcastEvent('notifications_created', {
      count: created.length,
      notifications: created,
      evaluatedAt: now,
    });
  }

  return { created, evaluatedAt: now };
}

export function evaluateRepairReminders(nowOverride?: CasablancaTime): {
  created: RepairNotificationRow[];
  evaluatedAt: CasablancaTime;
  reminderTime: string;
} {
  const now = nowOverride ?? getCasablancaNow();
  const settings = getAllSettings();
  const parsedTime = parseTimeHHMM(settings.repair_reminder_time, 10, 30);
  const currentMinutes = now.hour * 60 + now.minute;
  const targetMinutes = parsedTime.hour * 60 + parsedTime.minute;

  if (currentMinutes < targetMinutes) {
    return { created: [], evaluatedAt: now, reminderTime: parsedTime.timeStr };
  }

  const activeRequests = db
    .prepare(
      `SELECT * FROM repair_requests
       WHERE status != 'CLOTUREE'
         AND whatsapp_sent_confirmed = 0
         AND proprietaire = 'CHAABI LLD'
         AND status IN ('DEMANDE_TRANSMISE', 'EN_ATTENTE_BC', 'RAPPEL_ENVOYE', 'BC_RECU', 'CONDUCTEUR_A_INFORMER')`
    )
    .all() as RepairRequestRow[];

  const insertRepairNotif = db.prepare(`
    INSERT OR IGNORE INTO repair_notifications (
      repair_request_id, matricule, proprietaire, conducteur, telephone,
      reminder_phase, trigger_date, scheduled_time, message, status, sound_played, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?)
  `);

  const created: RepairNotificationRow[] = [];

  const runTx = db.transaction(() => {
    for (const req of activeRequests) {
      const createdDate = req.created_at.slice(0, 10);
      if (createdDate > now.dateStr) continue;

      const phase: 'ATTENTE_BC' | 'ACTION_WHATSAPP' =
        req.bc_received === 0 ? 'ATTENTE_BC' : 'ACTION_WHATSAPP';

      if (
        phase === 'ATTENTE_BC' &&
        createdDate === now.dateStr &&
        req.created_at.slice(11, 16) > parsedTime.timeStr
      ) {
        continue;
      }

      const message =
        phase === 'ATTENTE_BC'
          ? `RAPPEL : Vérifier la réception du bon de commande pour la réparation du véhicule ${req.matricule}.`
          : `ACTION REQUISE : Envoyer le bon de commande ou les instructions au conducteur du véhicule ${req.matricule}.`;

      // Supersede older PENDING reminders from previous days or previous phase
      db.prepare(
        `UPDATE repair_notifications
         SET status = 'SUPERSEDED',
             resolved_at = COALESCE(resolved_at, ?)
         WHERE repair_request_id = ?
           AND status = 'PENDING'
           AND (trigger_date < ? OR reminder_phase != ?)`
      ).run(now.iso, req.id, now.dateStr, phase);

      const info = insertRepairNotif.run(
        req.id,
        req.matricule,
        req.proprietaire,
        req.conducteur,
        req.telephone,
        phase,
        now.dateStr,
        parsedTime.timeStr,
        message,
        now.iso
      );

      if (info.changes > 0) {
        const notifRow = db
          .prepare('SELECT * FROM repair_notifications WHERE id = ?')
          .get(info.lastInsertRowid) as RepairNotificationRow;
        created.push(notifRow);

        db.prepare(
          'UPDATE repair_requests SET last_reminded_date = ?, updated_at = ? WHERE id = ?'
        ).run(now.dateStr, now.iso, req.id);

        logRepairHistory(
          req.id,
          req.request_number,
          req.matricule,
          phase === 'ATTENTE_BC' ? 'RAPPEL_BC' : 'RAPPEL_WHATSAPP',
          message,
          {
            notificationId: notifRow.id,
            triggerDate: now.dateStr,
            scheduledTime: parsedTime.timeStr,
            phase,
          }
        );
      }
    }
  });

  runTx();

  if (created.length > 0) {
    broadcastEvent('repair_notifications_created', {
      count: created.length,
      notifications: created,
      evaluatedAt: now,
    });
  }

  return { created, evaluatedAt: now, reminderTime: parsedTime.timeStr };
}

let schedulerStarted = false;

export function startScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // 09:00 Africa/Casablanca — J-7, J-3, et relances quotidiennes J+1+
  cron.schedule(
    '0 9 * * *',
    () => {
      try {
        evaluateReminders();
      } catch (err) {
        console.error('[Scheduler 09:00] Erreur:', err);
      }
    },
    { timezone: 'Africa/Casablanca' }
  );

  // 10:30 Africa/Casablanca — Rappels quotidiens demandes de réparation / bon de commande
  cron.schedule(
    '30 10 * * *',
    () => {
      try {
        evaluateRepairReminders();
      } catch (err) {
        console.error('[Scheduler 10:30 Réparations] Erreur:', err);
      }
    },
    { timezone: 'Africa/Casablanca' }
  );

  // 15:00 Africa/Casablanca — Jour J
  cron.schedule(
    '0 15 * * *',
    () => {
      try {
        evaluateReminders();
      } catch (err) {
        console.error('[Scheduler 15:00] Erreur:', err);
      }
    },
    { timezone: 'Africa/Casablanca' }
  );

  // 23:55 Africa/Casablanca — Sauvegarde automatique quotidienne de la base
  cron.schedule(
    '55 23 * * *',
    async () => {
      try {
        const settings = getAllSettings();
        if (settings.auto_backup_enabled === 'true') {
          await createDatabaseBackup('AUTO');
        }
      } catch (err) {
        console.error('[Scheduler Backup] Erreur:', err);
      }
    },
    { timezone: 'Africa/Casablanca' }
  );

  // Rattrapage toutes les 60 secondes (protégé par contrainte UNIQUE contre les doublons)
  setInterval(() => {
    try {
      evaluateReminders();
    } catch (err) {
      console.error('[Scheduler Sweep] Erreur:', err);
    }
    try {
      evaluateRepairReminders();
    } catch (err) {
      console.error('[Scheduler Repair Sweep] Erreur:', err);
    }
  }, 60_000);

  // Vérification initiale au démarrage du serveur
  setTimeout(() => {
    try {
      evaluateReminders();
    } catch (err) {
      console.error('[Scheduler Init] Erreur:', err);
    }
    try {
      evaluateRepairReminders();
    } catch (err) {
      console.error('[Scheduler Repair Init] Erreur:', err);
    }
  }, 1500);
}
