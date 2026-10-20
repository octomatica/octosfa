// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'visit_snapshot_product_input.dart';

part 'visit_snapshot_input.g.dart';

@JsonSerializable()
class VisitSnapshotInput {
  const VisitSnapshotInput({required this.block, required this.products});

  factory VisitSnapshotInput.fromJson(Map<String, Object?> json) =>
      _$VisitSnapshotInputFromJson(json);

  final String block;
  final List<VisitSnapshotProductInput> products;

  Map<String, Object?> toJson() => _$VisitSnapshotInputToJson(this);
}
