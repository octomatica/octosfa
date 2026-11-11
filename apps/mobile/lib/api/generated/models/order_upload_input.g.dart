// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'order_upload_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

OrderUploadInput _$OrderUploadInputFromJson(Map<String, dynamic> json) =>
    OrderUploadInput(
      outletId: json['outlet_id'] as String,
      contractId: json['contract_id'] as String,
      warehouseId: json['warehouse_id'] as String,
      priceListId: json['price_list_id'] as String,
      deliveryDate: json['delivery_date'] as String,
      createdOnDeviceAt: DateTime.parse(json['created_on_device_at'] as String),
      lines: (json['lines'] as List<dynamic>)
          .map((e) => OrderLineUploadInput.fromJson(e as Map<String, dynamic>))
          .toList(),
      visitId: json['visit_id'] as String?,
      deliveryMethod: json['delivery_method'] == null
          ? null
          : OrderUploadInputDeliveryMethod.fromJson(
              json['delivery_method'] as String,
            ),
      promoParticipation: json['promo_participation'] as bool?,
      promoId: json['promo_id'] as String?,
      discountPercent: json['discount_percent'] as String?,
      comment: json['comment'] as String?,
      deviceTotalSum: json['device_total_sum'] as String?,
    );

Map<String, dynamic> _$OrderUploadInputToJson(OrderUploadInput instance) =>
    <String, dynamic>{
      'outlet_id': instance.outletId,
      'visit_id': instance.visitId,
      'contract_id': instance.contractId,
      'warehouse_id': instance.warehouseId,
      'price_list_id': instance.priceListId,
      'delivery_date': instance.deliveryDate,
      'delivery_method':
          _$OrderUploadInputDeliveryMethodEnumMap[instance.deliveryMethod],
      'promo_participation': instance.promoParticipation,
      'promo_id': instance.promoId,
      'discount_percent': instance.discountPercent,
      'comment': instance.comment,
      'created_on_device_at': instance.createdOnDeviceAt.toIso8601String(),
      'device_total_sum': instance.deviceTotalSum,
      'lines': instance.lines,
    };

const _$OrderUploadInputDeliveryMethodEnumMap = {
  OrderUploadInputDeliveryMethod.shipment: 'shipment',
  OrderUploadInputDeliveryMethod.pickup: 'pickup',
  OrderUploadInputDeliveryMethod.$unknown: r'$unknown',
};
