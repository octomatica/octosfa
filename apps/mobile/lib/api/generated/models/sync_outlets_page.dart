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

  /// true — the cursor no longer fits (assignments changed, the plan or, for a supervisor, the team; or the stream format, e.g. version 2 added `public_name`): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local outlets that did not come (ADR-0019 п. 4, ADR-0056 п. 3).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncOutletsPageToJson(this);
}
