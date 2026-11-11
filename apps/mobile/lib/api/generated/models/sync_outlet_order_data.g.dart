// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_outlet_order_data.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOutletOrderData _$SyncOutletOrderDataFromJson(Map<String, dynamic> json) =>
    SyncOutletOrderData(
      outletId: json['outlet_id'] as String,
      contracts: (json['contracts'] as List<dynamic>)
          .map((e) => SyncContract.fromJson(e as Map<String, dynamic>))
          .toList(),
      promos: (json['promos'] as List<dynamic>)
          .map((e) => SyncPromo.fromJson(e as Map<String, dynamic>))
          .toList(),
      closedDays: (json['closed_days'] as List<dynamic>)
          .map((e) => e as String)
          .toList(),
      lastContractId: json['last_contract_id'] as String?,
      lastWarehouseId: json['last_warehouse_id'] as String?,
    );

Map<String, dynamic> _$SyncOutletOrderDataToJson(
  SyncOutletOrderData instance,
) => <String, dynamic>{
  'outlet_id': instance.outletId,
  'contracts': instance.contracts,
  'promos': instance.promos,
  'closed_days': instance.closedDays,
  'last_contract_id': instance.lastContractId,
  'last_warehouse_id': instance.lastWarehouseId,
};
