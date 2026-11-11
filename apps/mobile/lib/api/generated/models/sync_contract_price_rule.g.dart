// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_contract_price_rule.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncContractPriceRule _$SyncContractPriceRuleFromJson(
  Map<String, dynamic> json,
) => SyncContractPriceRule(
  productId: json['product_id'] as String?,
  groupId: json['group_id'] as String?,
  priceListId: json['price_list_id'] as String,
);

Map<String, dynamic> _$SyncContractPriceRuleToJson(
  SyncContractPriceRule instance,
) => <String, dynamic>{
  'product_id': instance.productId,
  'group_id': instance.groupId,
  'price_list_id': instance.priceListId,
};
