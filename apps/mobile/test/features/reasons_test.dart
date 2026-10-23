import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/features/upload/reasons.dart';

import '../helpers/l10n.dart';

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
    final texts = visitCodes.map((c) => visitRejectionText(c, en)).toSet();
    expect(texts, hasLength(visitCodes.length));
    expect(texts, isNot(contains(visitRejectionText('500', en))));
    expect(
      visitRejectionText('unknown_template', en),
      visitRejectionText('unknown_config_version', en),
    );
    expect(
      visitRejectionText(null, en),
      'The server did not accept the visit.',
    );

    const photoCodes = [
      'visit_rejected',
      'too_large',
      'file_missing',
      'not_uploaded',
      'photo_not_found',
      'conflict',
    ];
    final photoTexts = photoCodes.map((c) => photoRejectionText(c, en)).toSet();
    expect(photoTexts, hasLength(photoCodes.length));
    expect(
      photoRejectionText('size_mismatch', en),
      photoRejectionText('not_uploaded', en),
    );
    expect(
      photoRejectionText('storage_403', en),
      'The server did not accept the photo.',
    );
  });
}
