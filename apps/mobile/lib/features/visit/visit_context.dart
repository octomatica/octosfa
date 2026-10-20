import 'dart:convert';

import 'package:sfa_config/sfa_config.dart' hide Duration;
import 'package:timezone/data/latest_all.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;

/// What conditions and the validator see besides the answers (ADR-0025 п. 1): the outlet's
/// attributes and SKU snapshots as they were at the visit start (ADR-0033 p. 3), and the visit
/// date. A visit started by a build without them reads the outlet as it is now and has empty
/// snapshots.
AnswerContext answerContextOf(Template template, VisitContent content) {
  final outlet = content.outlet;
  return AnswerContext(
    outlet:
        content.outletAttrs ??
        (outlet == null ? const {} : outletAttributes(outlet)),
    snapshots: {
      for (final b in template.blocks)
        if (b.repeat is RepeatPerProduct)
          b.key: [
            for (final p in content.snapshots[b.key] ?? const [])
              Product(id: p.id, attrs: p.attrs),
          ],
    },
    // An outlet no longer on the phone leaves its draft without a zone: the phone's date then.
    date: outlet == null
        ? isoDay(content.visit.startedAt.toLocal())
        : localDate(content.visit.startedAt, outlet.timezone),
  );
}

/// The condition context `outlet` (ADR-0026 п. 1): the standard fields with a value and the
/// extra attributes of the import.
Attributes outletAttributes(OutletRow outlet) {
  Object? extra;
  try {
    extra = jsonDecode(outlet.attributes);
  } on FormatException {
    extra = null;
  }
  return {
    for (final (name, value) in [
      ('city', outlet.city),
      ('region', outlet.region),
      ('chain', outlet.chain),
      ('channel', outlet.channel),
    ])
      if (value != null && value.isNotEmpty) name: value,
    if (extra is Map<String, Object?>) ...extra,
  };
}

var _zonesLoaded = false;

/// Loads the time zone database (tens of milliseconds on a phone). The app does it at start, so
/// opening a visit does not wait for it (RFC-4 principle 8); [localDate] loads it if needed.
void loadTimeZones() {
  if (_zonesLoaded) return;
  tzdata.initializeTimeZones();
  _zonesLoaded = true;
}

/// `YYYY-MM-DD` of [at] in the IANA zone [timezone]: the date of a visit as the server counts it
/// (`local_date`, ADR-0025 п. 1). A zone this app does not know falls back to the phone's own.
String localDate(DateTime at, String timezone) {
  loadTimeZones();
  DateTime local;
  try {
    local = tz.TZDateTime.from(at, tz.getLocation(timezone));
  } on tz.LocationNotFoundException {
    local = at.toLocal();
  }
  return isoDay(local);
}

/// The end of the edit window of a visit started at [startedAt] (RFC-4 «Завершение», Г5): the
/// midnight after the visit day in the outlet's zone plus [hours] of the project
/// (`settings.edit_window_hours`), as the server counts it (ADR-0040 p. 3). Without the outlet's
/// zone ([timezone] null or unknown) the phone's own.
DateTime editWindowEnd(DateTime startedAt, String? timezone, int hours) {
  loadTimeZones();
  tz.Location? location;
  try {
    location = timezone == null ? null : tz.getLocation(timezone);
  } on tz.LocationNotFoundException {
    location = null;
  }
  if (location == null) {
    final day = startedAt.toLocal();
    return DateTime(day.year, day.month, day.day + 1, hours).toUtc();
  }
  final day = tz.TZDateTime.from(startedAt, location);
  return tz.TZDateTime(
    location,
    day.year,
    day.month,
    day.day + 1,
    hours,
  ).toUtc();
}
