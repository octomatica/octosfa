// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_order.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOrder _$SyncOrderFromJson(Map<String, dynamic> json) => SyncOrder(
  id: json['id'] as String,
  number: (json['number'] as num).toInt(),
  outletId: json['outlet_id'] as String,
  visitId: json['visit_id'] as String?,
  contractId: json['contract_id'] as String,
  warehouseId: json['warehouse_id'] as String,
  priceListId: json['price_list_id'] as String,
  deliveryDate: json['delivery_date'] as String,
  deliveryMethod: json['delivery_method'] == null
      ? null
      : SyncOrderDeliveryMethod.fromJson(json['delivery_method'] as String),
  promoId: json['promo_id'] as String?,
  promoParticipation: json['promo_participation'] as bool,
  discountPercent: json['discount_percent'] as String?,
  comment: json['comment'] as String?,
  currency: json['currency'] as String,
  lineCount: (json['line_count'] as num).toInt(),
  totalQuantity: (json['total_quantity'] as num).toInt(),
  totalSum: json['total_sum'] as String,
  totalVat: json['total_vat'] as String,
  totalWeightKg: json['total_weight_kg'] as String,
  deviceTotalSum: json['device_total_sum'] as String?,
  pricesChanged: json['prices_changed'] as bool,
  createdOnDeviceAt: DateTime.parse(json['created_on_device_at'] as String),
  acceptedAt: DateTime.parse(json['accepted_at'] as String),
  status: json['status'] as String,
  finalLinesAt: json['final_lines_at'] == null
      ? null
      : DateTime.parse(json['final_lines_at'] as String),
  lines: (json['lines'] as List<dynamic>)
      .map((e) => SyncOrderLine.fromJson(e as Map<String, dynamic>))
      .toList(),
  finalLines: (json['final_lines'] as List<dynamic>)
      .map((e) => SyncOrderFinalLine.fromJson(e as Map<String, dynamic>))
      .toList(),
);

Map<String, dynamic> _$SyncOrderToJson(SyncOrder instance) => <String, dynamic>{
  'id': instance.id,
  'number': instance.number,
  'outlet_id': instance.outletId,
  'visit_id': instance.visitId,
  'contract_id': instance.contractId,
  'warehouse_id': instance.warehouseId,
  'price_list_id': instance.priceListId,
  'delivery_date': instance.deliveryDate,
  'delivery_method': _$SyncOrderDeliveryMethodEnumMap[instance.deliveryMethod],
  'promo_id': instance.promoId,
  'promo_participation': instance.promoParticipation,
  'discount_percent': instance.discountPercent,
  'comment': instance.comment,
  'currency': instance.currency,
  'line_count': instance.lineCount,
  'total_quantity': instance.totalQuantity,
  'total_sum': instance.totalSum,
  'total_vat': instance.totalVat,
  'total_weight_kg': instance.totalWeightKg,
  'device_total_sum': instance.deviceTotalSum,
  'prices_changed': instance.pricesChanged,
  'created_on_device_at': instance.createdOnDeviceAt.toIso8601String(),
  'accepted_at': instance.acceptedAt.toIso8601String(),
  'status': instance.status,
  'final_lines_at': instance.finalLinesAt?.toIso8601String(),
  'lines': instance.lines,
  'final_lines': instance.finalLines,
};

const _$SyncOrderDeliveryMethodEnumMap = {
  SyncOrderDeliveryMethod.shipment: 'shipment',
  SyncOrderDeliveryMethod.pickup: 'pickup',
  SyncOrderDeliveryMethod.$unknown: r'$unknown',
};
