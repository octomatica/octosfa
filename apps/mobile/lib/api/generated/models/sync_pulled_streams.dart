// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_last_prices_page.dart';
import 'sync_orders_page.dart';
import 'sync_outlet_assortment_page.dart';
import 'sync_outlet_order_data_page.dart';
import 'sync_outlets_page.dart';
import 'sync_plans_page.dart';
import 'sync_price_lists_page.dart';
import 'sync_prices_page.dart';
import 'sync_product_groups_page.dart';
import 'sync_product_lists_page.dart';
import 'sync_products_page.dart';
import 'sync_stock_page.dart';
import 'sync_tasks_page.dart';
import 'sync_team_page.dart';
import 'sync_warehouses_page.dart';

part 'sync_pulled_streams.g.dart';

@JsonSerializable()
class SyncPulledStreams {
  const SyncPulledStreams({
    required this.outlets,
    required this.products,
    required this.productLists,
    required this.outletAssortment,
    required this.plans,
    required this.tasks,
    required this.team,
    required this.lastPrices,
    required this.productGroups,
    required this.priceLists,
    required this.prices,
    required this.warehouses,
    required this.stock,
    required this.outletOrderData,
    required this.orders,
  });

  factory SyncPulledStreams.fromJson(Map<String, Object?> json) =>
      _$SyncPulledStreamsFromJson(json);

  final SyncOutletsPage? outlets;
  final SyncProductsPage? products;
  @JsonKey(name: 'product_lists')
  final SyncProductListsPage? productLists;
  @JsonKey(name: 'outlet_assortment')
  final SyncOutletAssortmentPage? outletAssortment;
  final SyncPlansPage? plans;
  final SyncTasksPage? tasks;
  final SyncTeamPage? team;
  @JsonKey(name: 'last_prices')
  final SyncLastPricesPage? lastPrices;
  @JsonKey(name: 'product_groups')
  final SyncProductGroupsPage? productGroups;
  @JsonKey(name: 'price_lists')
  final SyncPriceListsPage? priceLists;
  final SyncPricesPage? prices;
  final SyncWarehousesPage? warehouses;
  final SyncStockPage? stock;
  @JsonKey(name: 'outlet_order_data')
  final SyncOutletOrderDataPage? outletOrderData;
  final SyncOrdersPage? orders;

  Map<String, Object?> toJson() => _$SyncPulledStreamsToJson(this);
}
