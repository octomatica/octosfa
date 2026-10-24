// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'push_token_request_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PushTokenRequestInput _$PushTokenRequestInputFromJson(
  Map<String, dynamic> json,
) => PushTokenRequestInput(
  token: json['token'] as String,
  platform: PushTokenRequestInputPlatform.fromJson(json['platform'] as String),
  locale: PushTokenRequestInputLocale.fromJson(json['locale'] as String),
);

Map<String, dynamic> _$PushTokenRequestInputToJson(
  PushTokenRequestInput instance,
) => <String, dynamic>{
  'token': instance.token,
  'platform': _$PushTokenRequestInputPlatformEnumMap[instance.platform]!,
  'locale': _$PushTokenRequestInputLocaleEnumMap[instance.locale]!,
};

const _$PushTokenRequestInputPlatformEnumMap = {
  PushTokenRequestInputPlatform.android: 'android',
  PushTokenRequestInputPlatform.ios: 'ios',
  PushTokenRequestInputPlatform.$unknown: r'$unknown',
};

const _$PushTokenRequestInputLocaleEnumMap = {
  PushTokenRequestInputLocale.en: 'en',
  PushTokenRequestInputLocale.ru: 'ru',
  PushTokenRequestInputLocale.$unknown: r'$unknown',
};
