import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart' show DateFormat;

import '../../data/db/database.dart';
import '../../data/orders.dart';
import '../../l10n/language.dart';

/// A date `YYYY-MM-DD` as on the mock-ups: «14.11», «14 Nov».
String orderShortDate(BuildContext context, String date) {
  final locale = Localizations.localeOf(context);
  final day = DateTime.tryParse(date);
  if (day == null) return date;
  return DateFormat(
    locale.languageCode == 'ru' ? 'dd.MM' : 'd MMM',
    locale.toLanguageTag(),
  ).format(day);
}

/// What a refusal of the server says (spec §12.2, RFC-7 codes, ADR-0139 p. 4): a past date and a
/// generic check — the texts of the spec; a closed day — with the date, as on the mock-up; an
/// inactive contract — «The selected contract is no longer available»; a line without price; any
/// other code — «Failed to send the order».
String orderRefusalText(
  BuildContext context,
  OrderRefusal refusal,
  OrderDraftRow draft,
) {
  final l10n = context.l10n;
  return switch (refusal.code) {
    'delivery_date_not_future' => l10n.orderDateNotFuture,
    'delivery_date_closed' => l10n.orderRefusedDateClosed(
      orderShortDate(context, _sentDate(draft) ?? draft.deliveryDate ?? ''),
    ),
    'contract_inactive' => l10n.orderContractGone,
    'no_price' => l10n.orderRefusedNoPrice,
    'validation' => l10n.orderRefusedValidation,
    _ => l10n.orderRefusedOther,
  };
}

/// The delivery date of the refused body: the one the server checked.
String? _sentDate(OrderDraftRow draft) {
  try {
    return switch (draft.body) {
      final String json => switch (jsonDecode(json)) {
        {'delivery_date': final String date} => date,
        _ => null,
      },
      null => null,
    };
  } on Object {
    return null;
  }
}

/// A cause about a field of the order, as shown in the details card: «Delivery date: the outlet is
/// closed on this day».
String orderFieldCauseText(BuildContext context, RefusalCause cause) {
  final l10n = context.l10n;
  final field = switch (cause.field) {
    'contract_id' => l10n.orderContract,
    'warehouse_id' => l10n.orderWarehouse,
    'price_list_id' => l10n.orderPriceList,
    'delivery_date' => l10n.orderDeliveryDate,
    'delivery_method' => l10n.orderDeliveryMethod,
    'promo_id' => l10n.orderPromo,
    'discount_percent' => l10n.orderDiscount,
    'comment' => l10n.orderComment,
    _ => l10n.orderDraftDetails,
  };
  final reason = switch (cause.code) {
    'not_future' => l10n.orderDateNotFuture,
    'closed' => l10n.orderDateClosed,
    'inactive' ||
    'unknown' when cause.field == 'contract_id' => l10n.orderContractGone,
    _ => l10n.orderFieldRefused,
  };
  return l10n.orderFieldCause(field, reason);
}

/// A cause about a line (RFC-4 «Отклонён»: e.g. `no_price` next to the line).
String orderLineCauseText(BuildContext context, RefusalCause cause) =>
    cause.code == 'no_price'
    ? context.l10n.orderLineNoPrice
    : context.l10n.orderLineRefused;

/// The confirmation of spec §6.4: one draft, or all of them; true — confirmed.
Future<bool> confirmOrderDelete(
  BuildContext context, {
  required bool all,
}) async {
  final l10n = context.l10n;
  return await showAdaptiveDialog<bool>(
        context: context,
        builder: (context) => AlertDialog.adaptive(
          key: const Key('order.delete_dialog'),
          content: Text(
            all ? l10n.ordersDeleteAllConfirm : l10n.orderDeleteConfirm,
          ),
          actions: [
            TextButton(
              key: const Key('order.delete_cancel'),
              onPressed: () => Navigator.of(context).pop(false),
              child: Text(l10n.cancel),
            ),
            TextButton(
              key: const Key('order.delete_confirm'),
              onPressed: () => Navigator.of(context).pop(true),
              child: Text(l10n.orderDelete),
            ),
          ],
        ),
      ) ??
      false;
}
