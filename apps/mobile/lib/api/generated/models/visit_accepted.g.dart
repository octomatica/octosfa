// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'visit_accepted.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

VisitAccepted _$VisitAcceptedFromJson(Map<String, dynamic> json) =>
    VisitAccepted(
      missingPhotoIds: (json['missing_photo_ids'] as List<dynamic>)
          .map((e) => e as String)
          .toList(),
    );

Map<String, dynamic> _$VisitAcceptedToJson(VisitAccepted instance) =>
    <String, dynamic>{'missing_photo_ids': instance.missingPhotoIds};
