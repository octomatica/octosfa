// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_contract.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncContract _$SyncContractFromJson(Map<String, dynamic> json) => SyncContract(
  id: json['id'] as String,
  name: json['name'] as String,
  active: json['active'] as bool,
  counterpartyId: json['counterparty_id'] as String,
  counterpartyName: json['counterparty_name'] as String,
  priceListId: json['price_list_id'] as String,
  warehouseId: json['warehouse_id'] as String?,
  priceRules: (json['price_rules'] as List<dynamic>)
      .map((e) => SyncContractPriceRule.fromJson(e as Map<String, dynamic>))
      .toList(),
);

Map<String, dynamic> _$SyncContractToJson(SyncContract instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'active': instance.active,
      'counterparty_id': instance.counterpartyId,
      'counterparty_name': instance.counterpartyName,
      'price_list_id': instance.priceListId,
      'warehouse_id': instance.warehouseId,
      'price_rules': instance.priceRules,
    };
