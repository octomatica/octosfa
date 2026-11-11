// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_order_delivery_method.dart';
import 'sync_order_final_line.dart';
import 'sync_order_line.dart';

part 'sync_order.g.dart';

@JsonSerializable()
class SyncOrder {
  const SyncOrder({
    required this.id,
    required this.number,
    required this.outletId,
    required this.visitId,
    required this.contractId,
    required this.warehouseId,
    required this.priceListId,
    required this.deliveryDate,
    required this.deliveryMethod,
    required this.promoId,
    required this.promoParticipation,
    required this.discountPercent,
    required this.comment,
    required this.currency,
    required this.lineCount,
    required this.totalQuantity,
    required this.totalSum,
    required this.totalVat,
    required this.totalWeightKg,
    required this.deviceTotalSum,
    required this.pricesChanged,
    required this.createdOnDeviceAt,
    required this.acceptedAt,
    required this.status,
    required this.finalLinesAt,
    required this.lines,
    required this.finalLines,
  });

  factory SyncOrder.fromJson(Map<String, Object?> json) =>
      _$SyncOrderFromJson(json);

  final String id;
  final int number;
  @JsonKey(name: 'outlet_id')
  final String outletId;
  @JsonKey(name: 'visit_id')
  final String? visitId;
  @JsonKey(name: 'contract_id')
  final String contractId;
  @JsonKey(name: 'warehouse_id')
  final String warehouseId;
  @JsonKey(name: 'price_list_id')
  final String priceListId;
  @JsonKey(name: 'delivery_date')
  final String deliveryDate;
  @JsonKey(name: 'delivery_method')
  final SyncOrderDeliveryMethod? deliveryMethod;
  @JsonKey(name: 'promo_id')
  final String? promoId;
  @JsonKey(name: 'promo_participation')
  final bool promoParticipation;
  @JsonKey(name: 'discount_percent')
  final String? discountPercent;
  final String? comment;
  final String currency;
  @JsonKey(name: 'line_count')
  final int lineCount;
  @JsonKey(name: 'total_quantity')
  final int totalQuantity;
  @JsonKey(name: 'total_sum')
  final String totalSum;
  @JsonKey(name: 'total_vat')
  final String totalVat;
  @JsonKey(name: 'total_weight_kg')
  final String totalWeightKg;
  @JsonKey(name: 'device_total_sum')
  final String? deviceTotalSum;
  @JsonKey(name: 'prices_changed')
  final bool pricesChanged;
  @JsonKey(name: 'created_on_device_at')
  final DateTime createdOnDeviceAt;
  @JsonKey(name: 'accepted_at')
  final DateTime acceptedAt;
  final String status;
  @JsonKey(name: 'final_lines_at')
  final DateTime? finalLinesAt;
  final List<SyncOrderLine> lines;
  @JsonKey(name: 'final_lines')
  final List<SyncOrderFinalLine> finalLines;

  Map<String, Object?> toJson() => _$SyncOrderToJson(this);
}
