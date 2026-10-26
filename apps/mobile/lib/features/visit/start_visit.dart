import 'package:sfa_config/sfa_config.dart'
    show
        Geofence,
        Product,
        RepeatPerProduct,
        Template,
        geofence,
        gpsRequired,
        productSnapshot,
        templateApplies;

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../data/visits.dart';
import '../../location/geolocation.dart';
import 'visit_context.dart';

/// Templates a visit can start with at [outlet], in config order (ADR-0033 p. 1, ADR-0036 p. 2,
/// ADR-0045): `applies_to` true for the outlet, and
/// - with a [plan] of today here — the template the plan names, or any when it names none;
/// - without one — only those with RFC-2 `allow_unplanned`.
///
/// A visit at a planned outlet counts as planned wherever it starts (Г1), so «Outlets» passes the
/// plan too.
List<Template> availableTemplates(
  CurrentConfig config,
  OutletRow outlet, {
  PlannedVisitRow? plan,
}) {
  final attrs = outletAttributes(outlet);
  final named = plan?.templateKey;
  return [
    for (final t in config.config.templates)
      if ((named != null ? t.key == named : plan != null || t.allowUnplanned) &&
          templateApplies(t, attrs))
        t,
  ];
}

/// The planned visit of [userId] today at [outlet], if any: «today» in the outlet's zone, as the
/// plan is dated (ADR-0041 p. 1).
Future<PlannedVisitRow?> todaysPlan(
  FieldData data,
  String userId,
  OutletRow outlet,
  DateTime now,
) => data.planAt(userId, outlet.id, localDate(now, outlet.timezone));

/// Whether the phone has the SKU data [template] needs (ADR-0033 p. 5): a template without
/// per_product blocks always; otherwise the SKU streams were pulled to the end for the current
/// config and every list of its blocks is on the phone.
Future<bool> skuReady(
  FieldData data,
  CurrentConfig config,
  Template template,
  OutletRow outlet,
) async {
  final lists = [
    for (final b in template.blocks)
      if (b.repeat case final RepeatPerProduct r) r.productList,
  ];
  if (lists.isEmpty) return true;
  if (!await data.skuComplete(config.version)) return false;
  for (final list in lists) {
    if (await data.assortment(list, outlet.id) == null) return false;
  }
  return true;
}

/// The SKU data a template needs was not fully on the phone at the start (ADR-0033 p. 5): no visit
/// was created.
class SkuNotReady implements Exception {
  const SkuNotReady();

  @override
  String toString() => 'SkuNotReady';
}

/// The start of a visit as the worker tapped it (RFC-4 «Начало визита»): the id of the visit to
/// create, the time of the tap, the position if there is one, and where it is against the outlet's
/// geofence.
class VisitStart {
  const VisitStart(
    this.visitId,
    this.startedAt,
    this.point,
    this.geofence, {
    this.warn = false,
  });

  /// Known before the visit exists: the location log records the start with it (ADR-0124 p. 2).
  final String visitId;
  final DateTime startedAt;
  final GeoPoint? point;

  /// Null without coordinates of the start or of the outlet.
  final Geofence? geofence;

  /// Ask «Start anyway» first: the template requires GPS and the start is outside the geofence
  /// (Г3). The geofence informs, it does not forbid.
  final bool warn;
}

/// How long the app waits for coordinates when the template does not require GPS (Г3: «what comes
/// at once»; ADR-0045).
const optionalFixTimeout = Duration(seconds: 3);

/// Takes the time of the tap and the position through the location wrapper (RFC-4, Г3): with
/// `gps.required` up to 10 s, otherwise up to [optionalFixTimeout]. Without a fix in time, or
/// without access, the visit starts without coordinates instead of waiting (S1-6, S3-3).
Future<VisitStart> locateStart(
  FieldWork work,
  OutletRow outlet,
  Template template,
) async {
  final visitId = work.newId();
  final startedAt = work.clock();
  final required = gpsRequired(template);
  final location = await work.location.current(
    source: LocationSource.visitStart,
    visitId: visitId,
    timeout: required ? null : optionalFixTimeout,
  );
  final point = location is LocationFix ? location.point : null;
  final zone = geofence(
    template: template,
    latitude: point?.latitude,
    longitude: point?.longitude,
    outletLatitude: outlet.latitude,
    outletLongitude: outlet.longitude,
    outletRadiusM: outlet.geofenceRadiusM,
  );
  return VisitStart(
    visitId,
    startedAt,
    point,
    zone,
    warn: required && (zone?.outside ?? false),
  );
}

/// Starts a draft visit at [outlet] from [start] ([locateStart]); without one it locates the start
/// itself and does not warn.
///
/// In the transaction that creates the visit go the outlet attributes as they are now and the SKU
/// snapshot of every per_product block: the outlet assortment of its list filtered by
/// `product_filter` (RFC-2, ADR-0033 p. 2–3). A sync may have run since the outlet card opened, so
/// the transaction checks again that [template]'s SKU data is complete for the current config;
/// otherwise it throws [SkuNotReady] and creates nothing (p. 5). Returns the new visit's id.
Future<String> startVisit(
  FieldWork work, {
  required Session session,
  required OutletRow outlet,
  required CurrentConfig config,
  required Template template,
  VisitStart? start,
}) async {
  start ??= await locateStart(work, outlet, template);
  final id = start.visitId;
  await work.visits.createDraft(
    id: id,
    userId: session.user.id,
    projectId: session.project.id,
    outletId: outlet.id,
    configVersion: config.version,
    templateKey: template.key,
    startedAt: start.startedAt,
    start: start.point,
    freeze: () => _freeze(work.data, config, template, outlet),
  );
  return id;
}

Future<FrozenContext> _freeze(
  FieldData data,
  CurrentConfig config,
  Template template,
  OutletRow card,
) async {
  final outlet = await data.outlet(card.id) ?? card;
  final attrs = outletAttributes(outlet);
  final blocks = [
    for (final b in template.blocks)
      if (b.repeat case final RepeatPerProduct r) (b.key, r),
  ];
  if (blocks.isEmpty) return FrozenContext(attrs);
  if (await data.currentVersion() != config.version ||
      !await data.skuComplete(config.version)) {
    throw const SkuNotReady();
  }
  final snapshots = <String, List<SnapshotItem>>{};
  for (final (key, repeat) in blocks) {
    final items = await data.assortment(repeat.productList, outlet.id);
    if (items == null) throw const SkuNotReady();
    final byId = {for (final i in items) i.id: i};
    snapshots[key] = [
      for (final p in productSnapshot(repeat, attrs, [
        for (final i in items) Product(id: i.id, attrs: i.attrs),
      ]))
        byId[p.id]!,
    ];
  }
  return FrozenContext(attrs, snapshots);
}
