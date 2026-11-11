// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_order_settings.g.dart';

@JsonSerializable()
class SyncOrderSettings {
  const SyncOrderSettings({
    required this.enabled,
    required this.allowPriceListEdit,
    required this.allowWarehouseEdit,
    required this.discountEdit,
    required this.deliveryTypeEnabled,
    required this.promoEnabled,
    required this.vatRate,
  });

  factory SyncOrderSettings.fromJson(Map<String, Object?> json) =>
      _$SyncOrderSettingsFromJson(json);

  final bool enabled;
  @JsonKey(name: 'allow_price_list_edit')
  final bool allowPriceListEdit;
  @JsonKey(name: 'allow_warehouse_edit')
  final bool allowWarehouseEdit;
  @JsonKey(name: 'discount_edit')
  final bool discountEdit;
  @JsonKey(name: 'delivery_type_enabled')
  final bool deliveryTypeEnabled;
  @JsonKey(name: 'promo_enabled')
  final bool promoEnabled;
  @JsonKey(name: 'vat_rate')
  final String? vatRate;

  Map<String, Object?> toJson() => _$SyncOrderSettingsToJson(this);
}
