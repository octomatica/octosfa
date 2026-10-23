import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/visit/answer_errors.dart';
import 'package:sfa/features/visit/visit_context.dart';

import '../helpers/l10n.dart';

import 'package:sfa/ui/widgets/date_fields.dart' show isoDay;
import 'package:sfa_config/sfa_config.dart' hide Duration;

OutletRow _outlet({
  String? city = 'Gdańsk',
  String? chain,
  String? channel = '',
  String attributes = '{"format": "super"}',
  String timezone = 'Europe/Warsaw',
}) => OutletRow(
  id: 'o',
  own: true,
  externalCode: 'X',
  name: 'Shop',
  city: city,
  chain: chain,
  channel: channel,
  timezone: timezone,
  attributes: attributes,
  active: true,
);

void main() {
  group('localDate', () {
    test('is the date in the outlet zone, not on the phone', () {
      final at = DateTime.utc(2026, 10, 18, 22, 30);
      expect(localDate(at, 'Europe/Warsaw'), '2026-10-19');
      expect(localDate(at, 'America/New_York'), '2026-10-18');
      expect(
        localDate(DateTime.utc(2026, 10, 19, 11), 'Pacific/Kiritimati'),
        '2026-10-20',
      );
    });

    test('an unknown zone falls back to the phone', () {
      final at = DateTime.utc(2026, 10, 18, 12);
      expect(localDate(at, 'Mars/Olympus'), isoDay(at.toLocal()));
    });
  });

  test(
    'outlet attributes: standard fields with a value, then the extra ones',
    () {
      expect(outletAttributes(_outlet(chain: 'A')), {
        'city': 'Gdańsk',
        'chain': 'A',
        'format': 'super',
      });
      expect(outletAttributes(_outlet(attributes: 'not json')), {
        'city': 'Gdańsk',
      });
      expect(outletAttributes(_outlet(city: null, attributes: '[]')), isEmpty);
    },
  );

  group('errorText', () {
    final config = parseVisitConfig('''
{"schema_version": 1, "config_version": 1, "published_at": "2026-10-19T00:00:00Z",
 "currency": "PLN", "templates": [{"key": "t", "title": "T", "blocks": [
  {"key": "b", "title": "B", "required": true, "repeat": {"mode": "single"}, "questions": [
   {"key": "n", "type": "number", "label": "N", "min": 1.5, "max": 10, "integer": true},
   {"key": "n2", "type": "number", "label": "N2"},
   {"key": "m", "type": "money", "label": "M", "min": "0.01", "max": "99.99"},
   {"key": "t", "type": "text", "label": "T", "max_length": 3},
   {"key": "s", "type": "multiselect", "label": "S", "min_selected": 2, "max_selected": 3,
    "options": [{"key": "a", "label": "A"}]},
   {"key": "p", "type": "photo", "label": "P", "min_count": 2},
   {"key": "d", "type": "date", "label": "D", "min": "-7d", "max": "2026-12-31"},
   {"key": "r", "type": "daterange", "label": "R", "min": "2026-02-31", "max_days": 14}
  ]}]}]}
''');
    final questions = {
      for (final q in config.templates.single.blocks.single.questions) q.key: q,
    };
    String text(String? key, AnswerErrorCode code) =>
        errorText(questions[key], code, en, visitDate: '2026-10-18');

    test('says what is wrong in plain words', () {
      expect(text(null, AnswerErrorCode.required), 'The block is not started');
      expect(text('p', AnswerErrorCode.required), 'Take a photo');
      expect(text('n', AnswerErrorCode.required), 'Not answered');
      expect(text('p', AnswerErrorCode.tooFew), 'Take at least 2 photos');
      expect(
        text('p', AnswerErrorCode.tooMany),
        'Too many photos: remove some',
      );
      expect(text('s', AnswerErrorCode.tooFew), 'Choose at least 2');
      expect(text('s', AnswerErrorCode.tooMany), 'Choose at most 3');
      expect(text('n', AnswerErrorCode.tooSmall), 'Must be at least 1.5');
      expect(text('n', AnswerErrorCode.tooLarge), 'Must be at most 10');
      expect(text('n', AnswerErrorCode.invalidValue), 'Enter a whole number');
      expect(text('n2', AnswerErrorCode.tooSmall), 'Too small');
      expect(text('n2', AnswerErrorCode.tooLarge), 'Too large');
      expect(text('n2', AnswerErrorCode.invalidValue), 'Check the answer');
      expect(text('m', AnswerErrorCode.tooSmall), 'Must be at least 0.01');
      expect(text('m', AnswerErrorCode.tooLarge), 'Must be at most 99.99');
      expect(text('t', AnswerErrorCode.tooLong), 'At most 3 characters');
      expect(
        text('d', AnswerErrorCode.tooSmall),
        'Must be on or after 2026-10-11',
      );
      expect(
        text('d', AnswerErrorCode.tooLarge),
        'Must be on or before 2026-12-31',
      );
      // A broken bound is shown as written.
      expect(
        text('r', AnswerErrorCode.tooSmall),
        'Must be on or after 2026-02-31',
      );
      expect(
        text('r', AnswerErrorCode.invalidRange),
        'The start is after the end',
      );
      expect(text('r', AnswerErrorCode.periodTooLong), 'At most 14 days');
    });
  });

  test('a draft whose outlet left the phone counts the phone date', () {
    final started = DateTime.utc(2026, 10, 18, 12);
    final content = VisitContent(
      VisitRow(
        id: 'v',
        userId: 'u',
        projectId: 'p',
        outletId: 'gone',
        configVersion: 1,
        templateKey: 't',
        revision: 1,
        status: VisitStatus.draft,
        startedAt: started,
      ),
      null,
      const {},
      const {},
    );
    final template = parseVisitConfig(
      '{"schema_version": 1, "config_version": 1, '
      '"published_at": "2026-10-19T00:00:00Z", "currency": "PLN", "templates": '
      '[{"key": "t", "title": "T", "blocks": [{"key": "s", "title": "S", '
      '"repeat": {"mode": "per_product", "product_list": "l"}, "questions": []}]}]}',
    ).templates.single;

    final context = answerContextOf(template, content);

    expect(context.outlet, isEmpty);
    expect(context.date, isoDay(started.toLocal()));
    // No SKU snapshot on the phone before task 2.11: the block has nothing to fill in.
    expect(context.snapshots, {'s': isEmpty});
  });
}
