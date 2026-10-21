// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_task.dart';

part 'sync_tasks_page.g.dart';

@JsonSerializable()
class SyncTasksPage {
  const SyncTasksPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncTasksPage.fromJson(Map<String, Object?> json) =>
      _$SyncTasksPageFromJson(json);

  final List<SyncTask> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (the project's time zone changed, a supervisor's team changed, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local tasks that did not come (ADR-0054 п. 6). Tasks due before yesterday of the project are not sent; hide an open task from its `expires_at` on. A supervisor also gets the tasks of the team, set by anyone (ADR-0056 п. 4).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncTasksPageToJson(this);
}
