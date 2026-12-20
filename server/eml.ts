import crypto from 'crypto';

function encodeRfc2047Utf8(text: string): string {
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

function wrapBase64(b64: string): string {
  return (b64.match(/.{1,76}/g) ?? []).join('\r\n');
}

export function buildEmlDraftBuffer(params: {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  attachment?: {
    filename: string;
    contentType: string;
    buffer: Buffer;
  } | null;
}): Buffer {
  const headers: string[] = [
    'MIME-Version: 1.0',
    'X-Unsent: 1',
    `To: ${params.to.join(', ')}`,
  ];
  if (params.cc && params.cc.length > 0) {
    headers.push(`Cc: ${params.cc.join(', ')}`);
  }
  if (params.bcc && params.bcc.length > 0) {
    headers.push(`Bcc: ${params.bcc.join(', ')}`);
  }
  headers.push(`Subject: ${encodeRfc2047Utf8(params.subject)}`);

  const buildBodyPart = (): string[] => {
    if (!params.bodyHtml) {
      return [
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(params.bodyText, 'utf8').toString('base64')),
      ];
    }
    const altBoundary = `----=_FlotteControleAlt_${crypto.randomBytes(12).toString('hex')}`;
    return [
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      '',
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(Buffer.from(params.bodyText, 'utf8').toString('base64')),
      `--${altBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(Buffer.from(params.bodyHtml, 'utf8').toString('base64')),
      `--${altBoundary}--`,
    ];
  };

  if (!params.attachment) {
    headers.push(...buildBodyPart());
    return Buffer.from(`${headers.join('\r\n')}\r\n`, 'utf8');
  }

  const boundary = `----=_FlotteControle_${crypto.randomBytes(12).toString('hex')}`;
  const safeFilename = params.attachment.filename.replace(/["\r\n]/g, '_');
  headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
  headers.push('');
  headers.push(`--${boundary}`);
  headers.push(...buildBodyPart());
  headers.push(`--${boundary}`);
  headers.push(`Content-Type: ${params.attachment.contentType}; name="${safeFilename}"`);
  headers.push('Content-Transfer-Encoding: base64');
  headers.push(`Content-Disposition: attachment; filename="${safeFilename}"`);
  headers.push('');
  headers.push(wrapBase64(params.attachment.buffer.toString('base64')));
  headers.push(`--${boundary}--`);

  return Buffer.from(`${headers.join('\r\n')}\r\n`, 'utf8');
}
