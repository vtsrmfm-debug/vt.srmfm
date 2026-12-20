export type MessageTriggerType = 'J_MINUS_7' | 'J_MINUS_3' | 'JOUR_J' | 'J_PLUS_1';

export type RepairReminderPhase = 'ATTENTE_BC' | 'ACTION_WHATSAPP' | 'ATTENTE_REPONSE_WAFA';

export type MessageOwnerCode = 'CHAABI LLD' | 'WAFA LLD' | 'M-ROUGE' | '';

function cleanText(value: string | null | undefined): string {
  return String(value ?? '').trim();
}

export function isValidDateYMD(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

export function formatMessageDateFR(ymd: string | null | undefined): string {
  const raw = cleanText(ymd);
  if (!raw) return '';
  if (!isValidDateYMD(raw)) return raw;
  const [y, m, d] = raw.split('-');
  return `${d}/${m}/${y}`;
}

export function formatMessageKilometrage(km: number | string | null | undefined): string {
  const num = Number(km);
  if (!Number.isFinite(num)) return cleanText(String(km ?? ''));
  return `${Math.round(num).toLocaleString('fr-FR')} km`;
}

export function normalizeMessageOwner(raw: string | null | undefined): MessageOwnerCode {
  const val = cleanText(raw).toUpperCase().replace(/\s+/g, ' ');
  if (!val) return '';
  if (val.includes('CHAABI')) return 'CHAABI LLD';
  if (val.includes('WAFA')) return 'WAFA LLD';
  if (val === 'M-ROUGE' || val === 'M ROUGE' || val === 'MROUGE' || val.includes('ROUGE')) {
    return 'M-ROUGE';
  }
  return '';
}

export function isTireChangeMessageIntervention(natureIntervention: string | null | undefined): boolean {
  const norm = cleanText(natureIntervention)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return norm === 'changement de pneus';
}

export function isWafaTireOnlyRequest(
  proprietaire: string | null | undefined,
  natureIntervention: string | null | undefined
): boolean {
  return (
    normalizeMessageOwner(proprietaire) === 'WAFA LLD' &&
    isTireChangeMessageIntervention(natureIntervention)
  );
}

/**
 * Messages WhatsApp — Visites techniques (J-7, J-3, Jour J, J+1 et relances suivantes).
 */
export function buildInspectionWhatsAppMessage(
  triggerType: MessageTriggerType,
  matricule: string,
  prochaineVisiteYMD: string
): string {
  const plate = cleanText(matricule);
  const dateFR = formatMessageDateFR(prochaineVisiteYMD);

  switch (triggerType) {
    case 'J_MINUS_7':
      return [
        'Bonjour,',
        '',
        `Nous vous informons que la visite technique du véhicule ${plate} arrive à échéance le ${dateFR}. Merci de bien vouloir programmer la visite technique dans les délais.`,
        '',
        'Cordialement.',
      ].join('\n');
    case 'J_MINUS_3':
      return [
        'Bonjour,',
        '',
        `Rappel : la visite technique du véhicule ${plate} est prévue dans 3 jours, le ${dateFR}. Merci de prendre les dispositions nécessaires pour effectuer cette visite dans les délais.`,
        '',
        'Cordialement.',
      ].join('\n');
    case 'JOUR_J':
      return [
        'Bonjour,',
        '',
        `La date prévue pour la visite technique du véhicule ${plate} est arrivée. Merci de nous confirmer si la visite technique a été effectuée.`,
        '',
        'Si oui, merci de nous transmettre le document scanné afin de mettre à jour les informations.',
        '',
        'Si non, merci de bien vouloir orienter le véhicule pour effectuer la visite technique dans les meilleurs délais.',
        '',
        'Cordialement.',
      ].join('\n');
    case 'J_PLUS_1':
      return [
        'Bonjour,',
        '',
        `Nous vous prions de bien vouloir nous transmettre le document scanné de la visite technique du véhicule ${plate}, si la visite a déjà été effectuée.`,
        '',
        'Dans le cas contraire, merci de bien vouloir orienter le véhicule pour effectuer la visite technique dans les meilleurs délais.',
        '',
        'Nous vous remercions pour votre collaboration.',
        '',
        'Cordialement.',
      ].join('\n');
  }
}

/**
 * Alertes et bannières internes — Visites techniques.
 */
export function buildInspectionAlertMotif(
  triggerType: MessageTriggerType,
  matricule: string,
  conducteur: string,
  prochaineVisiteYMD: string
): string {
  const plate = cleanText(matricule);
  const driver = cleanText(conducteur);
  const dateFR = formatMessageDateFR(prochaineVisiteYMD);

  switch (triggerType) {
    case 'J_MINUS_7':
      return `La visite technique du véhicule ${plate} (${driver}) arrive à échéance le ${dateFR}.`;
    case 'J_MINUS_3':
      return `Rappel : la visite technique du véhicule ${plate} (${driver}) est prévue le ${dateFR}.`;
    case 'JOUR_J':
      return `La date prévue pour la visite technique du véhicule ${plate} (${driver}) est arrivée (${dateFR}).`;
    case 'J_PLUS_1':
      return `Bonjour, les informations relatives à la visite technique du véhicule ${plate} (conducteur : ${driver}) nécessitent une mise à jour. Merci de nous confirmer si la visite technique a été effectuée et si les nouvelles dates sont disponibles.`;
  }
}

/**
 * Objets e-mail Outlook — Réparations & Entretiens.
 */
export function buildRepairOutlookSubject(matricule: string): string {
  return `Demande de réparation/entretien concernant le véhicule ${cleanText(matricule)}`;
}

export function buildRepairReminderOutlookSubject(matricule: string): string {
  return `Rappel - Demande de réparation/entretien concernant le véhicule ${cleanText(matricule)}`;
}

export function buildMrougeAvisOutlookSubject(matricule: string): string {
  return `Avis d'entretien - Véhicule ${cleanText(matricule)}`;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Corps e-mail Outlook — Circuits CHAABI LLD & WAFA LLD (initial ou rappel).
 */
export function buildRepairOutlookBody(params: {
  matricule: string;
  natureIntervention: string;
  tireReference?: string | null;
  kilometrage: number | string;
  affectation?: string | null;
  conducteur: string;
  telephone: string;
  isReminder?: boolean;
  awaitingResponse?: boolean;
}): string {
  const plate = cleanText(params.matricule);
  const intervention = cleanText(params.natureIntervention);
  const tireRef = cleanText(params.tireReference);
  const affectationLabel = cleanText(params.affectation) || 'Non renseignée';
  const driver = cleanText(params.conducteur);
  const phone = cleanText(params.telephone);

  const intro = params.isReminder
    ? params.awaitingResponse
      ? `Nous nous permettons de vous relancer concernant la demande d'entretien/réparation du véhicule ${plate}, pour laquelle nous restons dans l'attente de votre réponse.`
      : `Nous nous permettons de vous relancer concernant la demande d'entretien/réparation du véhicule ${plate}, pour laquelle nous restons dans l'attente du bon de commande.`
    : `Nous avons l'honneur de vous demander de bien vouloir intervenir pour effectuer l'entretien/la réparation du véhicule ${plate}.`;

  const tireSuffix =
    isTireChangeMessageIntervention(intervention) && tireRef
      ? `   Réf. : ${tireRef}`
      : '';

  return [
    'Bonjour,',
    '',
    intro,
    '',
    `•  Entretien demandé : ${intervention}${tireSuffix}`,
    `•  Kilométrage : ${formatMessageKilometrage(params.kilometrage)}`,
    `•  Affectation du véhicule : ${affectationLabel}`,
    `•  Conducteur : ${driver}`,
    `•  N° Tél. : ${phone}`,
    '',
    'Cordialement.',
  ].join('\n');
}

/**
 * Corps e-mail Outlook HTML (gras, puces et espacement) — Circuits CHAABI LLD & WAFA LLD.
 */
export function buildRepairOutlookBodyHtml(params: {
  matricule: string;
  natureIntervention: string;
  tireReference?: string | null;
  kilometrage: number | string;
  affectation?: string | null;
  conducteur: string;
  telephone: string;
  isReminder?: boolean;
  awaitingResponse?: boolean;
}): string {
  const plate = cleanText(params.matricule);
  const intervention = cleanText(params.natureIntervention);
  const tireRef = cleanText(params.tireReference);
  const affectationLabel = cleanText(params.affectation) || 'Non renseignée';
  const driver = cleanText(params.conducteur);
  const phone = cleanText(params.telephone);
  const kmFormatted = formatMessageKilometrage(params.kilometrage);

  const intro = params.isReminder
    ? params.awaitingResponse
      ? `Nous nous permettons de vous relancer concernant la demande d'entretien/réparation du véhicule ${plate}, pour laquelle nous restons dans l'attente de votre réponse.`
      : `Nous nous permettons de vous relancer concernant la demande d'entretien/réparation du véhicule ${plate}, pour laquelle nous restons dans l'attente du bon de commande.`
    : `Nous avons l'honneur de vous demander de bien vouloir intervenir pour effectuer l'entretien/la réparation du véhicule ${plate}.`;

  const tireSuffixHtml =
    isTireChangeMessageIntervention(intervention) && tireRef
      ? `&nbsp;&nbsp;&nbsp;<b style="font-weight:bold;">Réf. : ${escapeHtml(tireRef)}</b>`
      : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="fr">',
    '<head><meta charset="UTF-8"></head>',
    '<body style="margin:0;padding:0;font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#000000;line-height:1.35;">',
    '<p style="margin:0 0 12pt 0;">Bonjour,</p>',
    `<p style="margin:0 0 12pt 0;">${escapeHtml(intro)}</p>`,
    '<ul style="margin:0 0 12pt 24pt;padding:0 0 0 14pt;list-style-type:disc;">',
    `<li style="margin:0 0 2pt 0;"><b style="font-weight:bold;">Entretien demandé :</b> ${escapeHtml(intervention)}${tireSuffixHtml}</li>`,
    `<li style="margin:0 0 2pt 0;"><b style="font-weight:bold;">Kilométrage :</b> ${escapeHtml(kmFormatted)}</li>`,
    `<li style="margin:0 0 2pt 0;"><b style="font-weight:bold;">Affectation du véhicule :</b> ${escapeHtml(affectationLabel)}</li>`,
    `<li style="margin:0 0 2pt 0;"><b style="font-weight:bold;">Conducteur :</b> ${escapeHtml(driver)}</li>`,
    `<li style="margin:0;"><b style="font-weight:bold;">N° Tél. :</b> ${escapeHtml(phone)}</li>`,
    '</ul>',
    '<p style="margin:0;">Cordialement.</p>',
    '</body>',
    '</html>',
  ].join('\r\n');
}

/**
 * Corps e-mail Outlook — Circuit M-ROUGE (Avis d'entretien).
 */
export function buildMrougeAvisOutlookBody(matricule: string): string {
  const plate = cleanText(matricule);
  return [
    'Bonjour,',
    '',
    `Veuillez trouver ci-joint l'avis d'entretien concernant le véhicule ${plate}, ainsi que les devis contradictoires correspondants, pour analyse, avis, approbation et établissement de l'ordre de travaux (OT).`,
    '',
    'Pièces jointes :',
    '',
    "- Avis d'entretien",
    '- Devis',
    '',
    'Cordialement.',
  ].join('\n');
}

/**
 * Messages WhatsApp — Orientation conducteur après réparation.
 * Seuls les circuits WAFA LLD et CHAABI LLD (sans lien de bon de commande) sont générés.
 * Tout autre propriétaire retourne une chaîne vide.
 */
export function buildRepairWhatsAppMessage(params: {
  proprietaire?: string | null;
  matricule: string;
  prestataire?: string | null;
}): string {
  const owner = normalizeMessageOwner(params.proprietaire);
  const plate = cleanText(params.matricule);
  const provider = cleanText(params.prestataire) || 'concerné';

  if (owner === 'WAFA LLD') {
    return [
      'Bonjour,',
      '',
      `Nous vous informons que votre demande d'entretien concernant le véhicule ${plate} est validée.`,
      '',
      `Veuillez orienter le véhicule vers le prestataire suivant : ${provider}, afin d'effectuer les réparations/entretiens demandés.`,
      '',
      'Cordialement.',
    ].join('\n');
  }

  if (owner === 'CHAABI LLD') {
    return [
      'Bonjour,',
      '',
      `Nous vous informons que votre demande d'entretien concernant le véhicule ${plate} est validée.`,
      '',
      "Veuillez orienter le véhicule vers le prestataire concerné afin d'effectuer les réparations/entretiens demandés.",
      '',
      'Un bon de commande vous sera communiqué incessamment.',
      '',
      'Cordialement.',
    ].join('\n');
  }

  return '';
}

/**
 * Alertes internes — Suivi des réparations (CHAABI LLD).
 */
export function buildRepairReminderMessage(
  phase: RepairReminderPhase,
  matricule: string
): string {
  const plate = cleanText(matricule);
  if (phase === 'ATTENTE_REPONSE_WAFA') {
    return `RAPPEL : Vérifier la réception de la réponse de WAFA LLD concernant la demande de changement des pneus du véhicule ${plate}.`;
  }
  return phase === 'ATTENTE_BC'
    ? `RAPPEL : Vérifier la réception du bon de commande pour la réparation du véhicule ${plate}.`
    : `ACTION REQUISE : Envoyer le bon de commande ou les instructions au conducteur du véhicule ${plate}.`;
}
