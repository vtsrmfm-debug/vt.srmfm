import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  clearSyncDeletion,
  db,
  generateNextRequestNumber,
  getAllSettings,
  getAvisDir,
  getAvisFilePath,
  getBonCommandeFilePath,
  getBonsCommandeDir,
  getRepairInterventions,
  getRepairQuotes,
  getRepairRecipientsByOwner,
  logRepairHistory,
  recordSyncDeletion,
  type RepairNotificationRow,
  type RepairRecipientConfig,
  type RepairRequestRow,
  type RepairStatusCode,
  type VehicleRow,
} from './db.ts';
import { buildEmlDraftBuffer } from './eml.ts';
import { generateAvisEntretienPdfBuffer } from './pdf.ts';
import { broadcastEvent, evaluateRepairReminders } from './scheduler.ts';
import { buildRepairOutlookBodyHtml, isWafaTireOnlyRequest } from '../shared/messages.ts';
import {
  buildMrougeAvisOutlookBody,
  buildMrougeAvisOutlookSubject,
  buildOutlookWebComposeUrl,
  buildRepairMailtoUrl,
  buildRepairOutlookBody,
  buildRepairOutlookSubject,
  buildRepairReminderOutlookSubject,
  buildRepairWhatsAppMessage,
  buildWhatsAppUrl,
  getCasablancaNow,
  isTireChangeIntervention,
  isValidYMD,
} from './utils.ts';

const ALLOWED_BC_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.doc',
  '.docx',
]);

const SAFE_MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const uploadBc = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const uploadSignedAvis = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

export const REPAIR_STATUS_LABELS: Record<RepairStatusCode, string> = {
  DEMANDE_ENREGISTREE: 'Demande enregistrée',
  DEMANDE_TRANSMISE: 'Demande transmise',
  EN_ATTENTE_BC: 'En attente du bon de commande',
  EN_ATTENTE_REPONSE: 'En attente de réponse',
  RAPPEL_ENVOYE: 'Rappel envoyé',
  BC_RECU: 'Bon de commande reçu',
  CONDUCTEUR_A_INFORMER: 'Conducteur à informer',
  CONDUCTEUR_INFORME: 'Conducteur informé',
  PRESTATAIRE_RENSEIGNE: 'Prestataire renseigné',
  DESCRIPTION_ENREGISTREE: 'Description des interventions enregistrée',
  DEVIS_EN_COURS: 'Devis en cours de remplissage',
  AVIS_ETABLI: "Avis d'entretien établi",
  AVIS_TRANSMIS: 'Avis transmis au service régional',
  EN_ATTENTE_OT: "En attente de l'OT",
  OT_RECU: 'OT reçu',
  REPARATION_EN_COURS: 'Réparation en cours',
  WHATSAPP_A_ENVOYER: 'Conducteur à informer',
  ORIENTE_PRESTATAIRE: 'Conducteur informé',
  CLOTUREE: 'Procédure clôturée',
};

export type NormalizedOwner = 'CHAABI LLD' | 'WAFA LLD' | 'M-ROUGE';

export function normalizeOwnerValue(raw: string | undefined): NormalizedOwner | '' {
  const val = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  if (!val) return '';
  if (val.includes('CHAABI')) return 'CHAABI LLD';
  if (val.includes('WAFA')) return 'WAFA LLD';
  if (val === 'M-ROUGE' || val === 'M ROUGE' || val === 'MROUGE' || val.includes('ROUGE')) {
    return 'M-ROUGE';
  }
  return '';
}

export function resolvePublicBaseUrl(
  req: Request | null,
  settings: Record<string, string>
): string {
  const configured = String(settings.app_public_url || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\/[^/\s]+/i.test(configured)) {
    return configured;
  }
  if (req) {
    const protoHeader = req.get('x-forwarded-proto');
    const proto = (protoHeader ? protoHeader.split(',')[0] : req.protocol || 'http')
      .trim()
      .toLowerCase();
    const hostHeader = req.get('x-forwarded-host') || req.get('host');
    const host = hostHeader ? hostHeader.split(',')[0].trim() : '';
    if (host && (proto === 'http' || proto === 'https')) {
      return `${proto}://${host}`;
    }
  }
  return '';
}

export function resolveRecipientsForOwner(
  proprietaire: string,
  settings: Record<string, string>
): RepairRecipientConfig {
  return getRepairRecipientsByOwner(proprietaire, settings);
}

function buildOutlookContentForRequest(
  r: RepairRequestRow,
  isReminder = false
): { subject: string; body: string; bodyHtml?: string } {
  const owner = normalizeOwnerValue(r.proprietaire) || r.proprietaire;
  if (owner === 'M-ROUGE') {
    return {
      subject: buildMrougeAvisOutlookSubject(r.matricule),
      body: buildMrougeAvisOutlookBody(r.matricule),
    };
  }
  const bodyParams = {
    matricule: r.matricule,
    natureIntervention: r.nature_intervention,
    tireReference: isTireChangeIntervention(r.nature_intervention)
      ? r.tire_reference
      : '',
    kilometrage: r.kilometrage,
    affectation: r.affectation,
    conducteur: r.conducteur,
    telephone: r.telephone,
    isReminder,
    awaitingResponse: isWafaTireOnlyRequest(r.proprietaire, r.nature_intervention),
  };
  return {
    subject: isReminder
      ? buildRepairReminderOutlookSubject(r.matricule)
      : buildRepairOutlookSubject(r.matricule),
    body: buildRepairOutlookBody(bodyParams),
    bodyHtml: buildRepairOutlookBodyHtml(bodyParams),
  };
}

export function enrichRepairRequest(
  r: RepairRequestRow,
  settings: Record<string, string>,
  baseUrl: string
) {
  const countryCode = settings.default_country_code || '212';
  const recipientConfig = resolveRecipientsForOwner(r.proprietaire, settings);
  const { subject: outlookSubject, body: outlookBody } = buildOutlookContentForRequest(
    r,
    false
  );
  const { subject: outlookReminderSubject, body: outlookReminderBody } =
    buildOutlookContentForRequest(r, true);

  const outlookMailtoUrl = buildRepairMailtoUrl({
    recipients: recipientConfig.to,
    cc: recipientConfig.cc,
    bcc: recipientConfig.bcc,
    subject: outlookSubject,
    body: outlookBody,
  });
  const outlookWebUrl = buildOutlookWebComposeUrl({
    recipients: recipientConfig.to,
    cc: recipientConfig.cc,
    bcc: recipientConfig.bcc,
    subject: outlookSubject,
    body: outlookBody,
  });
  const outlookReminderMailtoUrl = buildRepairMailtoUrl({
    recipients: recipientConfig.to,
    cc: recipientConfig.cc,
    bcc: recipientConfig.bcc,
    subject: outlookReminderSubject,
    body: outlookReminderBody,
  });
  const outlookReminderWebUrl = buildOutlookWebComposeUrl({
    recipients: recipientConfig.to,
    cc: recipientConfig.cc,
    bcc: recipientConfig.bcc,
    subject: outlookReminderSubject,
    body: outlookReminderBody,
  });

  const hasDocument = Boolean(r.bc_token && r.bc_filename);
  const bcRelativePath = hasDocument ? `/api/repairs/bon-commande/${r.bc_token}` : null;
  const bcDownloadUrl =
    bcRelativePath && baseUrl ? `${baseUrl}${bcRelativePath}` : bcRelativePath;

  const hasSignedAvis = Boolean(r.signed_avis_token && r.signed_avis_filename);
  const signedAvisRelativePath = hasSignedAvis
    ? `/api/repairs/avis-doc/${r.signed_avis_token}`
    : null;

  const whatsappMessage = buildRepairWhatsAppMessage({
    proprietaire: r.proprietaire,
    matricule: r.matricule,
    prestataire: r.prestataire,
  });
  const whatsappUrl = buildWhatsAppUrl(r.telephone, whatsappMessage, countryCode);

  const isMrouge = normalizeOwnerValue(r.proprietaire) === 'M-ROUGE';
  const interventions = isMrouge ? getRepairInterventions(r.id) : [];
  const quotes = isMrouge ? getRepairQuotes(r.id) : [];

  return {
    ...r,
    statusLabel: REPAIR_STATUS_LABELS[r.status] ?? r.status,
    outlookRecipientConfig: recipientConfig,
    outlookRecipients: recipientConfig.to,
    outlookCc: recipientConfig.cc,
    outlookBcc: recipientConfig.bcc,
    outlookSubject,
    outlookReminderSubject,
    outlookMailtoUrl,
    outlookWebUrl,
    outlookReminderMailtoUrl,
    outlookReminderWebUrl,
    hasDocument,
    bcRelativePath,
    bcDownloadUrl,
    hasSignedAvis,
    signedAvisRelativePath,
    avisPdfPath: `/api/repairs/${r.id}/avis-pdf`,
    whatsappUrl,
    interventions,
    quotes,
  };
}

export function getRepairDashboardSummary(
  settings: Record<string, string>,
  req: Request | null
) {
  const rows = db
    .prepare('SELECT * FROM repair_requests ORDER BY created_at DESC, id DESC')
    .all() as RepairRequestRow[];

  const activeRows = rows.filter((r) => r.status !== 'CLOTUREE');
  const closedRows = rows.filter((r) => r.status === 'CLOTUREE');

  const repairStats = {
    total: rows.length,
    pendingBc: activeRows.filter(
      (r) =>
        r.status === 'EN_ATTENTE_BC' ||
        r.status === 'DEMANDE_TRANSMISE' ||
        r.status === 'RAPPEL_ENVOYE'
    ).length,
    bcReceived: activeRows.filter((r) => r.bc_received === 1).length,
    toSendWhatsapp: activeRows.filter(
      (r) =>
        r.whatsapp_sent_confirmed === 0 &&
        (r.status === 'BC_RECU' ||
          r.status === 'CONDUCTEUR_A_INFORMER' ||
          r.status === 'PRESTATAIRE_RENSEIGNE' ||
          r.status === 'WHATSAPP_A_ENVOYER')
    ).length,
    oriented: activeRows.filter(
      (r) =>
        r.status === 'ORIENTE_PRESTATAIRE' ||
        r.status === 'CONDUCTEUR_INFORME' ||
        r.status === 'REPARATION_EN_COURS'
    ).length,
    closed: closedRows.length,
    activeCount: activeRows.length,
    chaabiActive: activeRows.filter((r) => normalizeOwnerValue(r.proprietaire) === 'CHAABI LLD')
      .length,
    wafaActive: activeRows.filter((r) => normalizeOwnerValue(r.proprietaire) === 'WAFA LLD')
      .length,
    mrougeActive: activeRows.filter((r) => normalizeOwnerValue(r.proprietaire) === 'M-ROUGE')
      .length,
  };

  const pendingRepairNotifications = db
    .prepare(
      `SELECT * FROM repair_notifications
       WHERE status = 'PENDING'
       ORDER BY trigger_date ASC, id ASC`
    )
    .all() as RepairNotificationRow[];

  const baseUrl = resolvePublicBaseUrl(req, settings);
  const requests = rows.map((r) => enrichRepairRequest(r, settings, baseUrl));

  return {
    repairStats,
    pendingRepairNotifications,
    requests,
  };
}

async function resolveMrougeAttachment(
  repair: RepairRequestRow,
  settings: Record<string, string>
): Promise<{ filename: string; contentType: string; buffer: Buffer }> {
  if (repair.signed_avis_filename) {
    const filePath = getAvisFilePath(repair.signed_avis_filename);
    if (filePath && fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      const filename =
        repair.signed_avis_original_name ||
        `Avis_Entretien_Signe_${repair.matricule}_${repair.request_number}.pdf`;
      return {
        filename,
        contentType: repair.signed_avis_mime_type || 'application/pdf',
        buffer,
      };
    }
  }

  const interventions = getRepairInterventions(repair.id);
  const quotes = getRepairQuotes(repair.id);
  const pdfBuffer = await generateAvisEntretienPdfBuffer({
    request: repair,
    interventions,
    quotes,
    companyName: settings.company_name || 'Parc Automobile',
  });
  return {
    filename: `Avis_Entretien_${repair.matricule}_${repair.request_number}.pdf`,
    contentType: 'application/pdf',
    buffer: pdfBuffer,
  };
}

export function registerRepairRoutes(app: Express): void {
  // List all repair requests + stats + active repair notifications
  app.get('/api/repairs', (req: Request, res: Response) => {
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const summary = getRepairDashboardSummary(settings, req);
    res.json({
      now,
      settings,
      stats: summary.repairStats,
      requests: summary.requests,
      pendingNotifications: summary.pendingRepairNotifications,
    });
  });

  // Storage info for settings view
  app.get('/api/repairs-storage-info', (_req: Request, res: Response) => {
    const settings = getAllSettings();
    const dir = getBonsCommandeDir(settings);
    let fileCount = 0;
    let totalBytes = 0;
    try {
      const files = fs.readdirSync(dir);
      for (const f of files) {
        const resolved = path.resolve(dir, f);
        if (resolved.startsWith(dir + path.sep) && fs.statSync(resolved).isFile()) {
          fileCount++;
          totalBytes += fs.statSync(resolved).size;
        }
      }
    } catch {
      // ignore read errors
    }
    res.json({
      subfolder: settings.repair_storage_subfolder || 'bons-commande',
      resolvedDir: `data/${path.basename(dir)}`,
      fileCount,
      totalBytes,
    });
  });

  // Serve signed M-Rouge Avis PDF
  app.get('/api/repairs/avis-doc/:token', (req: Request, res: Response) => {
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{24,64}$/.test(token)) {
      res.status(400).send('Lien de document invalide.');
      return;
    }

    const repair = db
      .prepare('SELECT * FROM repair_requests WHERE signed_avis_token = ?')
      .get(token) as RepairRequestRow | undefined;
    if (!repair || !repair.signed_avis_filename) {
      res.status(404).send("Avis d'entretien signé introuvable.");
      return;
    }

    const filePath = getAvisFilePath(repair.signed_avis_filename);
    if (!filePath) {
      res.status(404).send('Le fichier est introuvable sur le serveur.');
      return;
    }

    const mime = repair.signed_avis_mime_type || 'application/pdf';
    const displayName = (
      repair.signed_avis_original_name ||
      `avis_entretien_signe_${repair.matricule}.pdf`
    ).replace(/["\r\n]/g, '_');
    const forceDownload = req.query.download === '1';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename="${displayName}"`
    );
    res.sendFile(filePath);
  });

  // Public download route for Bon de commande (via WhatsApp link or drawer)
  app.get('/api/repairs/bon-commande/:token', (req: Request, res: Response) => {
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{24,64}$/.test(token)) {
      res.status(400).send('Lien de document invalide.');
      return;
    }

    const repair = db
      .prepare('SELECT * FROM repair_requests WHERE bc_token = ?')
      .get(token) as RepairRequestRow | undefined;
    if (!repair || !repair.bc_filename) {
      res.status(404).send('Bon de commande introuvable.');
      return;
    }

    const filePath = getBonCommandeFilePath(repair.bc_filename);
    if (!filePath) {
      res.status(404).send('Le document demandé est introuvable sur le serveur.');
      return;
    }

    const mime = repair.bc_mime_type || 'application/octet-stream';
    const displayName = (repair.bc_original_name || `bon_commande_${repair.matricule}.pdf`)
      .replace(/["\r\n]/g, '_');
    const forceDownload = req.query.download === '1';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename="${displayName}"`
    );
    res.sendFile(filePath);
  });

  // Single repair request + chronological history + interventions + quotes
  app.get('/api/repairs/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant de demande invalide.' });
      return;
    }

    const row = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Demande de réparation introuvable.' });
      return;
    }

    const settings = getAllSettings();
    const baseUrl = resolvePublicBaseUrl(req, settings);
    const history = db
      .prepare(
        'SELECT * FROM repair_history_logs WHERE repair_request_id = ? ORDER BY created_at DESC, id DESC'
      )
      .all(id);
    const notifications = db
      .prepare(
        'SELECT * FROM repair_notifications WHERE repair_request_id = ? ORDER BY created_at DESC, id DESC'
      )
      .all(id);

    res.json({
      request: enrichRepairRequest(row, settings, baseUrl),
      history,
      notifications,
    });
  });

  // Create repair request (Part 1: status starts at DEMANDE_ENREGISTREE)
  app.post('/api/repairs', (req: Request, res: Response) => {
    const body = req.body ?? {};
    const matricule = String(body.matricule ?? '').trim().toUpperCase();
    const matchedVehicle = matricule
      ? (db.prepare('SELECT * FROM vehicles WHERE matricule = ?').get(matricule) as
          | VehicleRow
          | undefined)
      : undefined;

    const marqueModele = String(
      body.marque_modele ?? matchedVehicle?.marque_modele ?? ''
    ).trim();
    const rawOwner = String(
      body.proprietaire || matchedVehicle?.proprietaire || ''
    ).trim();
    const proprietaire = normalizeOwnerValue(rawOwner);
    const affectation = String(
      body.affectation ?? matchedVehicle?.affectation ?? ''
    ).trim();
    const conducteur = String(
      body.conducteur ?? matchedVehicle?.conducteur ?? ''
    ).trim();
    const telephone = String(
      body.telephone ?? matchedVehicle?.telephone ?? ''
    ).trim();
    const natureIntervention = String(body.nature_intervention ?? '').trim();
    const isTire = isTireChangeIntervention(natureIntervention);
    const tireReference = isTire ? String(body.tire_reference ?? '').trim() : '';
    const rawKm = Number(body.kilometrage);
    const notes = String(body.notes ?? '').trim();

    if (!matricule || !marqueModele || !conducteur || !telephone || !natureIntervention) {
      res.status(400).json({
        error:
          'Veuillez renseigner le matricule, le véhicule, le conducteur, le téléphone et l’entretien demandé.',
      });
      return;
    }
    if (!proprietaire) {
      res.status(400).json({
        error:
          'Le propriétaire du véhicule doit être CHAABI LLD, WAFA LLD ou M-ROUGE. Veuillez vérifier la fiche du véhicule.',
      });
      return;
    }
    if (isTire && !tireReference) {
      res.status(400).json({
        error: 'Veuillez saisir la référence des pneus (Réf. :) pour un changement de pneus.',
      });
      return;
    }
    if (!Number.isFinite(rawKm) || rawKm < 0) {
      res.status(400).json({
        error: 'Veuillez saisir un kilométrage valide.',
      });
      return;
    }

    const kilometrage = Math.round(rawKm);
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const vehicleId = matchedVehicle ? matchedVehicle.id : null;
    const yearStr = now.dateStr.slice(0, 4);
    const requestNumber = generateNextRequestNumber(yearStr);
    const recipientCfg = resolveRecipientsForOwner(proprietaire, settings);

    const syncUid = crypto.randomUUID();
    let createdId = 0;
    const tx = db.transaction(() => {
      if (matchedVehicle) {
        const nextProp = matchedVehicle.proprietaire || proprietaire;
        const nextAff = matchedVehicle.affectation || affectation;
        if (nextProp !== matchedVehicle.proprietaire || nextAff !== matchedVehicle.affectation) {
          db.prepare(
            'UPDATE vehicles SET proprietaire = ?, affectation = ?, updated_at = ? WHERE id = ?'
          ).run(nextProp, nextAff, now.iso, matchedVehicle.id);
        }
      }

      const info = db
        .prepare(
          `INSERT INTO repair_requests (
            sync_uid, request_number, vehicle_id, matricule, marque_modele, proprietaire, affectation,
            conducteur, telephone, nature_intervention, tire_reference, kilometrage, notes, status,
            outlook_recipients, outlook_cc, outlook_bcc, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DEMANDE_ENREGISTREE', ?, ?, ?, ?, ?)`
        )
        .run(
          syncUid,
          requestNumber,
          vehicleId,
          matricule,
          marqueModele,
          proprietaire,
          affectation,
          conducteur,
          telephone,
          natureIntervention,
          tireReference,
          kilometrage,
          notes,
          JSON.stringify(recipientCfg.to),
          JSON.stringify(recipientCfg.cc),
          JSON.stringify(recipientCfg.bcc),
          now.iso,
          now.iso
        );

      createdId = Number(info.lastInsertRowid);
      clearSyncDeletion('repairRequest', syncUid);

      logRepairHistory(
        createdId,
        requestNumber,
        matricule,
        'CREATION',
        `Demande ${requestNumber} enregistrée pour ${matricule} (${proprietaire}) — ${natureIntervention}${isTire ? ` [Réf. : ${tireReference}]` : ''} (${kilometrage} km).`,
        {
          proprietaire,
          affectation,
          conducteur,
          telephone,
          natureIntervention,
          tireReference: isTire ? tireReference : undefined,
          kilometrage,
        }
      );
    });

    tx();
    broadcastEvent('repairs_updated', { repairId: createdId });

    const created = db
      .prepare('SELECT * FROM repair_requests WHERE id = ?')
      .get(createdId) as RepairRequestRow;
    const baseUrl = resolvePublicBaseUrl(req, settings);
    res.status(201).json({
      request: enrichRepairRequest(created, settings, baseUrl),
    });
  });

  // Update repair request details
  app.put('/api/repairs/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant de demande invalide.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const body = req.body ?? {};
    const matricule = String(body.matricule ?? existing.matricule).trim().toUpperCase();
    const matchedVehicle = db
      .prepare('SELECT * FROM vehicles WHERE matricule = ?')
      .get(matricule) as VehicleRow | undefined;

    const marqueModele = String(
      body.marque_modele ?? matchedVehicle?.marque_modele ?? existing.marque_modele
    ).trim();
    const proprietaire = normalizeOwnerValue(
      String(body.proprietaire ?? existing.proprietaire)
    );
    const affectation = String(body.affectation ?? existing.affectation).trim();
    const conducteur = String(body.conducteur ?? existing.conducteur).trim();
    const telephone = String(body.telephone ?? existing.telephone).trim();
    const natureIntervention = String(
      body.nature_intervention ?? existing.nature_intervention
    ).trim();
    const isTire = isTireChangeIntervention(natureIntervention);
    const tireReference = isTire
      ? String(body.tire_reference ?? existing.tire_reference ?? '').trim()
      : '';
    const rawKm =
      body.kilometrage !== undefined ? Number(body.kilometrage) : existing.kilometrage;
    const prestataire = String(body.prestataire ?? existing.prestataire ?? '').trim();
    const notes = String(body.notes ?? existing.notes ?? '').trim();

    if (!matricule || !marqueModele || !conducteur || !telephone || !natureIntervention) {
      res.status(400).json({ error: 'Informations de la demande incomplètes.' });
      return;
    }
    if (!proprietaire) {
      res.status(400).json({
        error: 'Propriétaire invalide (CHAABI LLD, WAFA LLD ou M-ROUGE).',
      });
      return;
    }
    if (isTire && !tireReference) {
      res.status(400).json({
        error: 'Veuillez saisir la référence des pneus (Réf. :) pour un changement de pneus.',
      });
      return;
    }
    if (!Number.isFinite(rawKm) || rawKm < 0) {
      res.status(400).json({ error: 'Kilométrage invalide.' });
      return;
    }

    const kilometrage = Math.round(rawKm);
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const recipientCfg = resolveRecipientsForOwner(proprietaire, settings);

    let nextStatus = existing.status;
    if (
      proprietaire === 'WAFA LLD' &&
      !isWafaTireOnlyRequest(proprietaire, natureIntervention) &&
      prestataire &&
      existing.status === 'DEMANDE_ENREGISTREE'
    ) {
      nextStatus = 'PRESTATAIRE_RENSEIGNE';
    }

    db.prepare(
      `UPDATE repair_requests SET
        vehicle_id = ?, matricule = ?, marque_modele = ?, proprietaire = ?, affectation = ?,
        conducteur = ?, telephone = ?, nature_intervention = ?, tire_reference = ?, kilometrage = ?,
        prestataire = ?, notes = ?, status = ?, outlook_recipients = ?, outlook_cc = ?, outlook_bcc = ?, updated_at = ?
       WHERE id = ?`
    ).run(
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
      nextStatus,
      JSON.stringify(recipientCfg.to),
      JSON.stringify(recipientCfg.cc),
      JSON.stringify(recipientCfg.bcc),
      now.iso,
      id
    );

    logRepairHistory(
      id,
      existing.request_number,
      matricule,
      'MODIFICATION',
      `Demande ${existing.request_number} modifiée (${natureIntervention}${isTire ? `, Réf. : ${tireReference}` : ''}, ${kilometrage} km).`
    );

    broadcastEvent('repairs_updated', { repairId: id });
    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // Save Wafa LLD Prestataire (Part 3.2)
  app.post('/api/repairs/:id/prestataire', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    const prestataire = String(req.body?.prestataire ?? '').trim();
    if (!prestataire) {
      res.status(400).json({ error: 'Veuillez renseigner le nom du prestataire.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const nextStatus: RepairStatusCode =
      existing.status === 'CLOTUREE' || existing.status === 'CONDUCTEUR_INFORME'
        ? existing.status
        : 'PRESTATAIRE_RENSEIGNE';

    db.prepare(
      `UPDATE repair_requests SET prestataire = ?, status = ?, updated_at = ? WHERE id = ?`
    ).run(prestataire, nextStatus, now.iso, id);

    logRepairHistory(
      id,
      existing.request_number,
      existing.matricule,
      'PRESTATAIRE_RENSEIGNE',
      `Prestataire renseigné : ${prestataire}.`
    );

    broadcastEvent('repairs_updated', { repairId: id });
    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // Delete repair request (removes stored BC / signed Avis files)
  app.delete('/api/repairs/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant de demande invalide.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    if (existing.bc_filename) {
      const filePath = getBonCommandeFilePath(existing.bc_filename);
      if (filePath && fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore
        }
      }
    }
    if (existing.signed_avis_filename) {
      const avisPath = getAvisFilePath(existing.signed_avis_filename);
      if (avisPath && fs.existsSync(avisPath)) {
        try {
          fs.unlinkSync(avisPath);
        } catch {
          // ignore
        }
      }
    }

    db.prepare('DELETE FROM repair_requests WHERE id = ?').run(id);
    if (existing.sync_uid) {
      recordSyncDeletion('repairRequest', existing.sync_uid, getCasablancaNow().iso);
    }
    logRepairHistory(
      null,
      existing.request_number,
      existing.matricule,
      'SUPPRESSION',
      `Demande ${existing.request_number} (${existing.matricule}) supprimée.`
    );
    broadcastEvent('repairs_updated', { deletedId: id });
    res.json({ deleted: true });
  });

  // Download RFC-2822 .eml draft (pre-fills To/Cc/Bcc/Subject/Body + attaches PDF for M-ROUGE)
  app.get('/api/repairs/:id/outlook-eml', async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const settings = getAllSettings();
    const owner = normalizeOwnerValue(existing.proprietaire);
    const recipientCfg = resolveRecipientsForOwner(existing.proprietaire, settings);
    const isReminder = req.query.kind === 'reminder';
    const { subject, body, bodyHtml } = buildOutlookContentForRequest(existing, isReminder);

    let attachment: { filename: string; contentType: string; buffer: Buffer } | null = null;
    if (owner === 'M-ROUGE') {
      attachment = await resolveMrougeAttachment(existing, settings);
    }

    const emlBuffer = buildEmlDraftBuffer({
      to: recipientCfg.to,
      cc: recipientCfg.cc,
      bcc: recipientCfg.bcc,
      subject,
      bodyText: body,
      bodyHtml,
      attachment,
    });

    const fileLabel = isReminder
      ? `Rappel_${existing.matricule}_${existing.request_number}.eml`
      : owner === 'M-ROUGE'
        ? `Avis_Entretien_${existing.matricule}_${existing.request_number}.eml`
        : `Demande_${existing.matricule}_${existing.request_number}.eml`;

    res.setHeader('Content-Type', 'message/rfc822');
    res.setHeader('Content-Disposition', `attachment; filename="${fileLabel}"`);
    res.send(emlBuffer);
  });

  // Record Outlook opened (legacy / manual .eml helper; does NOT confirm sent)
  app.post('/api/repairs/:id/outlook-open', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const recipientCfg = resolveRecipientsForOwner(existing.proprietaire, settings);

    db.prepare(
      `UPDATE repair_requests
       SET outlook_opened_at = ?, outlook_recipients = ?, outlook_cc = ?, outlook_bcc = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      now.iso,
      JSON.stringify(recipientCfg.to),
      JSON.stringify(recipientCfg.cc),
      JSON.stringify(recipientCfg.bcc),
      now.iso,
      id
    );

    logRepairHistory(
      id,
      existing.request_number,
      existing.matricule,
      'OUTLOOK_OUVERT',
      `Brouillon Outlook préparé pour ${existing.proprietaire}. En attente d’envoi confirmé.`
    );

    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // Explicitly confirm Outlook email sent when user used desktop Outlook (.eml / mailto)
  app.post('/api/repairs/:id/outlook-confirm', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const owner = normalizeOwnerValue(existing.proprietaire);
    const recipientCfg = resolveRecipientsForOwner(existing.proprietaire, settings);
    const isReminder = req.body?.isReminder === true;

    const isWafaTireOnly = isWafaTireOnlyRequest(
      existing.proprietaire,
      existing.nature_intervention
    );
    const nextStatus: RepairStatusCode =
      existing.status === 'CLOTUREE'
        ? 'CLOTUREE'
        : isWafaTireOnly
          ? 'EN_ATTENTE_REPONSE'
          : isReminder
            ? 'RAPPEL_ENVOYE'
            : owner === 'M-ROUGE'
              ? 'EN_ATTENTE_OT'
              : 'EN_ATTENTE_BC';

    db.prepare(
      `UPDATE repair_requests
       SET outlook_sent_confirmed = 1,
           outlook_sent_at = COALESCE(outlook_sent_at, ?),
           outlook_opened_at = COALESCE(outlook_opened_at, ?),
           outlook_recipients = ?,
           outlook_cc = ?,
           outlook_bcc = ?,
           reminder_count = CASE WHEN ? = 1 THEN reminder_count + 1 ELSE reminder_count END,
           last_reminder_sent_at = CASE WHEN ? = 1 THEN ? ELSE last_reminder_sent_at END,
           avis_sent_at = CASE WHEN ? = 'M-ROUGE' AND ? = 0 THEN COALESCE(avis_sent_at, ?) ELSE avis_sent_at END,
           status = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      now.iso,
      now.iso,
      JSON.stringify(recipientCfg.to),
      JSON.stringify(recipientCfg.cc),
      JSON.stringify(recipientCfg.bcc),
      isReminder ? 1 : 0,
      isReminder ? 1 : 0,
      now.iso,
      owner,
      isReminder ? 1 : 0,
      now.iso,
      nextStatus,
      now.iso,
      id
    );

    logRepairHistory(
      id,
      existing.request_number,
      existing.matricule,
      isReminder ? 'RAPPEL_OUTLOOK_CONFIRME' : 'OUTLOOK_ENVOYE',
      isReminder
        ? `Rappel Outlook confirmé par l’utilisateur (${recipientCfg.to.join(', ') || existing.proprietaire}).`
        : `Envoi Outlook confirmé par l’utilisateur (${recipientCfg.to.join(', ') || existing.proprietaire}).`
    );

    evaluateRepairReminders();
    broadcastEvent('repairs_updated', { repairId: id });
    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // Upload Bon de commande (PDF / image / doc)
  app.post(
    '/api/repairs/:id/upload-bc',
    (req: Request, res: Response, next) => {
      uploadBc.single('file')(req, res, (err: unknown) => {
        if (err) {
          const message =
            err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
              ? 'Le document dépasse la taille maximale autorisée (15 Mo).'
              : 'Erreur lors du téléchargement du bon de commande.';
          res.status(400).json({ error: message });
          return;
        }
        next();
      });
    },
    (req: Request, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identifiant invalide.' });
        return;
      }
      const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
        | RepairRequestRow
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Demande introuvable.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Veuillez sélectionner un document (PDF ou image).' });
        return;
      }

      const ext = path.extname(req.file.originalname || '').toLowerCase();
      if (!ALLOWED_BC_EXTENSIONS.has(ext)) {
        res.status(400).json({
          error:
            'Format de fichier non supporté. Formats autorisés : PDF, PNG, JPG, WEBP, DOC, DOCX.',
        });
        return;
      }

      const settings = getAllSettings();
      const targetDir = getBonsCommandeDir(settings);
      const storedName = `${crypto.randomUUID()}${ext}`;
      const destPath = path.resolve(targetDir, storedName);
      if (!destPath.startsWith(targetDir + path.sep)) {
        res.status(500).json({ error: 'Chemin de stockage invalide.' });
        return;
      }

      fs.writeFileSync(destPath, req.file.buffer);

      if (existing.bc_filename) {
        const oldPath = getBonCommandeFilePath(existing.bc_filename);
        if (oldPath && oldPath !== destPath && fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch {
            // ignore
          }
        }
      }

      const token = existing.bc_token || crypto.randomBytes(16).toString('hex');
      const now = getCasablancaNow();
      const nextStatus: RepairStatusCode =
        existing.status === 'EN_ATTENTE_BC' ||
        existing.status === 'DEMANDE_TRANSMISE' ||
        existing.status === 'RAPPEL_ENVOYE'
          ? 'CONDUCTEUR_A_INFORMER'
          : existing.status;

      const safeMime = SAFE_MIME_BY_EXT[ext] || 'application/octet-stream';
      const tx = db.transaction(() => {
        db.prepare(
          `UPDATE repair_requests SET
            bc_received = 1,
            bc_received_at = COALESCE(bc_received_at, ?),
            bc_filename = ?,
            bc_original_name = ?,
            bc_mime_type = ?,
            bc_size_bytes = ?,
            bc_token = ?,
            bc_uploaded_at = ?,
            status = ?,
            updated_at = ?
           WHERE id = ?`
        ).run(
          now.iso,
          storedName,
          req.file!.originalname,
          safeMime,
          req.file!.size,
          token,
          now.iso,
          nextStatus,
          now.iso,
          id
        );

        db.prepare(
          `UPDATE repair_notifications
           SET status = 'RESOLVED', resolved_at = COALESCE(resolved_at, ?)
           WHERE repair_request_id = ? AND reminder_phase = 'ATTENTE_BC' AND status = 'PENDING'`
        ).run(now.iso, id);

        logRepairHistory(
          id,
          existing.request_number,
          existing.matricule,
          'BC_UPLOADE',
          `Bon de commande uploadé : ${req.file!.originalname} (${Math.round(req.file!.size / 1024)} Ko).`
        );
      });

      tx();
      evaluateRepairReminders();
      broadcastEvent('repairs_updated', { repairId: id });

      const updated = db
        .prepare('SELECT * FROM repair_requests WHERE id = ?')
        .get(id) as RepairRequestRow;
      res.json({
        request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
      });
    }
  );

  // Chaabi LLD Part 2.3 Case A: Bon de commande reçu = OUI
  app.post('/api/repairs/:id/mark-bc-received', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const nextStatus: RepairStatusCode =
      existing.status === 'CLOTUREE' || existing.status === 'CONDUCTEUR_INFORME'
        ? existing.status
        : 'CONDUCTEUR_A_INFORMER';

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE repair_requests SET
          bc_received = 1,
          bc_received_at = COALESCE(bc_received_at, ?),
          status = ?,
          updated_at = ?
         WHERE id = ?`
      ).run(now.iso, nextStatus, now.iso, id);

      db.prepare(
        `UPDATE repair_notifications
         SET status = 'RESOLVED', resolved_at = COALESCE(resolved_at, ?)
         WHERE repair_request_id = ? AND reminder_phase = 'ATTENTE_BC' AND status = 'PENDING'`
      ).run(now.iso, id);

      logRepairHistory(
        id,
        existing.request_number,
        existing.matricule,
        'BC_RECU',
        `Réception du bon de commande confirmée pour ${existing.matricule}. Conducteur à informer.`
      );
    });

    tx();
    evaluateRepairReminders();
    broadcastEvent('repairs_updated', { repairId: id });

    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // WAFA LLD (changement exclusif des pneus) : Réponse reçue = OUI
  app.post('/api/repairs/:id/mark-response-received', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const nextStatus: RepairStatusCode =
      existing.status === 'CLOTUREE' ||
      existing.status === 'CONDUCTEUR_INFORME' ||
      existing.status === 'PRESTATAIRE_RENSEIGNE'
        ? existing.status
        : 'CONDUCTEUR_A_INFORMER';

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE repair_requests SET
          response_received = 1,
          response_received_at = COALESCE(response_received_at, ?),
          status = ?,
          updated_at = ?
         WHERE id = ?`
      ).run(now.iso, nextStatus, now.iso, id);

      db.prepare(
        `UPDATE repair_notifications
         SET status = 'RESOLVED', resolved_at = COALESCE(resolved_at, ?)
         WHERE repair_request_id = ? AND reminder_phase = 'ATTENTE_REPONSE_WAFA' AND status = 'PENDING'`
      ).run(now.iso, id);

      logRepairHistory(
        id,
        existing.request_number,
        existing.matricule,
        'REPONSE_WAFA_RECUE',
        `Réponse de WAFA LLD reçue pour la demande de changement des pneus du véhicule ${existing.matricule}. Traitement prêt à être poursuivi.`
      );
    });

    tx();
    evaluateRepairReminders();
    broadcastEvent('repairs_updated', { repairId: id });

    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // M-ROUGE Part 4 Step 2: Save interventions list
  app.put('/api/repairs/:id/interventions', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    if (normalizeOwnerValue(existing.proprietaire) !== 'M-ROUGE') {
      res.status(400).json({
        error: "La saisie d'avis d'entretien est réservée au circuit M-ROUGE.",
      });
      return;
    }

    const rawRows = Array.isArray(req.body?.interventions) ? req.body.interventions : [];
    const cleaned = rawRows
      .map((item: Record<string, unknown>, idx: number) => ({
        id:
          item?.id !== undefined && item?.id !== null && Number.isInteger(Number(item.id))
            ? Number(item.id)
            : null,
        prestation: String(item?.prestation ?? '').trim(),
        quantite: String(item?.quantite ?? '').trim() || '1',
        sort_order: idx,
      }))
      .filter((item: { prestation: string }) => item.prestation.length > 0);

    if (cleaned.length === 0) {
      res.status(400).json({
        error: 'Veuillez saisir au moins une prestation dans la description des réparations / entretiens.',
      });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();

    const tx = db.transaction(() => {
      const existingInterv = getRepairInterventions(id);
      const existingIds = new Set(existingInterv.map((r) => r.id));
      const keptIds = new Set<number>();

      const updateStmt = db.prepare(
        `UPDATE repair_interventions
         SET prestation = ?, quantite = ?, sort_order = ?, updated_at = ?
         WHERE id = ? AND repair_request_id = ?`
      );
      const updateQuoteItemLabelStmt = db.prepare(
        `UPDATE repair_quote_items
         SET prestation = ?, quantite = ?, sort_order = ?
         WHERE intervention_id = ?`
      );
      const insertStmt = db.prepare(
        `INSERT INTO repair_interventions (repair_request_id, prestation, quantite, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      cleaned.forEach(
        (
          row: { id: number | null; prestation: string; quantite: string; sort_order: number },
          idx: number
        ) => {
          if (row.id && existingIds.has(row.id)) {
            updateStmt.run(row.prestation, row.quantite, idx, now.iso, row.id, id);
            updateQuoteItemLabelStmt.run(row.prestation, row.quantite, idx, row.id);
            keptIds.add(row.id);
          } else {
            const info = insertStmt.run(
              id,
              row.prestation,
              row.quantite,
              idx,
              now.iso,
              now.iso
            );
            keptIds.add(Number(info.lastInsertRowid));
          }
        }
      );

      for (const oldRow of existingInterv) {
        if (!keptIds.has(oldRow.id)) {
          db.prepare('DELETE FROM repair_interventions WHERE id = ?').run(oldRow.id);
        }
      }

      const nextStatus: RepairStatusCode =
        existing.status === 'DEMANDE_ENREGISTREE'
          ? 'DESCRIPTION_ENREGISTREE'
          : existing.status;

      db.prepare('UPDATE repair_requests SET status = ?, updated_at = ? WHERE id = ?').run(
        nextStatus,
        now.iso,
        id
      );

      logRepairHistory(
        id,
        existing.request_number,
        existing.matricule,
        'DESCRIPTION_INTERVENTIONS',
        `Description des réparations / entretiens enregistrée (${cleaned.length} ligne(s)).`
      );
    });

    tx();
    broadcastEvent('repairs_updated', { repairId: id });
    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // M-ROUGE Part 4 Step 3: Save comparative 3 quotes
  app.put('/api/repairs/:id/quotes', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    if (normalizeOwnerValue(existing.proprietaire) !== 'M-ROUGE') {
      res.status(400).json({
        error: 'Les devis comparatifs sont réservés au circuit M-ROUGE.',
      });
      return;
    }

    const interventions = getRepairInterventions(id);
    if (interventions.length === 0) {
      res.status(400).json({
        error: "Veuillez d'abord enregistrer la description des réparations / entretiens.",
      });
      return;
    }

    const rawQuotes = Array.isArray(req.body?.quotes) ? req.body.quotes : [];
    const finalize = req.body?.finalize === true;
    const now = getCasablancaNow();
    const settings = getAllSettings();
    const intervById = new Map(interventions.map((it) => [it.id, it]));

    const tx = db.transaction(() => {
      const upsertQuoteStmt = db.prepare(`
        INSERT INTO repair_quotes (
          repair_request_id, quote_number, prestataire, adresse, numero_sntl, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(repair_request_id, quote_number) DO UPDATE SET
          prestataire = excluded.prestataire,
          adresse = excluded.adresse,
          numero_sntl = excluded.numero_sntl,
          updated_at = excluded.updated_at
      `);
      const findQuoteStmt = db.prepare(
        'SELECT id FROM repair_quotes WHERE repair_request_id = ? AND quote_number = ?'
      );
      const upsertItemStmt = db.prepare(`
        INSERT INTO repair_quote_items (
          quote_id, intervention_id, prestation, quantite, montant, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(quote_id, intervention_id) DO UPDATE SET
          prestation = excluded.prestation,
          quantite = excluded.quantite,
          montant = excluded.montant,
          sort_order = excluded.sort_order
      `);

      for (const qNum of [1, 2, 3]) {
        const qInput =
          rawQuotes.find((q: Record<string, unknown>) => Number(q?.quote_number) === qNum) ?? {};
        const prestataire = String(qInput.prestataire ?? '').trim();
        const adresse = String(qInput.adresse ?? '').trim();
        const numeroSntl = String(qInput.numero_sntl ?? '').trim();

        upsertQuoteStmt.run(id, qNum, prestataire, adresse, numeroSntl, now.iso, now.iso);
        const quoteRow = findQuoteStmt.get(id, qNum) as { id: number };

        const itemsInput = Array.isArray(qInput.items) ? qInput.items : [];
        const amountByIntervId = new Map<number, number | null>();
        for (const it of itemsInput) {
          const iId = Number(it?.intervention_id);
          if (!intervById.has(iId)) continue;
          const rawM = it?.montant;
          if (rawM === '' || rawM === null || rawM === undefined) {
            amountByIntervId.set(iId, null);
          } else {
            const parsedNum = Number(String(rawM).replace(',', '.'));
            amountByIntervId.set(iId, Number.isFinite(parsedNum) ? parsedNum : null);
          }
        }

        interventions.forEach((interv, idx) => {
          const montant = amountByIntervId.has(interv.id)
            ? amountByIntervId.get(interv.id)!
            : null;
          upsertItemStmt.run(
            quoteRow.id,
            interv.id,
            interv.prestation,
            interv.quantite,
            montant,
            idx
          );
        });
      }

      const nextStatus: RepairStatusCode =
        existing.status === 'CLOTUREE' ||
        existing.status === 'AVIS_TRANSMIS' ||
        existing.status === 'EN_ATTENTE_OT' ||
        existing.status === 'OT_RECU' ||
        existing.status === 'REPARATION_EN_COURS'
          ? existing.status
          : finalize
            ? 'AVIS_ETABLI'
            : 'DEVIS_EN_COURS';

      db.prepare(
        `UPDATE repair_requests
         SET status = ?,
             avis_established_at = CASE WHEN ? = 1 THEN COALESCE(avis_established_at, ?) ELSE avis_established_at END,
             updated_at = ?
         WHERE id = ?`
      ).run(nextStatus, finalize ? 1 : 0, now.iso, now.iso, id);

      logRepairHistory(
        id,
        existing.request_number,
        existing.matricule,
        finalize ? 'AVIS_ETABLI' : 'DEVIS_ENREGISTRES',
        finalize
          ? "Avis d'entretien et devis comparatifs (1, 2, 3) finalisés."
          : 'Devis comparatifs enregistrés.'
      );
    });

    tx();
    broadcastEvent('repairs_updated', { repairId: id });
    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // M-ROUGE Part 4 Step 3: Download/Preview official PDF Avis d'entretien
  app.get('/api/repairs/:id/avis-pdf', async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    if (normalizeOwnerValue(existing.proprietaire) !== 'M-ROUGE') {
      res.status(400).json({ error: "L'avis d'entretien PDF concerne uniquement M-ROUGE." });
      return;
    }

    const settings = getAllSettings();
    const interventions = getRepairInterventions(id);
    const quotes = getRepairQuotes(id);

    try {
      const pdfBuffer = await generateAvisEntretienPdfBuffer({
        request: existing,
        interventions,
        quotes,
        companyName: settings.company_name || 'Parc Automobile',
      });

      const now = getCasablancaNow();
      if (
        existing.status === 'DESCRIPTION_ENREGISTREE' ||
        existing.status === 'DEVIS_EN_COURS' ||
        existing.status === 'DEMANDE_ENREGISTREE'
      ) {
        db.prepare(
          `UPDATE repair_requests
           SET status = 'AVIS_ETABLI',
               avis_established_at = COALESCE(avis_established_at, ?),
               updated_at = ?
           WHERE id = ?`
        ).run(now.iso, now.iso, id);
        broadcastEvent('repairs_updated', { repairId: id });
      }

      const forceDownload = req.query.download !== '0';
      const filename = `Avis_Entretien_${existing.matricule}_${existing.request_number}.pdf`.replace(
        /[^a-zA-Z0-9_.-]/g,
        '_'
      );

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${forceDownload ? 'attachment' : 'inline'}; filename="${filename}"`
      );
      res.send(pdfBuffer);
    } catch (err) {
      console.error('[Avis PDF Generation Error]', err);
      res.status(500).json({ error: "Erreur lors de la génération du PDF de l'avis d'entretien." });
    }
  });

  // Upload signed M-ROUGE Avis PDF (optional before Outlook transmission)
  app.post(
    '/api/repairs/:id/upload-signed-avis',
    (req: Request, res: Response, next) => {
      uploadSignedAvis.single('file')(req, res, (err: unknown) => {
        if (err) {
          res.status(400).json({ error: 'Erreur lors du chargement du PDF signé (max 15 Mo).' });
          return;
        }
        next();
      });
    },
    (req: Request, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identifiant invalide.' });
        return;
      }
      const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
        | RepairRequestRow
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Demande introuvable.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: "Veuillez sélectionner le fichier PDF de l'avis d'entretien signé." });
        return;
      }

      const ext = path.extname(req.file.originalname || '').toLowerCase();
      if (ext !== '.pdf') {
        res.status(400).json({ error: 'Veuillez importer un fichier au format PDF (.pdf).' });
        return;
      }

      const settings = getAllSettings();
      const avisDir = getAvisDir();
      const storedName = `${crypto.randomUUID()}.pdf`;
      const destPath = path.resolve(avisDir, storedName);
      if (!destPath.startsWith(avisDir + path.sep)) {
        res.status(500).json({ error: 'Chemin de stockage invalide.' });
        return;
      }

      fs.writeFileSync(destPath, req.file.buffer);
      if (existing.signed_avis_filename) {
        const oldPath = getAvisFilePath(existing.signed_avis_filename);
        if (oldPath && oldPath !== destPath && fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch {
            // ignore
          }
        }
      }

      const token = existing.signed_avis_token || crypto.randomBytes(16).toString('hex');
      const now = getCasablancaNow();

      db.prepare(
        `UPDATE repair_requests SET
          signed_avis_filename = ?,
          signed_avis_original_name = ?,
          signed_avis_mime_type = 'application/pdf',
          signed_avis_size_bytes = ?,
          signed_avis_token = ?,
          updated_at = ?
         WHERE id = ?`
      ).run(storedName, req.file.originalname, req.file.size, token, now.iso, id);

      logRepairHistory(
        id,
        existing.request_number,
        existing.matricule,
        'AVIS_SIGNE_IMPORTE',
        `Avis d'entretien signé importé : ${req.file.originalname}.`
      );

      broadcastEvent('repairs_updated', { repairId: id });
      const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
      res.json({
        request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
      });
    }
  );

  // M-ROUGE Part 5.6: Update OT status after Avis transmission
  app.post('/api/repairs/:id/ot-status', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const statusInput = String(req.body?.status ?? '').trim() as RepairStatusCode;
    if (!['EN_ATTENTE_OT', 'OT_RECU', 'REPARATION_EN_COURS'].includes(statusInput)) {
      res.status(400).json({ error: 'Statut OT invalide.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const otReceived = statusInput === 'OT_RECU' || statusInput === 'REPARATION_EN_COURS' ? 1 : 0;

    db.prepare(
      `UPDATE repair_requests SET
        status = ?,
        ot_received = ?,
        ot_received_at = CASE WHEN ? = 1 THEN COALESCE(ot_received_at, ?) ELSE ot_received_at END,
        updated_at = ?
       WHERE id = ?`
    ).run(statusInput, otReceived, otReceived, now.iso, now.iso, id);

    logRepairHistory(
      id,
      existing.request_number,
      existing.matricule,
      'SUIVI_OT',
      `Statut OT mis à jour : ${REPAIR_STATUS_LABELS[statusInput]}.`
    );

    broadcastEvent('repairs_updated', { repairId: id });
    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // Record WhatsApp preparation (opens wa.me without prematurely confirming sent)
  app.post('/api/repairs/:id/whatsapp-prepare', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const nextStatus: RepairStatusCode =
      existing.status === 'CLOTUREE' || existing.status === 'CONDUCTEUR_INFORME'
        ? existing.status
        : 'CONDUCTEUR_A_INFORMER';

    db.prepare(
      `UPDATE repair_requests SET
        whatsapp_prepared_at = COALESCE(whatsapp_prepared_at, ?),
        status = ?,
        updated_at = ?
       WHERE id = ?`
    ).run(now.iso, nextStatus, now.iso, id);

    logRepairHistory(
      id,
      existing.request_number,
      existing.matricule,
      'WHATSAPP_OUVERT',
      `WhatsApp ouvert pour le conducteur ${existing.conducteur} (${existing.telephone}). En attente de confirmation d'envoi.`
    );

    broadcastEvent('repairs_updated', { repairId: id });
    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // Explicitly confirm WhatsApp message actually sent to driver
  app.post('/api/repairs/:id/whatsapp-confirm', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();
    const nextStatus: RepairStatusCode =
      existing.status === 'CLOTUREE' ? 'CLOTUREE' : 'CONDUCTEUR_INFORME';

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE repair_requests SET
          whatsapp_prepared_at = COALESCE(whatsapp_prepared_at, ?),
          whatsapp_sent_confirmed = 1,
          whatsapp_sent_at = ?,
          status = ?,
          updated_at = ?
         WHERE id = ?`
      ).run(now.iso, now.iso, nextStatus, now.iso, id);

      db.prepare(
        `UPDATE repair_notifications
         SET status = 'RESOLVED', resolved_at = COALESCE(resolved_at, ?)
         WHERE repair_request_id = ? AND status = 'PENDING'`
      ).run(now.iso, id);

      logRepairHistory(
        id,
        existing.request_number,
        existing.matricule,
        'WHATSAPP_CONFIRME',
        `Envoi WhatsApp confirmé pour ${existing.conducteur}. Statut : Conducteur informé.`
      );
    });

    tx();
    broadcastEvent('repairs_updated', { repairId: id });

    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // Close repair request (never deleted — stays permanently in closed history)
  app.post('/api/repairs/:id/close', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as
      | RepairRequestRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    const now = getCasablancaNow();
    const settings = getAllSettings();

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE repair_requests SET
          status = 'CLOTUREE',
          closed_at = COALESCE(closed_at, ?),
          updated_at = ?
         WHERE id = ?`
      ).run(now.iso, now.iso, id);

      db.prepare(
        `UPDATE repair_notifications
         SET status = 'RESOLVED', resolved_at = COALESCE(resolved_at, ?)
         WHERE repair_request_id = ? AND status = 'PENDING'`
      ).run(now.iso, id);

      logRepairHistory(
        id,
        existing.request_number,
        existing.matricule,
        'CLOTURE',
        `Procédure ${existing.request_number} (${existing.matricule} · ${existing.proprietaire}) clôturée et archivée.`
      );
    });

    tx();
    broadcastEvent('repairs_updated', { repairId: id });

    const updated = db.prepare('SELECT * FROM repair_requests WHERE id = ?').get(id) as RepairRequestRow;
    res.json({
      request: enrichRepairRequest(updated, settings, resolvePublicBaseUrl(req, settings)),
    });
  });

  // Repair notification actions (sound_played, dismiss)
  app.post('/api/repairs/notifications/:id/action', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant notification invalide.' });
      return;
    }

    const notif = db.prepare('SELECT * FROM repair_notifications WHERE id = ?').get(id) as
      | RepairNotificationRow
      | undefined;
    if (!notif) {
      res.status(404).json({ error: 'Notification introuvable.' });
      return;
    }

    const action = String(req.body?.action ?? '');
    const now = getCasablancaNow();

    if (action === 'sound_played') {
      db.prepare('UPDATE repair_notifications SET sound_played = 1 WHERE id = ?').run(id);
    } else if (action === 'dismiss') {
      db.prepare(
        `UPDATE repair_notifications
         SET status = 'RESOLVED', resolved_at = ?
         WHERE id = ?`
      ).run(now.iso, id);
    } else {
      res.status(400).json({ error: 'Action non reconnue.' });
      return;
    }

    const updated = db
      .prepare('SELECT * FROM repair_notifications WHERE id = ?')
      .get(id) as RepairNotificationRow;
    res.json({ notification: updated });
  });

  // Trigger manual or simulated 10:30 repair scheduler evaluation
  app.post('/api/repairs/scheduler/run', (req: Request, res: Response) => {
    const body = req.body ?? {};
    let override;
    if (body.simulateDate && isValidYMD(String(body.simulateDate))) {
      const timeStr =
        typeof body.simulateTime === 'string' && /^\d{2}:\d{2}$/.test(body.simulateTime)
          ? body.simulateTime
          : '10:30';
      const [hh, mm] = timeStr.split(':').map(Number);
      override = {
        dateStr: String(body.simulateDate),
        timeStr,
        hour: hh,
        minute: mm,
        iso: `${body.simulateDate}T${timeStr}:00`,
      };
    }

    const result = evaluateRepairReminders(override);
    res.json({
      evaluatedAt: result.evaluatedAt,
      reminderTime: result.reminderTime,
      createdCount: result.created.length,
      created: result.created,
    });
  });
}
