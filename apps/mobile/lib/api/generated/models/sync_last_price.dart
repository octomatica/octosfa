// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_last_price.g.dart';

@JsonSerializable()
class SyncLastPrice {
  const SyncLastPrice({
    required this.outletId,
    required this.productId,
    required this.questionKey,
    required this.value,
    required this.date,
    required this.active,
  });

  factory SyncLastPrice.fromJson(Map<String, Object?> json) =>
      _$SyncLastPriceFromJson(json);

  @JsonKey(name: 'outlet_id')
  final String outletId;
  @JsonKey(name: 'product_id')
  final String productId;
  @JsonKey(name: 'question_key')
  final String questionKey;
  final String value;
  final String date;
  final bool active;

  Map<String, Object?> toJson() => _$SyncLastPriceToJson(this);
}
