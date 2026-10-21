/// A wall-clock time of the day in some time zone: `DateTime(...)` for the phone's own zone, a
/// `TZDateTime` of a location in tests.
typedef WallClock = DateTime Function(
  int year,
  int month,
  int day,
  int hour,
  int minute,
);

DateTime _local(int year, int month, int day, int hour, int minute) =>
    DateTime(year, month, day, hour, minute);

/// The reminder time of the project settings (`sync_reminder_time`, `HH:MM`), or null if it is
/// not one.
({int hour, int minute})? parseReminderTime(String? value) {
  final match = RegExp(r'^(\d{2}):(\d{2})$').firstMatch(value ?? '');
  if (match == null) return null;
  final hour = int.parse(match[1]!);
  final minute = int.parse(match[2]!);
  if (hour > 23 || minute > 59) return null;
  return (hour: hour, minute: minute);
}

/// The next moment after [now] when the wall clock of [at]'s zone shows [hour]:[minute]: today if
/// it is still ahead, otherwise tomorrow (RFC-4 «Конец дня»: «в 19:00 по местному времени»).
///
/// [now] is a moment in the same zone as [at] (`DateTime.now()` for the phone's zone). A day whose
/// clock skips that time (a DST change) gets the moment the clock normalises it to.
DateTime nextReminderAt(
  DateTime now,
  ({int hour, int minute}) time, {
  WallClock at = _local,
}) {
  final today = at(now.year, now.month, now.day, time.hour, time.minute);
  if (today.isAfter(now)) return today;
  return at(now.year, now.month, now.day + 1, time.hour, time.minute);
}
