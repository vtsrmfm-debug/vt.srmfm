import cron from 'node-cron';
import type { Response } from 'express';
import {
  createDatabaseBackup,
  db,
  getAllSettings,
  logHistory,
  type NotificationRow,
  type VehicleRow,
} from './db.ts';
import {
  buildWhatsAppMessage,
  type CasablancaTime,
  diffDaysYMD,
  formatDateFR,
  getCasablancaNow,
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
  switch (triggerType) {
    case 'J_MINUS_7':
      return `La visite technique du véhicule ${matricule} (${conducteur}) arrive à échéance le ${dateFR}.`;
    case 'J_MINUS_3':
      return `Rappel : la visite technique du véhicule ${matricule} (${conducteur}) est prévue le ${dateFR}.`;
    case 'JOUR_J':
      return `La date prévue pour la visite technique du véhicule ${matricule} (${conducteur}) est arrivée (${dateFR}).`;
    case 'J_PLUS_1':
      return `Bonjour, les informations relatives à la visite technique du véhicule ${matricule} (conducteur : ${conducteur}) nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.`;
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
  }, 60_000);

  // Vérification initiale au démarrage du serveur
  setTimeout(() => {
    try {
      evaluateReminders();
    } catch (err) {
      console.error('[Scheduler Init] Erreur:', err);
    }
  }, 1500);
}
