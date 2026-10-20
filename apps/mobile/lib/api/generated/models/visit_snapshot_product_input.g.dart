// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'visit_snapshot_product_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

VisitSnapshotProductInput _$VisitSnapshotProductInputFromJson(
  Map<String, dynamic> json,
) => VisitSnapshotProductInput(
  id: json['id'] as String,
  attrs: (json['attrs'] as Map<String, dynamic>?)?.map(
    (k, e) => MapEntry(k, e as String),
  ),
);

Map<String, dynamic> _$VisitSnapshotProductInputToJson(
  VisitSnapshotProductInput instance,
) => <String, dynamic>{'id': instance.id, 'attrs': instance.attrs};
