import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/700.css';
import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import type {
  Course,
  FeePaymentRecord,
  StudentProfile,
} from '@highstudy/shared-types';

const PAGE_WIDTH = 595.2756;
const PAGE_HEIGHT = 841.8898;
const NAVY = '#1a2b45';
const MUTED = '#596777';
const GRID = rgb(0.78, 0.81, 0.84);
const RASTER_SCALE = 3;

interface FeeStatementPdfInput {
  templateBytes: Uint8Array;
  student: StudentProfile;
  course?: Course;
  payments: FeePaymentRecord[];
  academicSession?: string;
}

interface TextOptions {
  color?: string;
  minSize?: number;
  bold?: boolean;
}

class PageOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.ceil(PAGE_WIDTH * RASTER_SCALE);
    this.canvas.height = Math.ceil(PAGE_HEIGHT * RASTER_SCALE);
    const context = this.canvas.getContext('2d');
    if (!context) throw new Error('Could not render fee statement text.');
    this.context = context;
    this.context.scale(
      this.canvas.width / PAGE_WIDTH,
      this.canvas.height / PAGE_HEIGHT,
    );
    this.context.textBaseline = 'alphabetic';
  }

  mask(
    x: number,
    y: number,
    width: number,
    height: number,
    fill = '#ffffff',
  ) {
    this.context.fillStyle = fill;
    this.context.fillRect(x, PAGE_HEIGHT - y - height, width, height);
  }

  drawText(
    value: string,
    x: number,
    y: number,
    maxWidth: number,
    size: number,
    options: TextOptions = {},
  ) {
    const text = normalizeText(value);
    let fontSize = size;
    const minSize = options.minSize ?? 5;
    const weight = options.bold ? 700 : 400;

    this.context.fillStyle = options.color ?? NAVY;
    this.context.font = `${weight} ${fontSize}px "Noto Sans Devanagari", Arial, sans-serif`;
    while (
      fontSize > minSize &&
      this.context.measureText(text).width > maxWidth
    ) {
      fontSize -= 0.25;
      this.context.font = `${weight} ${fontSize}px "Noto Sans Devanagari", Arial, sans-serif`;
    }

    this.context.fillText(
      text,
      x,
      PAGE_HEIGHT - y,
      maxWidth,
    );
  }

  toPngBytes() {
    const encoded = this.canvas.toDataURL('image/png').split(',')[1];
    if (!encoded) throw new Error('Could not encode fee statement text.');
    const binary = atob(encoded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  }
}

const pageOverlays = new WeakMap<PDFPage, PageOverlay>();

const getOverlay = (page: PDFPage) => {
  let overlay = pageOverlays.get(page);
  if (!overlay) {
    overlay = new PageOverlay();
    pageOverlays.set(page, overlay);
  }
  return overlay;
};

const normalizeText = (value: string) =>
  value
    .replace(/[•·]/g, '|')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

const fitText = (
  page: PDFPage,
  value: string,
  x: number,
  y: number,
  maxWidth: number,
  size: number,
  options: TextOptions = {},
) => getOverlay(page).drawText(value, x, y, maxWidth, size, options);

const maskText = (
  page: PDFPage,
  x: number,
  y: number,
  width: number,
  height = 13,
  fill = '#ffffff',
) => getOverlay(page).mask(x, y, width, height, fill);

const formatDate = (value?: string) => {
  if (!value) return 'Not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(date);
};

const formatAmount = (value: number) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value);

const titleCase = (value: string) =>
  value
    .toLowerCase()
    .split(/[_\s]+/)
    .map((word) => word ? `${word[0].toUpperCase()}${word.slice(1)}` : '')
    .join(' ');

const accountStatus = (student: StudentProfile) =>
  student.pendingFee > 0
    ? student.paidFee > 0 ? 'Partial' : 'Due'
    : 'Paid';

const drawMaskedValue = (
  page: PDFPage,
  value: string,
  x: number,
  y: number,
  width: number,
  size = 8,
) => {
  maskText(page, x - 1, y - 2, width + 2);
  fitText(page, value || 'Not provided', x, y, width, size);
};

const setPageNumber = (page: PDFPage, number: number) => {
  maskText(page, 539, 20, 15, 11);
  fitText(page, String(number).padStart(2, '0'), 542, 22.7, 10, 7, {
    color: MUTED,
  });
};

const drawStatementPage = (
  page: PDFPage,
  input: FeeStatementPdfInput,
) => {
  const { student, course, payments, academicSession } = input;
  const courseName = student.courseName || course?.name || 'Not provided';
  const classLevel = student.classLevel || course?.classLevel || courseName;
  const advance = Math.max(0, student.paidFee - student.totalFee);
  const statementDate = formatDate(new Date().toISOString());
  const paymentRows = [...payments].sort(
    (left, right) =>
      new Date(right.paymentDate).getTime() - new Date(left.paymentDate).getTime(),
  );

  maskText(page, 49, 687, 465, 14);
  fitText(
    page,
    `Account summary and payment ledger | Statement date: ${statementDate}`,
    51.4,
    690.8,
    450,
    8.5,
    { color: MUTED },
  );

  drawMaskedValue(page, student.fullName, 53.4, 623.6, 192, 8);
  drawMaskedValue(
    page,
    `${student.enrollmentNumber} / ${student.rollNumber}`,
    305.6,
    623.6,
    134,
    7.5,
  );
  drawMaskedValue(page, student.parentName || 'Not provided', 53.4, 586.7, 192, 8);
  drawMaskedValue(
    page,
    `${courseName} / ${classLevel} / ${student.batchName}`,
    305.6,
    586.7,
    134,
    6.8,
  );
  drawMaskedValue(
    page,
    academicSession || 'Not provided',
    53.4,
    549.9,
    134,
    8,
  );
  drawMaskedValue(page, student.branchName, 305.6, 549.9, 192, 8);

  [
    { symbolX: 68.5, amountX: 84.1, amount: student.totalFee },
    { symbolX: 194.7, amountX: 210.2, amount: student.paidFee },
    { symbolX: 320.8, amountX: 336.4, amount: student.pendingFee },
    { symbolX: 446.9, amountX: 462.5, amount: advance },
  ].forEach(({ symbolX, amountX, amount }) => {
    maskText(page, symbolX - 1, 442, 15, 18, '#f3f6fb');
    fitText(page, 'INR', symbolX, 444.1, 14, 5.8, { bold: true });
    maskText(page, amountX - 1, 442, 86, 18, '#f3f6fb');
    fitText(page, formatAmount(amount), amountX, 444.1, 82, 11);
  });

  maskText(page, 380, 366, 54, 11, '#2f5fa9');
  fitText(page, 'PAID (INR)', 382.6, 369.7, 50, 7, {
    color: '#ffffff',
    bold: true,
  });

  const rowY = [341.8, 313.5, 285.1, 256.8, 228.4, 200.1];
  if (paymentRows.length === 0) {
    const y = rowY[0];
    maskText(page, 231, y - 2, 78);
    fitText(page, 'No payment records found', 232.4, y, 75, 7, {
      color: MUTED,
    });
  } else {
    paymentRows.slice(0, rowY.length).forEach((payment, index) => {
      const y = rowY[index];
      const description = `${titleCase(payment.feeType)}${payment.status !== 'SUCCESS' ? ` | ${payment.status}` : ''}`;
      const cells = [
        { x: 53.8, width: 57, value: formatDate(payment.paymentDate) },
        { x: 136, width: 57, value: payment.receiptNumber },
        { x: 232.4, width: 76, value: description },
        { x: 382.6, width: 47, value: formatAmount(payment.amount) },
        { x: 479, width: 29, value: titleCase(payment.paymentMethod) },
      ];
      for (const cell of cells) {
        maskText(page, cell.x - 1, y - 2, cell.width + 3);
        fitText(page, cell.value, cell.x, y, cell.width, 6.6, {
          minSize: 5.2,
        });
      }
    });
  }

  drawMaskedValue(page, 'Not provided', 53.4, 124.7, 134, 7.5);
  drawMaskedValue(page, accountStatus(student), 305.6, 124.7, 70, 7.5);
  drawMaskedValue(
    page,
    `Student status: ${titleCase(student.status)}`,
    53.4,
    87.9,
    192,
    7.5,
  );
  drawMaskedValue(page, statementDate, 305.6, 87.9, 134, 7.5);
  setPageNumber(page, 1);
};

const drawKeyValue = (
  page: PDFPage,
  label: string,
  value: string,
  x: number,
  y: number,
  width: number,
) => {
  fitText(page, `${label}:`, x, y, 76, 6.2, {
    color: MUTED,
    minSize: 5.2,
  });
  fitText(page, value || 'Not provided', x + 78, y, width - 78, 7.2, {
    minSize: 5.4,
  });
};

const drawDetailsPage = (
  page: PDFPage,
  input: FeeStatementPdfInput,
  pageNumber: number,
) => {
  const { student, course, payments } = input;
  maskText(page, 45, 690, 510, 88);

  fitText(page, 'MISSION CARRIER', 51.4, 768.1, 245, 20, { bold: true });
  fitText(page, 'OFFICIAL FEE DOCUMENT', 51.4, 757.1, 245, 8, {
    color: MUTED,
  });
  fitText(page, 'FINANCE', 408.5, 774.1, 100, 8, { color: MUTED });
  fitText(page, 'STUDENT ACCOUNTS', 408.5, 764.1, 120, 7, {
    color: MUTED,
  });
  fitText(page, 'STUDENT DETAILS AND FEE COMPONENTS', 51.4, 724, 490, 14, {
    bold: true,
  });
  fitText(
    page,
    `Student account supplement | Generated ${formatDate(new Date().toISOString())}`,
    51.4,
    710,
    490,
    8,
    { color: MUTED },
  );
  fitText(page, 'STUDENT AND GUARDIAN DETAILS', 51.4, 685, 490, 9, {
    bold: true,
  });

  const courseName = student.courseName || course?.name || 'Not provided';
  const studentDetails = [
    [
      ['Email', student.email],
      ['Phone', student.phone],
    ],
    [
      ['Date of birth', formatDate(student.dateOfBirth)],
      ['Gender', titleCase(student.gender)],
    ],
    [
      ['Admission date', formatDate(student.admissionDate)],
      ['Account status', titleCase(student.status)],
    ],
    [
      ['Course / class', `${courseName} / ${student.classLevel || course?.classLevel || 'Not provided'}`],
      ['Batch / session', `${student.batchName} / ${input.academicSession || 'Not provided'}`],
    ],
    [
      ['Guardian', `${student.parentName || 'Not provided'}${student.parentRelation ? ` (${titleCase(student.parentRelation)})` : ''}`],
      ['Guardian phone', student.parentPhone || 'Not provided'],
    ],
    [
      ['Guardian email', student.parentEmail || 'Not provided'],
      ['Branch', student.branchName],
    ],
    [
      ['Attendance', `${student.attendanceRate}%`],
      ['Study streak', `${student.studyStreakDays} days`],
    ],
    [
      ['Overall score', `${student.overallScorePercent}%`],
      ['Payment records', `${payments.length}`],
    ],
  ];

  studentDetails.forEach((row, index) => {
    const y = 665 - index * 22;
    drawKeyValue(page, row[0][0], row[0][1], 53.4, y, 240);
    drawKeyValue(page, row[1][0], row[1][1], 305.6, y, 235);
  });

  fitText(page, 'FEE COMPONENTS', 51.4, 477, 490, 9, { bold: true });
  page.drawLine({
    start: { x: 51.4, y: 468 },
    end: { x: 543, y: 468 },
    thickness: 0.6,
    color: GRID,
  });
  const breakdown = student.feeBreakdown?.length
    ? student.feeBreakdown
    : [{ label: 'Program fee', amount: student.totalFee }];
  breakdown.forEach((item, index) => {
    const y = 451 - index * 18;
    fitText(page, item.label, 53.4, y, 370, 8);
    fitText(page, `INR ${formatAmount(item.amount)}`, 430, y, 108, 8);
    page.drawLine({
      start: { x: 51.4, y: y - 5 },
      end: { x: 543, y: y - 5 },
      thickness: 0.35,
      color: GRID,
    });
  });

  page.drawLine({
    start: { x: 51.4, y: 77 },
    end: { x: 242, y: 77 },
    thickness: 0.7,
    color: GRID,
  });
  page.drawLine({
    start: { x: 303.6, y: 77 },
    end: { x: 543, y: 77 },
    thickness: 0.7,
    color: GRID,
  });
  fitText(page, 'ACCOUNTS OFFICE', 51.4, 64, 190, 7, { color: MUTED });
  fitText(page, 'AUTHORIZED SIGNATORY', 303.6, 64, 240, 7, {
    color: MUTED,
  });
  fitText(
    page,
    'This statement is issued for information and account reconciliation. Contact the accounts office if an entry appears incorrect.',
    51.4,
    43,
    490,
    6.5,
    { color: MUTED },
  );
  setPageNumber(page, pageNumber);
};

const drawPaymentContinuation = (
  document: PDFDocument,
  payments: FeePaymentRecord[],
  pageNumber: number,
) => {
  const page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  fitText(page, 'MISSION CARRIER', 51.4, 777, 300, 20, { bold: true });
  fitText(page, 'OFFICIAL FEE DOCUMENT | STUDENT ACCOUNTS', 51.4, 762, 400, 8, {
    color: MUTED,
  });
  fitText(page, 'PAYMENT HISTORY CONTINUED', 51.4, 724, 490, 14, {
    bold: true,
  });
  fitText(page, 'Additional transactions for the student account', 51.4, 710, 490, 8, {
    color: MUTED,
  });

  const columns = [
    { x: 51, width: 66, label: 'DATE' },
    { x: 121, width: 91, label: 'RECEIPT NO.' },
    { x: 216, width: 107, label: 'DESCRIPTION' },
    { x: 327, width: 61, label: 'PAID (INR)' },
    { x: 392, width: 65, label: 'MODE' },
    { x: 461, width: 82, label: 'REFERENCE / STATUS' },
  ];
  columns.forEach((column) =>
    fitText(page, column.label, column.x, 682, column.width, 6.2, {
      color: MUTED,
    }),
  );
  page.drawLine({
    start: { x: 51, y: 675 },
    end: { x: 543, y: 675 },
    thickness: 0.7,
    color: GRID,
  });

  payments.forEach((payment, index) => {
    const y = 655 - index * 22;
    const values = [
      formatDate(payment.paymentDate),
      payment.receiptNumber,
      titleCase(payment.feeType),
      formatAmount(payment.amount),
      titleCase(payment.paymentMethod),
      `${payment.transactionReference} / ${payment.status}`,
    ];
    columns.forEach((column, columnIndex) =>
      fitText(page, values[columnIndex], column.x, y, column.width, 6.2, {
        minSize: 5,
      }),
    );
    page.drawLine({
      start: { x: 51, y: y - 5 },
      end: { x: 543, y: y - 5 },
      thickness: 0.35,
      color: GRID,
    });
  });

  fitText(page, 'MISSION CARRIER | OFFICIAL ACCOUNTS DOCUMENT', 45.4, 22.7, 400, 7, {
    color: MUTED,
  });
  fitText(page, String(pageNumber).padStart(2, '0'), 542.1, 22.7, 10, 7, {
    color: MUTED,
  });
  return page;
};

export async function createFeeStatementPdf(input: FeeStatementPdfInput) {
  const template = await PDFDocument.load(input.templateBytes);
  if (template.getPageCount() < 5) {
    throw new Error('The Mission Carrier fee statement template is incomplete.');
  }

  const document = await PDFDocument.create();
  const [statementPage, detailsPage] = await document.copyPages(template, [3, 4]);
  document.addPage(statementPage);
  drawStatementPage(statementPage, input);

  const sortedPayments = [...input.payments].sort(
    (left, right) =>
      new Date(right.paymentDate).getTime() - new Date(left.paymentDate).getTime(),
  );
  const continuationPayments = sortedPayments.slice(6);
  const continuationPageSize = 24;
  for (
    let start = 0;
    start < continuationPayments.length;
    start += continuationPageSize
  ) {
    const pageNumber = document.getPageCount() + 1;
    drawPaymentContinuation(
      document,
      continuationPayments.slice(start, start + continuationPageSize),
      pageNumber,
    );
  }

  document.addPage(detailsPage);
  drawDetailsPage(detailsPage, input, document.getPageCount());

  for (const page of document.getPages()) {
    const overlay = pageOverlays.get(page);
    if (!overlay) continue;
    const image = await document.embedPng(overlay.toPngBytes());
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: PAGE_WIDTH,
      height: PAGE_HEIGHT,
    });
  }
  return document.save();
}
