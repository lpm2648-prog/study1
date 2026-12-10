import 'package:flutter_test/flutter_test.dart';
import 'package:highstudy_mobile/services/question_pdf_service.dart';

void main() {
  test('parses numbered questions and A-D choices from extracted PDF text', () {
    final questions = QuestionPdfService.parseQuestionText(
      '1. Which is a prime number? A) 4 B) 5 C) 6 D) 8\n'
      'Q2. Choose the water formula. (A) CO2 (B) H2O (C) O2 (D) N2',
    );

    expect(questions, hasLength(2));
    expect(questions.first.questionText, 'Which is a prime number?');
    expect(questions.first.options, ['4', '5', '6', '8']);
    expect(questions[1].options, ['CO2', 'H2O', 'O2', 'N2']);
    expect(questions.first.correctOptionIndex, isNull);
  });

  test('rejects PDFs without numbered questions', () {
    expect(
      () => QuestionPdfService.parseQuestionText('A) One B) Two'),
      throwsFormatException,
    );
  });
}
