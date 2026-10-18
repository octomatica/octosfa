import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/generated/export.dart';

/// ADR-0018: the generated client reads both answers of `upload-url` and the photo refusals.
void main() {
  test('upload-url of an uploaded photo: uploaded, no link', () {
    final answer = PhotoUploadUrl.fromJson({'uploaded': true});
    expect(answer.uploaded, isTrue);
    expect(answer.url, isNull);
    expect(answer.headers, isNull);
    expect(answer.expiresAt, isNull);
  });

  test(
    'upload-url of a pending photo: the link with its headers and expiry',
    () {
      final answer = PhotoUploadUrl.fromJson({
        'uploaded': false,
        'url':
            'https://storage.example.test/sfa-photos/key.jpg?X-Amz-Expires=900',
        'headers': {'content-type': 'image/jpeg'},
        'expires_at': '2026-10-18T10:15:00.000Z',
      });
      expect(answer.uploaded, isFalse);
      expect(answer.headers, {'content-type': 'image/jpeg'});
      expect(answer.expiresAt, DateTime.utc(2026, 10, 18, 10, 15));
    },
  );

  test(
    'photo refusals carry a machine code; an unknown one is not an error',
    () {
      PhotoRejectedCode code(String value) => PhotoRejected.fromJson({
        'statusCode': 409,
        'error': 'Conflict',
        'message': 'any',
        'code': value,
      }).code;
      expect(code('not_uploaded'), PhotoRejectedCode.notUploaded);
      expect(code('size_mismatch'), PhotoRejectedCode.sizeMismatch);
      expect(code('conflict'), PhotoRejectedCode.conflict);
      expect(code('photo_not_found'), PhotoRejectedCode.photoNotFound);
      expect(code('added_later'), PhotoRejectedCode.$unknown);
    },
  );
}
