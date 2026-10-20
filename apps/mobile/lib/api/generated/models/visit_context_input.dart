// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'visit_snapshot_input.dart';

part 'visit_context_input.g.dart';

@JsonSerializable()
class VisitContextInput {
  const VisitContextInput({this.outlet, this.snapshots});

  factory VisitContextInput.fromJson(Map<String, Object?> json) =>
      _$VisitContextInputFromJson(json);

  final Map<String, String>? outlet;
  final List<VisitSnapshotInput>? snapshots;

  Map<String, Object?> toJson() => _$VisitContextInputToJson(this);
}
