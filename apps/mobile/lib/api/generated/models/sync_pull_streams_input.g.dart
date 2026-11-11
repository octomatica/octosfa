// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_pull_streams_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPullStreamsInput _$SyncPullStreamsInputFromJson(
  Map<String, dynamic> json,
) => SyncPullStreamsInput(
  outlets: json['outlets'] == null
      ? null
      : SyncStreamCursorInput.fromJson(json['outlets'] as Map<String, dynamic>),
  products: json['products'] == null
      ? null
      : SyncStreamCursorInput.fromJson(
          json['products'] as Map<String, dynamic>,
        ),
  productLists: json['product_lists'] == null
      ? null
      : SyncStreamCursorInput.fromJson(
          json['product_lists'] as Map<String, dynamic>,
        ),
  outletAssortment: json['outlet_assortment'] == null
      ? null
      : SyncStreamCursorInput.fromJson(
          json['outlet_assortment'] as Map<String, dynamic>,
        ),
  plans: json['plans'] == null
      ? null
      : SyncStreamCursorInput.fromJson(json['plans'] as Map<String, dynamic>),
  tasks: json['tasks'] == null
      ? null
      : SyncStreamCursorInput.fromJson(json['tasks'] as Map<String, dynamic>),
  team: json['team'] == null
      ? null
      : SyncStreamCursorInput.fromJson(json['team'] as Map<String, dynamic>),
  lastPrices: json['last_prices'] == null
      ? null
      : SyncStreamCursorInput.fromJson(
          json['last_prices'] as Map<String, dynamic>,
        ),
  productGroups: json['product_groups'] == null
      ? null
      : SyncStreamCursorInput.fromJson(
          json['product_groups'] as Map<String, dynamic>,
        ),
  priceLists: json['price_lists'] == null
      ? null
      : SyncStreamCursorInput.fromJson(
          json['price_lists'] as Map<String, dynamic>,
        ),
  prices: json['prices'] == null
      ? null
      : SyncStreamCursorInput.fromJson(json['prices'] as Map<String, dynamic>),
  warehouses: json['warehouses'] == null
      ? null
      : SyncStreamCursorInput.fromJson(
          json['warehouses'] as Map<String, dynamic>,
        ),
  stock: json['stock'] == null
      ? null
      : SyncStreamCursorInput.fromJson(json['stock'] as Map<String, dynamic>),
  outletOrderData: json['outlet_order_data'] == null
      ? null
      : SyncStreamCursorInput.fromJson(
          json['outlet_order_data'] as Map<String, dynamic>,
        ),
  orders: json['orders'] == null
      ? null
      : SyncStreamCursorInput.fromJson(json['orders'] as Map<String, dynamic>),
);

Map<String, dynamic> _$SyncPullStreamsInputToJson(
  SyncPullStreamsInput instance,
) => <String, dynamic>{
  'outlets': instance.outlets,
  'products': instance.products,
  'product_lists': instance.productLists,
  'outlet_assortment': instance.outletAssortment,
  'plans': instance.plans,
  'tasks': instance.tasks,
  'team': instance.team,
  'last_prices': instance.lastPrices,
  'product_groups': instance.productGroups,
  'price_lists': instance.priceLists,
  'prices': instance.prices,
  'warehouses': instance.warehouses,
  'stock': instance.stock,
  'outlet_order_data': instance.outletOrderData,
  'orders': instance.orders,
};
