// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'visit_snapshot_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

VisitSnapshotInput _$VisitSnapshotInputFromJson(Map<String, dynamic> json) =>
    VisitSnapshotInput(
      block: json['block'] as String,
      products: (json['products'] as List<dynamic>)
          .map(
            (e) =>
                VisitSnapshotProductInput.fromJson(e as Map<String, dynamic>),
          )
          .toList(),
    );

Map<String, dynamic> _$VisitSnapshotInputToJson(VisitSnapshotInput instance) =>
    <String, dynamic>{'block': instance.block, 'products': instance.products};
