import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:highstudy_mobile/services/fee_pdf_service.dart';

void main() {
  test('creates a fee statement PDF with a fallback fee item', () async {
    final bytes = await FeePdfService.createStatementPdf({
      'fullName': 'Aarav Sharma',
      'enrollmentNumber': 'LS-2041',
      'courseName': 'Science Foundation',
      'totalFee': 24000,
      'paidFee': 8000,
      'pendingFee': 16000,
    });

    expect(utf8.decode(bytes.take(5).toList()), '%PDF-');
  });

  test('creates a payment receipt PDF from a payment record', () async {
    final bytes = await FeePdfService.createReceiptPdf({
      'receiptNumber': 'LS-REC-2041',
      'paymentDate': '2026-12-04',
      'studentName': 'Aarav Sharma',
      'enrollmentNumber': 'LS-2041',
      'paymentMethod': 'UPI',
      'transactionReference': 'TXN-2041',
      'amount': 8000,
      'status': 'SUCCESS',
    });

    expect(utf8.decode(bytes.take(5).toList()), '%PDF-');
  });
}
