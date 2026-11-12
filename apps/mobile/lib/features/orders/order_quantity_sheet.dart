import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:sfa_config/sfa_config.dart' show parseDiscount;

import '../../data/orders.dart' show LineChange;
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/choice_chips.dart';
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/test_id.dart';
import 'order_format.dart';
import 'quantity_form.dart';

/// «Could not determine the price type…» (spec §8): nothing is added.
Future<void> showPriceTypeUnresolved(BuildContext context) => showDialog<void>(
  context: context,
  builder: (context) => AlertDialog(
    key: const Key('order.price_type_unresolved'),
    content: Text(context.l10n.orderPriceTypeUnresolved),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(MaterialLocalizations.of(context).okButtonLabel),
      ),
    ],
  ),
);

/// «Quantity» for the products of [form] (RFC-4 «Заказы» «Количество», spec §9.6) in a bottom
/// sheet; pops with the lines to store, null — cancelled. Products no price type can be found for
/// are refused before the sheet opens (spec §8).
Future<List<LineChange>?> editQuantity(
  BuildContext context,
  QuantityForm form,
) async {
  if (form.unresolvable) {
    await showPriceTypeUnresolved(context);
    return null;
  }
  return showModalBottomSheet<List<LineChange>>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => KeyboardScope(child: QuantitySheet(form: form)),
  );
}

class QuantitySheet extends StatefulWidget {
  const QuantitySheet({super.key, required this.form});

  final QuantityForm form;

  @override
  State<QuantitySheet> createState() => _QuantitySheetState();
}

class _QuantitySheetState extends State<QuantitySheet> {
  QuantityForm get form => widget.form;

  late final _quantity = TextEditingController(
    text: form.initialQuantity?.toString() ?? '',
  );
  late final _discount = TextEditingController(
    text: form.initialDiscount ?? '',
  );
  late String? _priceList = form.initialPriceList;
  bool _discountChanged = false;

  @override
  void dispose() {
    _quantity.dispose();
    _discount.dispose();
    super.dispose();
  }

  int? get _typed => int.tryParse(_quantity.text);

  void _step(int by) {
    final next = math.max(0, math.min(form.max, (_typed ?? 0) + by));
    setState(() => _quantity.text = '$next');
  }

  /// The price types and unit prices the products take, as on the mock-up: «Base · 3.99 / 6.99 EUR».
  String _readOnlyPrices(BuildContext context, Map<String, String> names) {
    final lists = {for (final i in form.items) names[i.resolved] ?? ''};
    final prices = {for (final i in form.items) ?i.item.prices[i.resolved]};
    final amounts = prices.isEmpty
        ? null
        : formatOrderMoney(context, prices.join(' / '), form.currency);
    return [lists.join(', '), ?amounts].join(' · ');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final colors = SfaColors.of(context);
    final quantity = _typed;
    // Too many digits for a number is too high as well.
    final tooHigh =
        _quantity.text.isNotEmpty &&
        (quantity == null || form.tooHigh(quantity));
    final discount = parseDiscount(_discount.text);
    final settings = form.settings;
    final needsPriceList =
        settings.allowPriceListEdit && quantity != null && quantity > 0;
    final valid =
        quantity != null &&
        !tooHigh &&
        (!settings.discountEdit || discount.valid) &&
        (!needsPriceList || _priceList != null);
    final preview = !tooHigh && quantity != null && discount.valid
        ? form.preview(
            quantity: quantity,
            discount: discount.value,
            discountChanged: _discountChanged,
            priceList: _priceList,
          )
        : null;
    final names = {for (final p in form.priceLists) p.id: p.name};
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          left: SfaSpacing.l,
          right: SfaSpacing.l,
          bottom: MediaQuery.viewInsetsOf(context).bottom + SfaSpacing.l,
        ),
        child: SingleChildScrollView(
          key: const Key('order.quantity'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                l10n.orderProducts(form.items.length),
                style: text.titleLarge,
              ),
              const SizedBox(height: SfaSpacing.s),
              for (final i in form.items)
                Padding(
                  padding: const EdgeInsets.only(bottom: SfaSpacing.xs),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(i.item.product.name, style: text.bodyLarge),
                      ),
                      const SizedBox(width: SfaSpacing.s),
                      Text(
                        i.line == null
                            ? l10n.orderPickInStock(i.item.stock)
                            : l10n.orderPickInOrder(
                                i.line!.quantity,
                                i.item.stock,
                              ),
                        style: text.bodyMedium?.copyWith(
                          color: colors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
              const SizedBox(height: SfaSpacing.m),
              Row(
                children: [
                  IconButton.filledTonal(
                    key: const Key('order.quantity.minus'),
                    tooltip: l10n.numberLess,
                    onPressed: () => _step(-1),
                    icon: const Icon(SfaIcons.remove),
                  ),
                  const SizedBox(width: SfaSpacing.s),
                  Expanded(
                    child: TextField(
                      key: const Key('order.quantity.value'),
                      controller: _quantity,
                      autofocus: form.initialQuantity == null,
                      keyboardType: TextInputType.number,
                      textAlign: TextAlign.center,
                      style: text.headlineSmall,
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                      onTapOutside: dismissKeyboardOnTapOutside,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        labelText: l10n.orderQuantity,
                        helperText: form.limitedByStock
                            ? l10n.orderQuantityStockHint(
                                form.max,
                                form.limiting.item.product.name,
                              )
                            : l10n.orderQuantityHint(form.max),
                        errorText: tooHigh
                            ? l10n.orderQuantityMax(form.max)
                            : null,
                      ),
                    ),
                  ),
                  const SizedBox(width: SfaSpacing.s),
                  IconButton.filledTonal(
                    key: const Key('order.quantity.plus'),
                    tooltip: l10n.numberMore,
                    onPressed: () => _step(1),
                    icon: const Icon(SfaIcons.add),
                  ),
                ],
              ),
              if (settings.discountEdit) ...[
                const SizedBox(height: SfaSpacing.m),
                TextField(
                  key: const Key('order.quantity.discount'),
                  controller: _discount,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  onTapOutside: dismissKeyboardOnTapOutside,
                  onChanged: (_) => setState(() {
                    // Several products keep their own discounts until one is typed (spec §9.6).
                    _discountChanged = _discount.text.trim().isNotEmpty;
                  }),
                  decoration: InputDecoration(
                    labelText: l10n.orderLineDiscountLabel,
                    suffixText: '%',
                    hintText: form.single ? null : l10n.orderKeepAsIs,
                    errorText: discount.valid
                        ? null
                        : l10n.orderDiscountInvalid,
                  ),
                ),
              ],
              const SizedBox(height: SfaSpacing.m),
              Text(l10n.orderPriceList, style: text.labelLarge),
              const SizedBox(height: SfaSpacing.xs),
              if (settings.allowPriceListEdit)
                ChoiceChips(
                  key: const Key('order.quantity.price_list'),
                  options: [
                    for (final p in form.options) (key: p.id, label: p.name),
                  ],
                  selected: [?_priceList],
                  onChanged: (picked) {
                    if (picked.isNotEmpty) {
                      setState(() => _priceList = picked.single);
                    }
                  },
                )
              else
                Row(
                  key: const Key('order.quantity.price_list'),
                  children: [
                    Expanded(
                      child: Text(
                        _readOnlyPrices(context, names),
                        style: text.bodyLarge,
                      ),
                    ),
                    const Icon(SfaIcons.locked, size: SfaSize.iconSmall),
                    const SizedBox(width: SfaSpacing.xs),
                    Text(l10n.orderByContract, style: text.bodySmall),
                  ],
                ),
              const SizedBox(height: SfaSpacing.m),
              DecoratedBox(
                decoration: BoxDecoration(
                  color: colors.surfaceMuted,
                  borderRadius: BorderRadius.circular(SfaRadius.control),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(SfaSpacing.m),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(l10n.orderPreview, style: text.bodyMedium),
                      ),
                      Text(
                        preview == null
                            ? '—'
                            : formatOrderMoney(context, preview, form.currency),
                        key: const Key('order.quantity.preview'),
                        style: text.titleMedium,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: SfaSpacing.l),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.of(context).pop(),
                      child: Text(l10n.cancel),
                    ),
                  ),
                  const SizedBox(width: SfaSpacing.s),
                  Expanded(
                    flex: 2,
                    child: TestId(
                      'order.quantity.save',
                      child: FilledButton(
                        key: const Key('order.quantity.save'),
                        onPressed: valid
                            ? () => Navigator.of(context).pop(
                                form.changes(
                                  quantity: quantity,
                                  discount: discount.value,
                                  discountChanged: _discountChanged,
                                  priceList: _priceList,
                                ),
                              )
                            : null,
                        child: Text(l10n.save),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Opens «Quantity» and hands the lines to [save]: shared by the catalog and the draft screen.
Future<void> pickQuantity(
  BuildContext context,
  QuantityForm form,
  void Function(List<LineChange>) save,
) async {
  final changes = await editQuantity(context, form);
  if (changes != null) save(changes);
}

/// Fire-and-forget [pickQuantity] for a tap.
void openQuantity(
  BuildContext context,
  QuantityForm form,
  void Function(List<LineChange>) save,
) => unawaited(pickQuantity(context, form, save));
