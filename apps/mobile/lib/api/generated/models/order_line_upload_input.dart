// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'order_line_upload_input.g.dart';

@JsonSerializable()
class OrderLineUploadInput {
  const OrderLineUploadInput({
    required this.productId,
    required this.quantity,
    required this.priceListId,
    this.discountPercent,
  });

  factory OrderLineUploadInput.fromJson(Map<String, Object?> json) =>
      _$OrderLineUploadInputFromJson(json);

  @JsonKey(name: 'product_id')
  final String productId;
  final int quantity;
  @JsonKey(name: 'price_list_id')
  final String priceListId;
  @JsonKey(name: 'discount_percent')
  final String? discountPercent;

  Map<String, Object?> toJson() => _$OrderLineUploadInputToJson(this);
}
