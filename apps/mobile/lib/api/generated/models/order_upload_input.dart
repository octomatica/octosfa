// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'order_line_upload_input.dart';
import 'order_upload_input_delivery_method.dart';

part 'order_upload_input.g.dart';

@JsonSerializable()
class OrderUploadInput {
  const OrderUploadInput({
    required this.outletId,
    required this.contractId,
    required this.warehouseId,
    required this.priceListId,
    required this.deliveryDate,
    required this.createdOnDeviceAt,
    required this.lines,
    this.visitId,
    this.deliveryMethod,
    this.promoParticipation,
    this.promoId,
    this.discountPercent,
    this.comment,
    this.deviceTotalSum,
  });

  factory OrderUploadInput.fromJson(Map<String, Object?> json) =>
      _$OrderUploadInputFromJson(json);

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
  final OrderUploadInputDeliveryMethod? deliveryMethod;
  @JsonKey(name: 'promo_participation')
  final bool? promoParticipation;
  @JsonKey(name: 'promo_id')
  final String? promoId;
  @JsonKey(name: 'discount_percent')
  final String? discountPercent;
  final String? comment;
  @JsonKey(name: 'created_on_device_at')
  final DateTime createdOnDeviceAt;
  @JsonKey(name: 'device_total_sum')
  final String? deviceTotalSum;
  final List<OrderLineUploadInput> lines;

  Map<String, Object?> toJson() => _$OrderUploadInputToJson(this);
}
