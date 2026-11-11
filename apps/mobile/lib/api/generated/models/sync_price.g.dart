// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_price.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPrice _$SyncPriceFromJson(Map<String, dynamic> json) => SyncPrice(
  id: json['id'] as String,
  priceListId: json['price_list_id'] as String,
  productId: json['product_id'] as String,
  price: json['price'] as String,
  active: json['active'] as bool,
);

Map<String, dynamic> _$SyncPriceToJson(SyncPrice instance) => <String, dynamic>{
  'id': instance.id,
  'price_list_id': instance.priceListId,
  'product_id': instance.productId,
  'price': instance.price,
  'active': instance.active,
};
