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
    };
