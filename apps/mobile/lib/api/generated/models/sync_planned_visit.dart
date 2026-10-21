// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_planned_visit.g.dart';

@JsonSerializable()
class SyncPlannedVisit {
  const SyncPlannedVisit({
    required this.id,
    required this.userId,
    required this.outletId,
    required this.date,
    required this.templateKey,
    required this.position,
    required this.active,
  });

  factory SyncPlannedVisit.fromJson(Map<String, Object?> json) =>
      _$SyncPlannedVisitFromJson(json);

  final String id;
  @JsonKey(name: 'user_id')
  final String userId;
  @JsonKey(name: 'outlet_id')
  final String outletId;
  final String date;
  @JsonKey(name: 'template_key')
  final String? templateKey;
  final int? position;
  final bool active;

  Map<String, Object?> toJson() => _$SyncPlannedVisitToJson(this);
}
