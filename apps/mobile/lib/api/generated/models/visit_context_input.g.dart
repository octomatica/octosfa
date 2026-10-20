// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'visit_context_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

VisitContextInput _$VisitContextInputFromJson(Map<String, dynamic> json) =>
    VisitContextInput(
      outlet: (json['outlet'] as Map<String, dynamic>?)?.map(
        (k, e) => MapEntry(k, e as String),
      ),
      snapshots: (json['snapshots'] as List<dynamic>?)
          ?.map((e) => VisitSnapshotInput.fromJson(e as Map<String, dynamic>))
          .toList(),
    );

Map<String, dynamic> _$VisitContextInputToJson(VisitContextInput instance) =>
    <String, dynamic>{
      'outlet': instance.outlet,
      'snapshots': instance.snapshots,
    };
