// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_last_price.dart';

part 'sync_last_prices_page.g.dart';

@JsonSerializable()
class SyncLastPricesPage {
  const SyncLastPricesPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncLastPricesPage.fromJson(Map<String, Object?> json) =>
      _$SyncLastPricesPageFromJson(json);

  final List<SyncLastPrice> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (the project's `price_hint` was turned on or off, the user's own outlets changed, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local last prices that did not come (ADR-0068). With `price_hint` off the stream is always empty.
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncLastPricesPageToJson(this);
}
