// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_pulled_streams.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPulledStreams _$SyncPulledStreamsFromJson(Map<String, dynamic> json) =>
    SyncPulledStreams(
      outlets: json['outlets'] == null
          ? null
          : SyncOutletsPage.fromJson(json['outlets'] as Map<String, dynamic>),
      products: json['products'] == null
          ? null
          : SyncProductsPage.fromJson(json['products'] as Map<String, dynamic>),
      productLists: json['product_lists'] == null
          ? null
          : SyncProductListsPage.fromJson(
              json['product_lists'] as Map<String, dynamic>,
            ),
      outletAssortment: json['outlet_assortment'] == null
          ? null
          : SyncOutletAssortmentPage.fromJson(
              json['outlet_assortment'] as Map<String, dynamic>,
            ),
      plans: json['plans'] == null
          ? null
          : SyncPlansPage.fromJson(json['plans'] as Map<String, dynamic>),
      tasks: json['tasks'] == null
          ? null
          : SyncTasksPage.fromJson(json['tasks'] as Map<String, dynamic>),
      team: json['team'] == null
          ? null
          : SyncTeamPage.fromJson(json['team'] as Map<String, dynamic>),
      lastPrices: json['last_prices'] == null
          ? null
          : SyncLastPricesPage.fromJson(
              json['last_prices'] as Map<String, dynamic>,
            ),
      productGroups: json['product_groups'] == null
          ? null
          : SyncProductGroupsPage.fromJson(
              json['product_groups'] as Map<String, dynamic>,
            ),
      priceLists: json['price_lists'] == null
          ? null
          : SyncPriceListsPage.fromJson(
              json['price_lists'] as Map<String, dynamic>,
            ),
      prices: json['prices'] == null
          ? null
          : SyncPricesPage.fromJson(json['prices'] as Map<String, dynamic>),
      warehouses: json['warehouses'] == null
          ? null
          : SyncWarehousesPage.fromJson(
              json['warehouses'] as Map<String, dynamic>,
            ),
      stock: json['stock'] == null
          ? null
          : SyncStockPage.fromJson(json['stock'] as Map<String, dynamic>),
      outletOrderData: json['outlet_order_data'] == null
          ? null
          : SyncOutletOrderDataPage.fromJson(
              json['outlet_order_data'] as Map<String, dynamic>,
            ),
      orders: json['orders'] == null
          ? null
          : SyncOrdersPage.fromJson(json['orders'] as Map<String, dynamic>),
    );

Map<String, dynamic> _$SyncPulledStreamsToJson(SyncPulledStreams instance) =>
    <String, dynamic>{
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
