import 'package:sfa_config/sfa_config.dart' show Template;

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../location/geolocation.dart';

/// Templates a visit outside the plan can start with. Slice 1 has no visit plan (slice 3), so only
/// these (RFC-2 `allow_unplanned`; `applies_to` is not published in slice 1).
List<Template> unplannedTemplates(CurrentConfig config) =>
    config.config.templates.where((t) => t.allowUnplanned).toList();

/// Starts a draft visit at [outlet] (RFC-4 «Начало визита»): the time of the tap and the position
/// through the location wrapper. Without a fix in 10 s, or without access, the visit starts
/// without coordinates instead of waiting (S1-6). Returns the new visit's id.
Future<String> startVisit(
  FieldWork work, {
  required Session session,
  required OutletRow outlet,
  required CurrentConfig config,
  required Template template,
}) async {
  final startedAt = work.clock();
  final location = await work.location.current();
  final id = work.newId();
  await work.visits.createDraft(
    id: id,
    userId: session.user.id,
    projectId: session.project.id,
    outletId: outlet.id,
    configVersion: config.version,
    templateKey: template.key,
    startedAt: startedAt,
    start: location is LocationFix ? location.point : null,
  );
  return id;
}
