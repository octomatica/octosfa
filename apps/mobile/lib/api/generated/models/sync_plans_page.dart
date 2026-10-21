// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_planned_visit.dart';

part 'sync_plans_page.g.dart';

@JsonSerializable()
class SyncPlansPage {
  const SyncPlansPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncPlansPage.fromJson(Map<String, Object?> json) =>
      _$SyncPlansPageFromJson(json);

  final List<SyncPlannedVisit> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (an outlet of the plan was deactivated or returned, a supervisor's team changed, or the stream format changed): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local planned visits that did not come (ADR-0041 п. 2).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncPlansPageToJson(this);
}
