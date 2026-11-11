// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_promo.g.dart';

@JsonSerializable()
class SyncPromo {
  const SyncPromo({
    required this.id,
    required this.name,
    required this.startsOn,
    required this.endsOn,
  });

  factory SyncPromo.fromJson(Map<String, Object?> json) =>
      _$SyncPromoFromJson(json);

  final String id;
  final String name;
  @JsonKey(name: 'starts_on')
  final String startsOn;
  @JsonKey(name: 'ends_on')
  final String endsOn;

  Map<String, Object?> toJson() => _$SyncPromoToJson(this);
}
