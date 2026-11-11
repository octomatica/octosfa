// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_product_group.g.dart';

@JsonSerializable()
class SyncProductGroup {
  const SyncProductGroup({
    required this.id,
    required this.name,
    required this.parentId,
    required this.sortIndex,
    required this.active,
    required this.productIds,
  });

  factory SyncProductGroup.fromJson(Map<String, Object?> json) =>
      _$SyncProductGroupFromJson(json);

  final String id;
  final String name;
  @JsonKey(name: 'parent_id')
  final String? parentId;
  @JsonKey(name: 'sort_index')
  final int? sortIndex;
  final bool active;
  @JsonKey(name: 'product_ids')
  final List<String> productIds;

  Map<String, Object?> toJson() => _$SyncProductGroupToJson(this);
}
