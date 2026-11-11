// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_contract_price_rule.dart';

part 'sync_contract.g.dart';

@JsonSerializable()
class SyncContract {
  const SyncContract({
    required this.id,
    required this.name,
    required this.active,
    required this.counterpartyId,
    required this.counterpartyName,
    required this.priceListId,
    required this.warehouseId,
    required this.priceRules,
  });

  factory SyncContract.fromJson(Map<String, Object?> json) =>
      _$SyncContractFromJson(json);

  final String id;
  final String name;
  final bool active;
  @JsonKey(name: 'counterparty_id')
  final String counterpartyId;
  @JsonKey(name: 'counterparty_name')
  final String counterpartyName;
  @JsonKey(name: 'price_list_id')
  final String priceListId;
  @JsonKey(name: 'warehouse_id')
  final String? warehouseId;
  @JsonKey(name: 'price_rules')
  final List<SyncContractPriceRule> priceRules;

  Map<String, Object?> toJson() => _$SyncContractToJson(this);
}
