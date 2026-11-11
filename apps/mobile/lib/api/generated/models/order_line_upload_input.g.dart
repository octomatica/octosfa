// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'order_line_upload_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

OrderLineUploadInput _$OrderLineUploadInputFromJson(
  Map<String, dynamic> json,
) => OrderLineUploadInput(
  productId: json['product_id'] as String,
  quantity: (json['quantity'] as num).toInt(),
  priceListId: json['price_list_id'] as String,
  discountPercent: json['discount_percent'] as String?,
);

Map<String, dynamic> _$OrderLineUploadInputToJson(
  OrderLineUploadInput instance,
) => <String, dynamic>{
  'product_id': instance.productId,
  'quantity': instance.quantity,
  'price_list_id': instance.priceListId,
  'discount_percent': instance.discountPercent,
};
