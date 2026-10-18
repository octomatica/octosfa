// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'visit_accepted.g.dart';

@JsonSerializable()
class VisitAccepted {
  const VisitAccepted({required this.missingPhotoIds});

  factory VisitAccepted.fromJson(Map<String, Object?> json) =>
      _$VisitAcceptedFromJson(json);

  @JsonKey(name: 'missing_photo_ids')
  final List<String> missingPhotoIds;

  Map<String, Object?> toJson() => _$VisitAcceptedToJson(this);
}
