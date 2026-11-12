import 'package:flutter/widgets.dart';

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
