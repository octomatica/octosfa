import '../../api/generated/models/order_line_upload_input.dart';
import '../../api/generated/models/order_upload_input.dart';
import '../../api/generated/models/order_upload_input_delivery_method.dart';
import '../../data/db/database.dart';
import '../../data/orders.dart';
import '../visit/visit_context.dart' show localDate;
import 'order_snapshot.dart';

/// Whether [visit] still takes the order as its own (ADR-0137 p. 4): open, or finished — not
/// cancelled — on [today] of the project; otherwise the order goes without a visit and yesterday's
/// visit gets no order of today.
bool visitTakesOrder(VisitRow? visit, OrderSettings settings, String today) {
  if (visit == null || visit.cancelledAt != null) return false;
  if (visit.status == VisitStatus.draft) return true;
  final finished = visit.finishedAt;
  if (finished == null) return false;
  final day = settings.timezone.isEmpty
      ? orderToday(settings, finished)
      : localDate(finished, settings.timezone);
  return day == today;
}

/// The body of `PUT /orders/{uuid}` (spec §12.1, RFC-7 «Отправка», ADR-0132 p. 1) from what the
/// worker sees in [snapshot]: the generated model, without the fields of settings that are off
/// (spec §4) and without empty optional fields; no prices or sums of lines (spec §11.6). [visitId]
/// — the visit that still takes the order ([visitTakesOrder]); [now] — the moment of «Send»,
/// `created_on_device_at` (ADR-0139 p. 1). The draft must be sendable.
Map<String, Object?> orderUploadBody(
  OrderSnapshot snapshot, {
  required DateTime now,
  String? visitId,
}) {
  final view = snapshot.view!;
  final draft = view.draft;
  final settings = snapshot.settings;
  String? positive(String? discount) =>
      settings.discountEdit && discount != null && num.parse(discount) > 0
      ? discount
      : null;
  final body = OrderUploadInput(
    outletId: draft.outletId,
    visitId: visitId,
    contractId: draft.contractId!,
    warehouseId: draft.warehouseId!,
    priceListId: draft.priceListId!,
    deliveryDate: draft.deliveryDate!,
    deliveryMethod: settings.deliveryTypeEnabled
        ? OrderUploadInputDeliveryMethod.fromJson(draft.deliveryMethod!)
        : null,
    // Sent always (spec §12.1): «no» while a promotion is chosen instead (ADR-0132 p. 5).
    promoParticipation: settings.promoEnabled
        ? false
        : draft.promoParticipation,
    promoId: settings.promoEnabled ? draft.promoId : null,
    discountPercent: positive(draft.discount),
    comment: draft.comment,
    createdOnDeviceAt: now.toUtc(),
    deviceTotalSum: view.totals?.totalSum,
    lines: [
      for (final l in view.lines)
        OrderLineUploadInput(
          productId: l.productId,
          quantity: l.line.quantity,
          priceListId: l.line.priceListId,
          discountPercent: positive(l.line.discount),
        ),
    ],
  ).toJson();
  body['lines'] = [
    for (final l in body['lines']! as List<Object?>)
      (l! as OrderLineUploadInput).toJson()
        ..removeWhere((_, value) => value == null),
  ];
  body.removeWhere((_, value) => value == null);
  return body;
}
