// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'visit_snapshot_product_input.g.dart';

@JsonSerializable()
class VisitSnapshotProductInput {
  const VisitSnapshotProductInput({required this.id, this.attrs});

  factory VisitSnapshotProductInput.fromJson(Map<String, Object?> json) =>
      _$VisitSnapshotProductInputFromJson(json);

  final String id;
  final Map<String, String>? attrs;

  Map<String, Object?> toJson() => _$VisitSnapshotProductInputToJson(this);
}
