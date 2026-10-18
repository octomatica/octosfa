// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'visit_rejected.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

VisitRejected _$VisitRejectedFromJson(Map<String, dynamic> json) =>
    VisitRejected(
      statusCode: (json['statusCode'] as num).toInt(),
      error: json['error'] as String,
      message: json['message'] as String,
      code: VisitRejectedCode.fromJson(json['code'] as String),
      errors: (json['errors'] as List<dynamic>?)
          ?.map((e) => AnswerError.fromJson(e as Map<String, dynamic>))
          .toList(),
    );

Map<String, dynamic> _$VisitRejectedToJson(VisitRejected instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$VisitRejectedCodeEnumMap[instance.code]!,
      'errors': instance.errors,
    };

const _$VisitRejectedCodeEnumMap = {
  VisitRejectedCode.conflict: 'conflict',
  VisitRejectedCode.invalidAnswers: 'invalid_answers',
  VisitRejectedCode.unknownOutlet: 'unknown_outlet',
  VisitRejectedCode.unknownConfigVersion: 'unknown_config_version',
  VisitRejectedCode.unknownTemplate: 'unknown_template',
  VisitRejectedCode.outletNotAssigned: 'outlet_not_assigned',
  VisitRejectedCode.correctionNotSupported: 'correction_not_supported',
  VisitRejectedCode.invalidPhotos: 'invalid_photos',
  VisitRejectedCode.$unknown: r'$unknown',
};
