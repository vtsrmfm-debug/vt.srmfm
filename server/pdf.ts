import PDFDocument from 'pdfkit';
import type { RepairInterventionRow, RepairQuoteDTO, RepairRequestRow } from './db.ts';
import { formatDateFR, formatKilometrage } from './utils.ts';

function toPdfText(val: unknown): string {
  return String(val ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-');
}

function formatAmountDH(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) {
    return '-';
  }
  const fixed = Number(val).toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const spaced = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${spaced},${decPart} DH`;
}

export function generateAvisEntretienPdfBuffer(params: {
  request: RepairRequestRow;
  interventions: RepairInterventionRow[];
  quotes: RepairQuoteDTO[];
  companyName?: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const { request, interventions, quotes, companyName } = params;
    const doc = new PDFDocument({
      size: 'A4',
      margin: 36,
      info: {
        Title: toPdfText(`Avis d'entretien - ${request.matricule} (${request.request_number})`),
        Author: toPdfText(companyName || 'FlotteControle'),
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - 72; // 595.28 - 72 = 523.28
    const leftX = 36;
    const isTireChange =
      request.nature_intervention.trim().toLowerCase() === 'changement de pneus' &&
      Boolean(request.tire_reference.trim());

    const ensureSpace = (neededHeight: number) => {
      if (doc.y + neededHeight > doc.page.height - 48) {
        doc.addPage();
      }
    };

    // Header Banner
    doc.rect(leftX, 32, pageWidth, 54).fill('#0f172a');
    doc
      .fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(14)
      .text(toPdfText("AVIS D'ENTRETIEN / DE RÉPARATION DE VÉHICULE"), leftX + 14, 42, {
        width: pageWidth - 180,
      });
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#cbd5e1')
      .text(
        toPdfText(`${companyName || 'Gestion du Parc Automobile'} · Circuit ${request.proprietaire}`),
        leftX + 14,
        62,
        { width: pageWidth - 180 }
      );

    doc
      .fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(toPdfText(request.request_number), leftX + pageWidth - 165, 42, {
        width: 150,
        align: 'right',
      });
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#cbd5e1')
      .text(
        toPdfText(`Date : ${formatDateFR(request.created_at.slice(0, 10))}`),
        leftX + pageWidth - 165,
        60,
        { width: 150, align: 'right' }
      );

    doc.y = 100;

    // Section A: Informations du véhicule
    const sectionTitle = (title: string) => {
      ensureSpace(32);
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text(toPdfText(title), leftX, doc.y);
      doc.moveDown(0.25);
      doc
        .moveTo(leftX, doc.y)
        .lineTo(leftX + pageWidth, doc.y)
        .strokeColor('#cbd5e1')
        .lineWidth(1)
        .stroke();
      doc.moveDown(0.45);
    };

    sectionTitle('A. INFORMATIONS DU VÉHICULE ET DE LA DEMANDE');

    const infoPairs: Array<[string, string, string, string]> = [
      ['Matricule :', request.matricule, 'Propriétaire :', request.proprietaire],
      ['Marque et modèle :', request.marque_modele, 'Affectation :', request.affectation || 'Non renseignée'],
      ['Conducteur :', request.conducteur, 'N° TEL :', request.telephone],
      ['Entretien demandé :', request.nature_intervention, 'Kilométrage :', formatKilometrage(request.kilometrage)],
    ];
    if (isTireChange) {
      infoPairs.push(['Réf. pneus :', request.tire_reference.trim(), '', '']);
    }

    const boxTop = doc.y;
    const rowHeight = 20;
    const boxHeight = infoPairs.length * rowHeight + 10;
    doc
      .rect(leftX, boxTop, pageWidth, boxHeight)
      .fillAndStroke('#f8fafc', '#e2e8f0');

    let curY = boxTop + 6;
    const halfW = pageWidth / 2;
    for (const [l1, v1, l2, v2] of infoPairs) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#475569').text(toPdfText(l1), leftX + 10, curY, {
        width: 92,
      });
      doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a').text(toPdfText(v1), leftX + 102, curY, {
        width: halfW - 110,
      });
      if (l2) {
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor('#475569')
          .text(toPdfText(l2), leftX + halfW + 8, curY, { width: 82 });
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#0f172a')
          .text(toPdfText(v2), leftX + halfW + 90, curY, { width: halfW - 98 });
      }
      curY += rowHeight;
    }

    doc.y = boxTop + boxHeight + 14;

    // Section B: Description des réparations / entretiens
    sectionTitle('B. DESCRIPTION DES RÉPARATIONS / ENTRETIENS');

    const colNumW = 34;
    const colQtyW = 86;
    const colPresW = pageWidth - colNumW - colQtyW;

    const drawInterventionsHeader = (y: number) => {
      doc.rect(leftX, y, pageWidth, 20).fillAndStroke('#e2e8f0', '#cbd5e1');
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a');
      doc.text('N°', leftX + 8, y + 6, { width: colNumW - 12 });
      doc.text(toPdfText('Prestation / Désignation'), leftX + colNumW + 8, y + 6, {
        width: colPresW - 16,
      });
      doc.text(toPdfText('Quantité'), leftX + colNumW + colPresW + 8, y + 6, {
        width: colQtyW - 16,
        align: 'right',
      });
      return y + 20;
    };

    let tableY = drawInterventionsHeader(doc.y);
    const activeInterventions = interventions.length > 0 ? interventions : [];

    if (activeInterventions.length === 0) {
      doc.rect(leftX, tableY, pageWidth, 22).stroke('#cbd5e1');
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#64748b')
        .text(toPdfText('Aucune prestation enregistrée.'), leftX + 8, tableY + 7);
      tableY += 22;
    } else {
      activeInterventions.forEach((item, idx) => {
        const textHeight = doc.heightOfString(toPdfText(item.prestation), {
          width: colPresW - 16,
        });
        const rH = Math.max(20, textHeight + 10);
        if (tableY + rH > doc.page.height - 60) {
          doc.addPage();
          tableY = drawInterventionsHeader(40);
        }
        if (idx % 2 === 1) {
          doc.rect(leftX, tableY, pageWidth, rH).fill('#f8fafc');
        }
        doc.rect(leftX, tableY, pageWidth, rH).stroke('#cbd5e1');
        doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
        doc.text(String(idx + 1), leftX + 8, tableY + 6, { width: colNumW - 12 });
        doc.text(toPdfText(item.prestation), leftX + colNumW + 8, tableY + 6, {
          width: colPresW - 16,
        });
        doc.text(toPdfText(item.quantite), leftX + colNumW + colPresW + 8, tableY + 6, {
          width: colQtyW - 16,
          align: 'right',
        });
        tableY += rH;
      });
    }

    doc.y = tableY + 14;

    // Section C: Comparatif des devis (Devis N° 1, N° 2, N° 3)
    sectionTitle('C. COMPARATIF DES DEVIS (DEVIS N° 1, DEVIS N° 2, DEVIS N° 3)');

    // 3 provider boxes side-by-side
    ensureSpace(84);
    const cardGap = 8;
    const cardW = (pageWidth - cardGap * 2) / 3;
    const cardsTop = doc.y;
    const cardH = 72;

    quotes.forEach((q, idx) => {
      const cx = leftX + idx * (cardW + cardGap);
      doc.rect(cx, cardsTop, cardW, cardH).fillAndStroke('#f8fafc', '#cbd5e1');
      doc.rect(cx, cardsTop, cardW, 18).fill('#1e293b');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#ffffff')
        .text(toPdfText(`DEVIS N° ${q.quote_number}`), cx + 6, cardsTop + 5, {
          width: cardW - 12,
        });

      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#475569').text('Prestataire :', cx + 6, cardsTop + 23);
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#0f172a')
        .text(toPdfText(q.prestataire || '-'), cx + 56, cardsTop + 23, {
          width: cardW - 62,
          ellipsis: true,
        });

      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#475569').text('Adresse :', cx + 6, cardsTop + 37);
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor('#0f172a')
        .text(toPdfText(q.adresse || '-'), cx + 56, cardsTop + 37, {
          width: cardW - 62,
          height: 18,
          ellipsis: true,
        });

      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#475569').text(toPdfText('N° SNTL :'), cx + 6, cardsTop + 56);
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#0f172a')
        .text(toPdfText(q.numero_sntl || '-'), cx + 56, cardsTop + 56, {
          width: cardW - 62,
          ellipsis: true,
        });
    });

    doc.y = cardsTop + cardH + 10;

    // Comparative table
    const cQtyW = 46;
    const cAmtW = 84;
    const cPresW = pageWidth - cQtyW - cAmtW * 3;

    const drawCompareHeader = (y: number) => {
      doc.rect(leftX, y, pageWidth, 22).fillAndStroke('#e2e8f0', '#cbd5e1');
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#0f172a');
      doc.text(toPdfText('Prestation'), leftX + 6, y + 7, { width: cPresW - 12 });
      doc.text(toPdfText('Qté'), leftX + cPresW + 4, y + 7, {
        width: cQtyW - 8,
        align: 'center',
      });
      doc.text(toPdfText('Devis 1 (DH)'), leftX + cPresW + cQtyW + 4, y + 7, {
        width: cAmtW - 8,
        align: 'right',
      });
      doc.text(toPdfText('Devis 2 (DH)'), leftX + cPresW + cQtyW + cAmtW + 4, y + 7, {
        width: cAmtW - 8,
        align: 'right',
      });
      doc.text(toPdfText('Devis 3 (DH)'), leftX + cPresW + cQtyW + cAmtW * 2 + 4, y + 7, {
        width: cAmtW - 8,
        align: 'right',
      });
      return y + 22;
    };

    ensureSpace(50);
    let cmpY = drawCompareHeader(doc.y);

    const q1 = quotes.find((q) => q.quote_number === 1);
    const q2 = quotes.find((q) => q.quote_number === 2);
    const q3 = quotes.find((q) => q.quote_number === 3);

    activeInterventions.forEach((interv, idx) => {
      const m1 = q1?.items.find((it) => it.intervention_id === interv.id)?.montant ?? null;
      const m2 = q2?.items.find((it) => it.intervention_id === interv.id)?.montant ?? null;
      const m3 = q3?.items.find((it) => it.intervention_id === interv.id)?.montant ?? null;

      const textH = doc.heightOfString(toPdfText(interv.prestation), {
        width: cPresW - 12,
      });
      const rH = Math.max(20, textH + 10);
      if (cmpY + rH > doc.page.height - 60) {
        doc.addPage();
        cmpY = drawCompareHeader(40);
      }

      if (idx % 2 === 1) {
        doc.rect(leftX, cmpY, pageWidth, rH).fill('#f8fafc');
      }
      doc.rect(leftX, cmpY, pageWidth, rH).stroke('#cbd5e1');

      doc.font('Helvetica').fontSize(8).fillColor('#0f172a');
      doc.text(toPdfText(interv.prestation), leftX + 6, cmpY + 6, { width: cPresW - 12 });
      doc.text(toPdfText(interv.quantite), leftX + cPresW + 4, cmpY + 6, {
        width: cQtyW - 8,
        align: 'center',
      });
      doc.text(formatAmountDH(m1), leftX + cPresW + cQtyW + 4, cmpY + 6, {
        width: cAmtW - 8,
        align: 'right',
      });
      doc.text(formatAmountDH(m2), leftX + cPresW + cQtyW + cAmtW + 4, cmpY + 6, {
        width: cAmtW - 8,
        align: 'right',
      });
      doc.text(formatAmountDH(m3), leftX + cPresW + cQtyW + cAmtW * 2 + 4, cmpY + 6, {
        width: cAmtW - 8,
        align: 'right',
      });
      cmpY += rH;
    });

    // Total Row
    ensureSpace(30);
    doc.rect(leftX, cmpY, pageWidth, 24).fillAndStroke('#0f172a', '#0f172a');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#ffffff');
    doc.text('TOTAL', leftX + 6, cmpY + 7, { width: cPresW + cQtyW - 12 });
    doc.text(formatAmountDH(q1?.total ?? 0), leftX + cPresW + cQtyW + 4, cmpY + 7, {
      width: cAmtW - 8,
      align: 'right',
    });
    doc.text(formatAmountDH(q2?.total ?? 0), leftX + cPresW + cQtyW + cAmtW + 4, cmpY + 7, {
      width: cAmtW - 8,
      align: 'right',
    });
    doc.text(formatAmountDH(q3?.total ?? 0), leftX + cPresW + cQtyW + cAmtW * 2 + 4, cmpY + 7, {
      width: cAmtW - 8,
      align: 'right',
    });

    doc.y = cmpY + 38;

    // Signature block
    ensureSpace(75);
    const sigY = doc.y;
    const sigW = (pageWidth - 16) / 2;
    doc.rect(leftX, sigY, sigW, 64).stroke('#cbd5e1');
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(toPdfText('Date et visa du demandeur'), leftX + 10, sigY + 8);

    doc.rect(leftX + sigW + 16, sigY, sigW, 64).stroke('#cbd5e1');
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(toPdfText('Visa / Décision du service régional'), leftX + sigW + 26, sigY + 8);

    doc.end();
  });
}
