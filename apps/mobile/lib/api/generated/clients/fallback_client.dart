// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:dio/dio.dart';
import 'package:retrofit/retrofit.dart';

import '../models/mobile_login_request_input.dart';
import '../models/mobile_login_response.dart';
import '../models/mobile_refresh_request_input.dart';
import '../models/mobile_tokens.dart';

part 'fallback_client.g.dart';

@RestApi()
abstract class FallbackClient {
  factory FallbackClient(Dio dio, {String? baseUrl}) = _FallbackClient;

  /// Sign in from the mobile app and register the device
  @POST('/api/mobile/v1/auth/login')
  Future<MobileLoginResponse> postApiMobileV1AuthLogin({
    @Body() required MobileLoginRequestInput body,
  });

  /// Exchange a refresh token for a new token pair (rotation)
  @POST('/api/mobile/v1/auth/refresh')
  Future<MobileTokens> postApiMobileV1AuthRefresh({
    @Body() required MobileRefreshRequestInput body,
  });
}
