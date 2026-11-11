// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_warehouse.g.dart';

@JsonSerializable()
class SyncWarehouse {
  const SyncWarehouse({
    required this.id,
    required this.name,
    required this.active,
  });

  factory SyncWarehouse.fromJson(Map<String, Object?> json) =>
      _$SyncWarehouseFromJson(json);

  final String id;
  final String name;
  final bool active;

  Map<String, Object?> toJson() => _$SyncWarehouseToJson(this);
}
