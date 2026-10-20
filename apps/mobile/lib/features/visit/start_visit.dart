import 'package:sfa_config/sfa_config.dart'
    show
        Attributes,
        Product,
        RepeatPerProduct,
        Template,
        productSnapshot,
        templateApplies;

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../data/visits.dart';
import '../../location/geolocation.dart';
import 'visit_context.dart';

/// Templates a visit outside the plan can start with at [outlet] (ADR-0033 p. 1): RFC-2
/// `allow_unplanned` (no visit plan before slice 3) and `applies_to` true for the outlet, in
/// config order.
List<Template> availableTemplates(CurrentConfig config, OutletRow outlet) {
  final attrs = outletAttributes(outlet);
  return [
    for (final t in config.config.templates)
      if (t.allowUnplanned && templateApplies(t, attrs)) t,
  ];
}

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

/// Starts a draft visit at [outlet] (RFC-4 «Начало визита»): the time of the tap and the position
/// through the location wrapper. Without a fix in 10 s, or without access, the visit starts
/// without coordinates instead of waiting (S1-6). With the visit, in one transaction, go the
/// outlet attributes and the SKU snapshot of every per_product block: the outlet assortment of its
/// list filtered by `product_filter` (RFC-2, ADR-0033 p. 2–3). Returns the new visit's id.
Future<String> startVisit(
  FieldWork work, {
  required Session session,
  required OutletRow outlet,
  required CurrentConfig config,
  required Template template,
}) async {
  final startedAt = work.clock();
  final location = await work.location.current();
  final attrs = outletAttributes(outlet);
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
    outletAttrs: attrs,
    snapshots: () => _snapshots(work.data, template, outlet, attrs),
  );
  return id;
}

Future<Map<String, List<SnapshotItem>>> _snapshots(
  FieldData data,
  Template template,
  OutletRow outlet,
  Attributes attrs,
) async {
  final snapshots = <String, List<SnapshotItem>>{};
  for (final block in template.blocks) {
    if (block.repeat case final RepeatPerProduct repeat) {
      final items =
          await data.assortment(repeat.productList, outlet.id) ??
          const <SnapshotItem>[];
      final byId = {for (final i in items) i.id: i};
      snapshots[block.key] = [
        for (final p in productSnapshot(repeat, attrs, [
          for (final i in items) Product(id: i.id, attrs: i.attrs),
        ]))
          byId[p.id]!,
      ];
    }
  }
  return snapshots;
}
