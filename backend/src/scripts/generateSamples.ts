import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES_DIR = path.resolve(__dirname, '../../../samples');

function createPdfFile(filePath: string, title: string, pages: Array<{ heading: string; lines: string[] }>): Promise<void> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);

    pages.forEach((page, idx) => {
      if (idx > 0) doc.addPage();
      doc.fontSize(16).font('Helvetica-Bold').text(title, { align: 'left' });
      doc.moveDown(0.4);
      doc.fontSize(12).font('Helvetica-Bold').fillColor('#1e293b').text(page.heading);
      doc.moveDown(0.6);
      doc.fontSize(10.5).font('Helvetica').fillColor('#0f172a');
      for (const line of page.lines) {
        doc.text(line, { lineGap: 4 });
        doc.moveDown(0.25);
      }
    });

    doc.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
  });
}

export async function generateSyntheticSamples(targetDir = SAMPLES_DIR): Promise<string[]> {
  fs.mkdirSync(targetDir, { recursive: true });

  const pdf1 = path.join(targetDir, '01_credit_application_form.pdf');
  await createPdfFile(pdf1, 'COMMERCIAL CREDIT FACILITY APPLICATION FORM', [
    {
      heading: 'Section 1 — Applicant & Financial Declaration (Page 1)',
      lines: [
        'Application ID: APP-2026-9042',
        'Application Date: 2026-10-15',
        'Company Name: Meridian Horizon Logistics Pty Ltd',
        'ABN: 84 612 990 341',
        'Licence Number: TFL-2024-88410',
        'Registered Address: Level 8, 420 Collins Street, Melbourne VIC 3000',
        'Director: Elena Vance',
        'Contact Email: finance@meridian-horizon.example.com',
        'Annual Revenue: $4,850,000',
        'Net Profit: $620,000',
        'Total Assets: $3,400,000',
        'Requested Facility Amount: $1,200,000',
        'Declared Use of Proceeds: Fleet electrification and automated warehouse sorting equipment.',
      ],
    },
    {
      heading: 'Section 2 — Covenants & Undertakings (Page 2)',
      lines: [
        'Effective Date: 2026-11-01',
        '1. Borrower must maintain a minimum unrestricted cash reserve of $250,000 at all times during the facility term.',
        '2. Borrower shall submit quarterly management financial statements within 30 business days after quarter end.',
        '3. Borrower is obligated to notify the lender within 10 business days of any regulatory licence suspension or change of registered office.',
        '4. Signed by Elena Vance, Managing Director, Meridian Horizon Logistics Pty Ltd.',
      ],
    },
  ]);

  const csvPath = path.join(targetDir, '02_financial_ledger_fy2026.csv');
  const csvContent = [
    'Quarter,Company_Name,Revenue,Operating_Expenses,Net_Profit,Cash_Balance,Total_Assets,Total_Liabilities',
    'FY26-Q1,Meridian Horizon Logistics Pty Ltd,980000,875000,105000,310000,2950000,1920000',
    'FY26-Q2,Meridian Horizon Logistics Pty Ltd,1040000,925000,115000,295000,3010000,1905000',
    'FY26-Q3,Meridian Horizon Logistics Pty Ltd,1010000,905000,105000,260000,3040000,1895000',
    'FY26-Q4,Meridian Horizon Logistics Pty Ltd,1090000,970000,120000,285000,3120000,1890000',
  ].join('\n');
  fs.writeFileSync(csvPath, csvContent, 'utf-8');

  const txtPath = path.join(targetDir, '03_transport_licence_registry_extract.txt');
  const txtContent = [
    'NATIONAL FREIGHT & TRANSPORT REGULATOR — OFFICIAL REGISTRY EXTRACT',
    'Report Date: 2026-10-18',
    'Legal Name: Meridian Horizon Logistics Pty Ltd',
    'ABN: 84 612 990 341',
    'Licence Number: TFL-2023-77109',
    'Licence Status: Active (Conditional Renewal Pending)',
    'Registered Office Address: Suite 302, 118 Queen Street, Melbourne VIC 3000',
    'Authorised Signatory: Marcus Thorne (Operations Director)',
    'Expiry Date: 2027-03-31',
    'Statutory Obligations:',
    '- Operator must notify the regulator within 14 days of any change of registered address or directors.',
    '- Operator shall maintain valid heavy-vehicle fleet insurance of at least $10,000,000 public liability.',
    'Note: No updated Collins Street office filing has been lodged with the registry as of 2026-10-18.',
  ].join('\n');
  fs.writeFileSync(txtPath, txtContent, 'utf-8');

  const pdf2 = path.join(targetDir, '04_auditor_risk_memo.pdf');
  await createPdfFile(pdf2, 'INDEPENDENT CREDIT & RISK REVIEW MEMORANDUM', [
    {
      heading: 'Summary of Verified Financial Position (FY2026)',
      lines: [
        'Report Date: 2026-10-22',
        'Entity: Meridian Horizon Logistics Pty Ltd',
        'ABN: 84 612 990 341',
        'Annual Revenue: $4,120,000',
        'Net Profit: $445,000',
        'Total Liabilities: $1,890,000',
        'Reviewer Observations:',
        'The FY2026 ledger shows total revenue of $4,120,000 and net profit of $445,000, which is $730,000 lower in revenue than declared on the credit application form.',
        'Additionally, the current ATO Tax Clearance Certificate and signed board resolution were not included in the submission pack.',
        'Reviewer must verify why the application form cites Licence Number TFL-2024-88410 while the official registry lists TFL-2023-77109.',
      ],
    },
  ]);

  return [pdf1, csvPath, txtPath, pdf2];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateSyntheticSamples()
    .then((files) => {
      console.log(`Generated ${files.length} synthetic sample documents in ${SAMPLES_DIR}:`);
      for (const f of files) console.log(` - ${path.basename(f)}`);
    })
    .catch((err) => {
      console.error('Failed to generate sample documents:', err);
      process.exit(1);
    });
}
