import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/features/upload/reasons.dart';

void main() {
  test('every rejection code of the API and the client has its own words', () {
    const visitCodes = [
      'invalid_answers',
      'invalid_photos',
      'outlet_not_assigned',
      'unknown_outlet',
      'unknown_config_version',
      'conflict',
      'correction_not_supported',
      // Task results (ADR-0055 p. 8, ADR-0058 p. 8).
      'unknown_task',
      'invalid_task_results',
    ];
    final texts = visitCodes.map(visitRejectionText).toSet();
    expect(texts, hasLength(visitCodes.length));
    expect(texts, isNot(contains(visitRejectionText('500'))));
    expect(
      visitRejectionText('unknown_template'),
      visitRejectionText('unknown_config_version'),
    );
    expect(visitRejectionText(null), 'The server did not accept the visit.');

    const photoCodes = [
      'visit_rejected',
      'too_large',
      'file_missing',
      'not_uploaded',
      'photo_not_found',
      'conflict',
    ];
    final photoTexts = photoCodes.map(photoRejectionText).toSet();
    expect(photoTexts, hasLength(photoCodes.length));
    expect(
      photoRejectionText('size_mismatch'),
      photoRejectionText('not_uploaded'),
    );
    expect(
      photoRejectionText('storage_403'),
      'The server did not accept the photo.',
    );
  });
}
