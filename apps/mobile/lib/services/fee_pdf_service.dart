import 'dart:typed_data';

import 'package:intl/intl.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

class FeePdfService {
  const FeePdfService._();

  static Future<void> shareStatement(Map<String, dynamic> student) async {
    final bytes = await createStatementPdf(student);
    await Printing.sharePdf(
      bytes: bytes,
      filename: 'fee-statement-${_fileName(student['fullName'])}.pdf',
    );
  }

  static Future<void> shareReceipt(Map<String, dynamic> payment) async {
    final bytes = await createReceiptPdf(payment);
    await Printing.sharePdf(
      bytes: bytes,
      filename: 'fee-receipt-${_fileName(payment['receiptNumber'])}.pdf',
    );
  }

  static Future<Uint8List> createStatementPdf(
    Map<String, dynamic> student,
  ) async {
    final feeBreakdown = _feeBreakdown(
      student['feeBreakdown'],
      _amount(student['totalFee']),
    );
    final listedTotal = feeBreakdown.fold<double>(
      0,
      (sum, item) => sum + _amount(item['amount']),
    );
    final total = student['totalFee'] == null
        ? listedTotal
        : _amount(student['totalFee']);
    final paid = _amount(student['paidFee']);
    final pending = student['pendingFee'] == null
        ? (total > paid ? total - paid : 0.0)
        : _amount(student['pendingFee']);
    final document = pw.Document();

    document.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.all(36),
        build: (context) => [
          _header('Fee Statement'),
          pw.SizedBox(height: 22),
          _infoTable([
            ['Student', _text(student['fullName'], fallback: 'Student')],
            ['Enrollment ID', _text(student['enrollmentNumber'])],
            ['Course', _text(student['courseName'])],
            [
              'Class / Program',
              _text(
                student['classLevel'],
                fallback: _text(student['courseName']),
              ),
            ],
            ['Branch', _text(student['branchName'])],
            ['Batch', _text(student['batchName'])],
            ['Generated', DateFormat.yMMMd().format(DateTime.now())],
          ]),
          pw.SizedBox(height: 20),
          _sectionTitle('Fee breakdown'),
          _amountTable(feeBreakdown),
          pw.SizedBox(height: 16),
          _summaryTable(total: total, paid: paid, pending: pending),
          pw.SizedBox(height: 18),
          _notice(
            'This is a fee statement, not a payment receipt. Payment amounts are based on the institute records available at generation time.',
          ),
        ],
      ),
    );
    return document.save();
  }

  static Future<Uint8List> createReceiptPdf(
    Map<String, dynamic> payment,
  ) async {
    final feeBreakdown = _feeBreakdown(
      payment['feeBreakdown'],
      _amount(payment['amount']),
      fallbackLabel: 'Fee payment',
    );
    final document = pw.Document();

    document.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.all(36),
        build: (context) => [
          _header('Fee Payment Receipt'),
          pw.SizedBox(height: 22),
          _infoTable([
            ['Receipt number', _text(payment['receiptNumber'])],
            ['Payment date', _text(payment['paymentDate'])],
            ['Student', _text(payment['studentName'], fallback: 'Student')],
            ['Enrollment ID', _text(payment['enrollmentNumber'])],
            ['Batch', _text(payment['batchName'])],
            ['Payment method', _text(payment['paymentMethod'])],
            ['Transaction reference', _text(payment['transactionReference'])],
            ['Installment', _text(payment['feeType'])],
            ['Status', _text(payment['status'], fallback: 'Recorded')],
          ]),
          pw.SizedBox(height: 20),
          _sectionTitle('Payment details'),
          _amountTable(feeBreakdown),
          pw.SizedBox(height: 16),
          _summaryTable(
            total: _amount(payment['amount']),
            paid: _amount(payment['amount']),
            pending: 0,
          ),
          pw.SizedBox(height: 18),
          _notice(
            'Computer-generated receipt for the payment record shown above. Confirm payment settlement with your institute.',
          ),
        ],
      ),
    );
    return document.save();
  }

  static pw.Widget _header(String title) => pw.Row(
    crossAxisAlignment: pw.CrossAxisAlignment.start,
    children: [
      pw.Expanded(
        child: pw.Column(
          crossAxisAlignment: pw.CrossAxisAlignment.start,
          children: [
            pw.Text(
              'LEARNING SPACE',
              style: const pw.TextStyle(
                fontSize: 10,
                fontWeight: pw.FontWeight.bold,
                color: PdfColors.indigo700,
                letterSpacing: 1.2,
              ),
            ),
            pw.SizedBox(height: 4),
            pw.Text(
              title,
              style: const pw.TextStyle(
                fontSize: 22,
                fontWeight: pw.FontWeight.bold,
                color: PdfColors.blueGrey900,
              ),
            ),
            pw.SizedBox(height: 4),
            pw.Text(
              'Learn Smarter. Grow Further.',
              style: const pw.TextStyle(
                fontSize: 9,
                color: PdfColors.blueGrey600,
              ),
            ),
          ],
        ),
      ),
      pw.Text(
        DateFormat.yMMMd().format(DateTime.now()),
        style: const pw.TextStyle(fontSize: 9, color: PdfColors.blueGrey600),
      ),
    ],
  );

  static pw.Widget _sectionTitle(String title) => pw.Padding(
    padding: const pw.EdgeInsets.only(bottom: 8),
    child: pw.Text(
      title,
      style: const pw.TextStyle(fontSize: 12, fontWeight: pw.FontWeight.bold),
    ),
  );

  static pw.Widget _infoTable(List<List<String>> rows) => pw.Table(
    border: pw.TableBorder.all(color: PdfColors.grey300, width: 0.6),
    columnWidths: {
      0: const pw.FlexColumnWidth(1),
      1: const pw.FlexColumnWidth(2),
    },
    children: [
      for (final row in rows)
        pw.TableRow(
          children: [
            _cell(row[0], bold: true, background: PdfColors.grey100),
            _cell(row[1]),
          ],
        ),
    ],
  );

  static pw.Widget _amountTable(List<Map<String, dynamic>> breakdown) =>
      pw.Table(
        border: pw.TableBorder.all(color: PdfColors.grey300, width: 0.6),
        columnWidths: {
          0: const pw.FlexColumnWidth(2),
          1: const pw.FlexColumnWidth(1),
        },
        children: [
          pw.TableRow(
            children: [
              _cell('Fee item', bold: true, background: PdfColors.grey100),
              _cell(
                'Amount (INR)',
                bold: true,
                background: PdfColors.grey100,
                align: pw.TextAlign.right,
              ),
            ],
          ),
          for (final item in breakdown)
            pw.TableRow(
              children: [
                _cell(_text(item['label'], fallback: 'Fee')),
                _cell(
                  _money(_amount(item['amount'])),
                  align: pw.TextAlign.right,
                ),
              ],
            ),
        ],
      );

  static pw.Widget _summaryTable({
    required double total,
    required double paid,
    required double pending,
  }) => pw.Table(
    border: pw.TableBorder.all(color: PdfColors.grey300, width: 0.6),
    columnWidths: {
      0: const pw.FlexColumnWidth(2),
      1: const pw.FlexColumnWidth(1),
    },
    children: [
      _summaryRow('Total fees', total),
      _summaryRow('Paid', paid),
      _summaryRow('Balance due', pending),
    ],
  );

  static pw.TableRow _summaryRow(String label, double amount) => pw.TableRow(
    children: [
      _cell(label, bold: true),
      _cell(_money(amount), bold: true, align: pw.TextAlign.right),
    ],
  );

  static pw.Widget _cell(
    String value, {
    bool bold = false,
    PdfColor? background,
    pw.TextAlign align = pw.TextAlign.left,
  }) => pw.Container(
    color: background,
    padding: const pw.EdgeInsets.symmetric(horizontal: 9, vertical: 8),
    child: pw.Text(
      value,
      textAlign: align,
      style: pw.TextStyle(
        fontSize: 9,
        fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
        color: PdfColors.blueGrey900,
      ),
    ),
  );

  static pw.Widget _notice(String text) => pw.Container(
    width: double.infinity,
    padding: const pw.EdgeInsets.all(10),
    decoration: const pw.BoxDecoration(
      color: PdfColors.grey100,
      borderRadius: pw.BorderRadius.all(pw.Radius.circular(6)),
    ),
    child: pw.Text(
      text,
      style: const pw.TextStyle(fontSize: 8, color: PdfColors.blueGrey700),
    ),
  );

  static List<Map<String, dynamic>> _feeBreakdown(
    Object? value,
    double fallbackAmount, {
    String fallbackLabel = 'Program fee',
  }) {
    if (value is List) {
      final items = value.whereType<Map>().map(
        (item) => Map<String, dynamic>.from(item),
      );
      final valid = items
          .where(
            (item) =>
                item['label'] != null &&
                item['amount'] != null &&
                _amount(item['amount']) >= 0,
          )
          .toList();
      if (valid.isNotEmpty) return valid;
    }
    return [
      {'label': fallbackLabel, 'amount': fallbackAmount},
    ];
  }

  static String _text(Object? value, {String fallback = 'Not provided'}) {
    final text = value?.toString().trim() ?? '';
    return text.isEmpty ? fallback : text;
  }

  static double _amount(Object? value) => value is num
      ? value.toDouble()
      : double.tryParse(value?.toString() ?? '') ?? 0;

  static String _money(double amount) =>
      'INR ${NumberFormat.decimalPattern('en_IN').format(amount)}';

  static String _fileName(Object? value) {
    final name = _text(value, fallback: 'record')
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
    return name.isEmpty ? 'record' : name;
  }
}
