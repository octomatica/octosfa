// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_contract_price_rule.g.dart';

@JsonSerializable()
class SyncContractPriceRule {
  const SyncContractPriceRule({
    required this.productId,
    required this.groupId,
    required this.priceListId,
  });

  factory SyncContractPriceRule.fromJson(Map<String, Object?> json) =>
      _$SyncContractPriceRuleFromJson(json);

  @JsonKey(name: 'product_id')
  final String? productId;
  @JsonKey(name: 'group_id')
  final String? groupId;
  @JsonKey(name: 'price_list_id')
  final String priceListId;

  Map<String, Object?> toJson() => _$SyncContractPriceRuleToJson(this);
}
