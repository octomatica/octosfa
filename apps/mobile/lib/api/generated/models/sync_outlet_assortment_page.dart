// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_outlet_assortment.dart';

part 'sync_outlet_assortment_page.g.dart';

@JsonSerializable()
class SyncOutletAssortmentPage {
  const SyncOutletAssortmentPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncOutletAssortmentPage.fromJson(Map<String, Object?> json) =>
      _$SyncOutletAssortmentPageFromJson(json);

  final List<SyncOutletAssortment> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (assignments changed, the current config version refers to other lists, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local rows that did not come (ADR-0031).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncOutletAssortmentPageToJson(this);
}
