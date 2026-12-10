import 'dart:typed_data';

import 'package:pdfrx/pdfrx.dart';

class ImportedExamQuestion {
  const ImportedExamQuestion({
    required this.questionText,
    required this.options,
    this.correctOptionIndex,
  });

  final String questionText;
  final List<String> options;
  final int? correctOptionIndex;
}

class QuestionPdfService {
  const QuestionPdfService._();

  static Future<List<ImportedExamQuestion>> parsePdf(Uint8List bytes) async {
    if (bytes.length > 20 * 1024 * 1024) {
      throw const FormatException('PDF files must be 20 MB or smaller.');
    }

    final document = await PdfDocument.openData(bytes);
    try {
      if (document.pages.length > 100) {
        throw const FormatException('Question PDFs are limited to 100 pages.');
      }

      final lines = <String>[];
      for (final page in document.pages) {
        final pageText = await page.loadText();
        if (pageText == null) continue;
        lines.addAll(
          pageText.fullText
              .split(RegExp(r'[\r\n]+'))
              .map((line) => line.replaceAll(RegExp(r'\s+'), ' ').trim())
              .where((line) => line.isNotEmpty),
        );
      }
      return parseQuestionText(lines.join('\n'));
    } finally {
      await document.dispose();
    }
  }

  static List<ImportedExamQuestion> parseQuestionText(String text) {
    final questionHeading = RegExp(
      r'^(?:Q(?:uestion)?\s*)?(\d{1,3})[.):]\s*(.+)$',
      caseSensitive: false,
    );
    final blocks = <String>[];
    var currentBlock = '';

    for (final rawLine in text.split(RegExp(r'[\r\n]+'))) {
      final line = rawLine.replaceAll(RegExp(r'\s+'), ' ').trim();
      if (line.isEmpty) continue;
      final heading = questionHeading.firstMatch(line);
      if (heading != null) {
        if (currentBlock.isNotEmpty) blocks.add(currentBlock.trim());
        currentBlock = heading.group(2)!.trim();
      } else if (currentBlock.isNotEmpty) {
        currentBlock = '$currentBlock $line';
      }
    }
    if (currentBlock.isNotEmpty) blocks.add(currentBlock.trim());

    final questions = blocks
        .map(_parseQuestionBlock)
        .where((question) => question != null)
        .cast<ImportedExamQuestion>()
        .toList();
    if (questions.isEmpty) {
      throw const FormatException(
        'No numbered questions were found. Use a text-based PDF with questions numbered 1., 2., and so on.',
      );
    }
    return questions;
  }

  static ImportedExamQuestion? _parseQuestionBlock(String block) {
    final optionHeading = RegExp(
      r'(?:^|\s)(?:\(([A-D])\)|([A-D])[).:])\s*',
      caseSensitive: false,
    );
    final markers = optionHeading.allMatches(block).toList();
    if (markers.isEmpty) {
      return ImportedExamQuestion(
        questionText: block,
        options: const ['', '', '', ''],
      );
    }

    final questionText = block.substring(0, markers.first.start).trim();
    if (questionText.isEmpty) return null;
    final options = <String>[];
    for (var index = 0; index < markers.length && index < 4; index++) {
      final marker = markers[index];
      final start = marker.end;
      final end = index + 1 < markers.length && index + 1 < 4
          ? markers[index + 1].start
          : block.length;
      options.add(block.substring(start, end).trim());
    }
    while (options.length < 4) {
      options.add('');
    }
    return ImportedExamQuestion(questionText: questionText, options: options);
  }
}
