// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_last_prices_page.dart';
import 'sync_outlet_assortment_page.dart';
import 'sync_outlets_page.dart';
import 'sync_plans_page.dart';
import 'sync_product_lists_page.dart';
import 'sync_products_page.dart';
import 'sync_tasks_page.dart';
import 'sync_team_page.dart';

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

  Map<String, Object?> toJson() => _$SyncPulledStreamsToJson(this);
}
