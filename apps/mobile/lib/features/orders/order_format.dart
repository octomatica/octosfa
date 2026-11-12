import 'package:flutter/widgets.dart';
import 'package:sfa_config/sfa_config.dart' show currencyDigits;

import '../../data/orders.dart' show decimalDigits;

import '../../l10n/language.dart';
import '../../ui/widgets/number_field.dart' show decimalSeparator;

/// [amount] (a decimal string of the API) in [currency], with the decimal separator of the
/// language (ADR-0094 p. 9).
String formatOrderMoney(BuildContext context, String amount, String currency) =>
    context.l10n.orderMoney(
      amount.replaceAll('.', decimalSeparator(context)),
      currency,
    );

/// A canonical discount (`10`, `7.5`) as shown: «−10%», «−7,5%» (spec §11.3).
String formatOrderDiscount(BuildContext context, String discount) => context
    .l10n
    .orderLineDiscount(discount.replaceAll('.', decimalSeparator(context)));

/// A sum the server sent (`numeric(18,4)`: `113.7600`) as money of [currency]: the digits of the
/// currency (ISO 4217), as the server rounded it (RFC-7 «Настройки проекта»).
String formatServerMoney(
  BuildContext context,
  String amount,
  String currency,
) => formatOrderMoney(
  context,
  decimalDigits(amount, currencyDigits(currency)),
  currency,
);
