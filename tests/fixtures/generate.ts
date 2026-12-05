import { deflateSync } from 'node:zlib';

import PDFDocument from 'pdfkit';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    const entry = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = entry ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = Buffer.from(type, 'ascii');
  const lenBytes = Buffer.alloc(4);
  lenBytes.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBytes = Buffer.alloc(4);
  crcBytes.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBytes, typeBytes, data, crcBytes]);
}

/**
 * Deterministically builds a valid RGB PNG image in memory (no external image assets).
 */
export function createSolidPng(width = 64, height = 64): Uint8Array {
  const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0; // filter: None
    for (let x = 0; x < width; x += 1) {
      const px = rowOffset + 1 + x * 3;
      raw[px] = 220;
      raw[px + 1] = 225;
      raw[px + 2] = 232;
    }
  }

  return new Uint8Array(
    Buffer.concat([
      signature,
      pngChunk('IHDR', ihdr),
      pngChunk('IDAT', deflateSync(raw)),
      pngChunk('IEND', new Uint8Array(0)),
    ])
  );
}

type PdfOptions = ConstructorParameters<typeof PDFDocument>[0];

function renderPdf(
  build: (doc: InstanceType<typeof PDFDocument>) => void,
  options: PdfOptions = {}
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      compress: false,
      info: {
        Title: 'Synthetic Test Fixture',
        CreationDate: new Date('2026-01-01T00:00:00.000Z'),
      },
      ...options,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

export function createNormalSinglePagePdf(): Promise<Uint8Array> {
  return renderPdf((doc) => {
    doc.font('Helvetica').fontSize(14).text('Synthetic Service Agreement');
    doc.moveDown(0.5);
    doc
      .fontSize(11)
      .text(
        'Section 1: This synthetic contract fixture verifies clean single-page PDF text extraction.'
      );
  });
}

export function createMultiPagePdf(pageCount = 3): Promise<Uint8Array> {
  return renderPdf((doc) => {
    for (let page = 1; page <= pageCount; page += 1) {
      if (page > 1) {
        doc.addPage();
      }
      doc
        .font('Helvetica')
        .fontSize(12)
        .text(`Page ${page} Header: Synthetic clause content for page number ${page}.`);
    }
  });
}

export function createGermanContractPdf(): Promise<Uint8Array> {
  return renderPdf((doc) => {
    doc.font('Helvetica').fontSize(13).text('Muster-Rahmenvertrag (§ 1 Geltungsbereich)');
    doc.moveDown(0.5);
    doc
      .fontSize(11)
      .text(
        'Übersicht für größere Prüfungen: Änderungen an BGB-Verträgen bedürfen der Schriftform.'
      );
    doc.text('Vergütung: 1.250,00 € zzgl. gesetzlicher Umsatzsteuer gemäß § 14 UStG.');
    doc.text('Vertragslaufzeit: zwölf Monate mit Kündigungsfrist.');
    doc.text('Hinweis: E-Mail-Benachrichtigungen sowie Vertrags-\nund Nutzungsbedingungen gelten.');
  });
}

export function createEmptyBlankPdf(): Promise<Uint8Array> {
  return renderPdf(() => {
    // Deliberately blank A4 page: zero text, zero images.
  });
}

export function createScannedImageOnlyPdf(): Promise<Uint8Array> {
  const png = Buffer.from(createSolidPng());
  return renderPdf((doc) => {
    doc.image(png, 0, 0, { width: doc.page.width, height: doc.page.height });
  });
}

export function createHybridTextAndScanPdf(): Promise<Uint8Array> {
  const png = Buffer.from(createSolidPng());
  return renderPdf((doc) => {
    doc
      .font('Helvetica')
      .fontSize(12)
      .text('Digital Page 1: Contract terms with extractable embedded text layer.');
    doc.addPage();
    doc.image(png, 0, 0, { width: doc.page.width, height: doc.page.height });
  });
}

export function createOcrInvisibleLayerPdf(): Promise<Uint8Array> {
  const png = Buffer.from(createSolidPng());
  return renderPdf((doc) => {
    doc.image(png, 0, 0, { width: doc.page.width, height: doc.page.height });
    // PDF text rendering mode 3 = invisible text (standard OCR overlay).
    doc.addContent('3 Tr');
    doc
      .font('Helvetica')
      .fontSize(12)
      .text(
        'Invisible OCR layer text: This scanned page already contains searchable OCR text.',
        50,
        100
      );
    doc.addContent('0 Tr');
  });
}

export function createPasswordProtectedPdf(password = 'test-pass-2026'): Promise<Uint8Array> {
  return renderPdf(
    (doc) => {
      doc.font('Helvetica').fontSize(12).text('Protected synthetic content.');
    },
    {
      userPassword: password,
      ownerPassword: `${password}-owner`,
      pdfVersion: '1.7ext3',
    }
  );
}

export function createAnnotatedFormPdf(): Promise<Uint8Array> {
  return renderPdf((doc) => {
    doc.font('Helvetica').fontSize(12).text('Contract Intake Form');
    doc.initForm();
    doc.formText('partyName', 50, 120, 240, 20, { value: 'Example GmbH' });
    doc.formText('contractRef', 50, 150, 240, 20, { value: 'REF-2026-042' });
  });
}

export function createCorruptedPdf(): Uint8Array {
  return new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< /Broken [unclosed stream\n%%EOF-bad');
}

export function createFakePdfBytes(): Uint8Array {
  return createSolidPng(16, 16);
}

export function createOversizedPdfBytes(byteLength: number): Uint8Array {
  const header = new TextEncoder().encode('%PDF-1.7\n');
  const bytes = new Uint8Array(byteLength);
  bytes.set(header, 0);
  return bytes;
}
