import 'package:sfa_config/sfa_config.dart'
    show Product, RepeatPerProduct, Template, productSnapshot, templateApplies;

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

/// The SKU data a template needs was not fully on the phone at the start (ADR-0033 p. 5): no visit
/// was created.
class SkuNotReady implements Exception {
  const SkuNotReady();

  @override
  String toString() => 'SkuNotReady';
}

/// Starts a draft visit at [outlet] (RFC-4 «Начало визита»): the time of the tap and the position
/// through the location wrapper. Without a fix in 10 s, or without access, the visit starts
/// without coordinates instead of waiting (S1-6).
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
