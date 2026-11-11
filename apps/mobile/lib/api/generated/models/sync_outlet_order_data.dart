// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_contract.dart';
import 'sync_promo.dart';

part 'sync_outlet_order_data.g.dart';

@JsonSerializable()
class SyncOutletOrderData {
  const SyncOutletOrderData({
    required this.outletId,
    required this.contracts,
    required this.promos,
    required this.closedDays,
    required this.lastContractId,
    required this.lastWarehouseId,
  });

  factory SyncOutletOrderData.fromJson(Map<String, Object?> json) =>
      _$SyncOutletOrderDataFromJson(json);

  @JsonKey(name: 'outlet_id')
  final String outletId;
  final List<SyncContract> contracts;
  final List<SyncPromo> promos;
  @JsonKey(name: 'closed_days')
  final List<String> closedDays;
  @JsonKey(name: 'last_contract_id')
  final String? lastContractId;
  @JsonKey(name: 'last_warehouse_id')
  final String? lastWarehouseId;

  Map<String, Object?> toJson() => _$SyncOutletOrderDataToJson(this);
}
