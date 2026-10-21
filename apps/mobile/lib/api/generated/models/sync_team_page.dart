// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_team_member.dart';

part 'sync_team_page.g.dart';

@JsonSerializable()
class SyncTeamPage {
  const SyncTeamPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncTeamPage.fromJson(Map<String, Object?> json) =>
      _$SyncTeamPageFromJson(json);

  final List<SyncTeamMember> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the team changed (a member joined, left, was deactivated, renamed, got another role or supervisor) or the stream format: `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local members that did not come (ADR-0056 п. 2).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncTeamPageToJson(this);
}
