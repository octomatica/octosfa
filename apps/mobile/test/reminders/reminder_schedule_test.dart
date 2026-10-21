import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/features/visit/visit_context.dart' show loadTimeZones;
import 'package:sfa/reminders/reminder_schedule.dart';
import 'package:timezone/timezone.dart' as tz;

void main() {
  setUpAll(loadTimeZones);

  const seven = (hour: 19, minute: 0);

  /// [nextReminderAt] by the wall clock of [zone] at the moment [nowUtc].
  DateTime next(String zone, DateTime nowUtc, ({int hour, int minute}) time) {
    final location = tz.getLocation(zone);
    return nextReminderAt(
      tz.TZDateTime.from(nowUtc, location),
      time,
      at: (y, m, d, h, mi) => tz.TZDateTime(location, y, m, d, h, mi),
    ).toUtc();
  }

  group('parseReminderTime', () {
    test('HH:MM of the project settings', () {
      expect(parseReminderTime('19:00'), (hour: 19, minute: 0));
      expect(parseReminderTime('07:45'), (hour: 7, minute: 45));
    });

    test('anything else is none', () {
      for (final value in [
        null,
        '',
        '7:00',
        '24:00',
        '19:60',
        '19-00',
        ' 19:00',
      ]) {
        expect(parseReminderTime(value), isNull, reason: '$value');
      }
    });
  });

  group('the next reminder by the local clock (S3-11)', () {
    test('before 19:00: today at 19:00 local time', () {
      // 12:00 in Warsaw (UTC+2 in October).
      expect(
        next('Europe/Warsaw', DateTime.utc(2026, 10, 20, 10), seven),
        DateTime.utc(2026, 10, 20, 17),
      );
    });

    test('at or after 19:00: tomorrow', () {
      expect(
        next('Europe/Warsaw', DateTime.utc(2026, 10, 20, 17), seven),
        DateTime.utc(2026, 10, 21, 17),
      );
      expect(
        next('Europe/Warsaw', DateTime.utc(2026, 10, 20, 21, 30), seven),
        DateTime.utc(2026, 10, 21, 17),
      );
    });

    test('the same wall time in another zone is another moment', () {
      expect(
        next('Asia/Kolkata', DateTime.utc(2026, 10, 20, 10), seven),
        DateTime.utc(2026, 10, 20, 13, 30),
      );
      expect(
        next('America/New_York', DateTime.utc(2026, 10, 20, 10), seven),
        DateTime.utc(2026, 10, 20, 23),
      );
    });

    test('across the end of summer time 19:00 stays 19:00 on the wall', () {
      // Warsaw leaves summer time on 25 October 2026: 19:00 is 17:00 UTC before, 18:00 UTC after.
      expect(
        next('Europe/Warsaw', DateTime.utc(2026, 10, 24, 18), seven),
        DateTime.utc(2026, 10, 25, 18),
      );
    });

    test('the project time of the settings', () {
      expect(
        next('Europe/Warsaw', DateTime.utc(2026, 10, 20, 10), (
          hour: 18,
          minute: 30,
        )),
        DateTime.utc(2026, 10, 20, 16, 30),
      );
    });

    test('the phone zone by default', () {
      final now = DateTime(2026, 10, 20, 12);
      expect(nextReminderAt(now, seven), DateTime(2026, 10, 20, 19));
    });
  });
}
