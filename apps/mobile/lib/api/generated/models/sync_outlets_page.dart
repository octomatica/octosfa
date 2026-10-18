// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_outlet.dart';

part 'sync_outlets_page.g.dart';

@JsonSerializable()
class SyncOutletsPage {
  const SyncOutletsPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncOutletsPage.fromJson(Map<String, Object?> json) =>
      _$SyncOutletsPageFromJson(json);

  final List<SyncOutlet> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncOutletsPageToJson(this);
}
