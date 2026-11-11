// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_order_settings.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOrderSettings _$SyncOrderSettingsFromJson(Map<String, dynamic> json) =>
    SyncOrderSettings(
      enabled: json['enabled'] as bool,
      allowPriceListEdit: json['allow_price_list_edit'] as bool,
      allowWarehouseEdit: json['allow_warehouse_edit'] as bool,
      discountEdit: json['discount_edit'] as bool,
      deliveryTypeEnabled: json['delivery_type_enabled'] as bool,
      promoEnabled: json['promo_enabled'] as bool,
      vatRate: json['vat_rate'] as String?,
    );

Map<String, dynamic> _$SyncOrderSettingsToJson(SyncOrderSettings instance) =>
    <String, dynamic>{
      'enabled': instance.enabled,
      'allow_price_list_edit': instance.allowPriceListEdit,
      'allow_warehouse_edit': instance.allowWarehouseEdit,
      'discount_edit': instance.discountEdit,
      'delivery_type_enabled': instance.deliveryTypeEnabled,
      'promo_enabled': instance.promoEnabled,
      'vat_rate': instance.vatRate,
    };
