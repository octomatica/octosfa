// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:dio/dio.dart';
import 'package:retrofit/retrofit.dart';

import '../models/mobile_login_request_input.dart';
import '../models/mobile_login_response.dart';
import '../models/mobile_refresh_request_input.dart';
import '../models/mobile_tokens.dart';
import '../models/photo_upload_complete_input.dart';
import '../models/photo_upload_url.dart';
import '../models/photo_uploaded.dart';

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

  /// Presigned upload link (15 minutes) for a photo of an accepted visit
  @POST('/api/mobile/v1/projects/{projectId}/photos/{photoId}/upload-url')
  Future<PhotoUploadUrl>
  postApiMobileV1ProjectsProjectIdPhotosPhotoIdUploadUrl({
    @Path('projectId') required String projectId,
    @Path('photoId') required String photoId,
  });

  /// Confirm an uploaded photo: checks the stored object; repeating it is safe
  @POST('/api/mobile/v1/projects/{projectId}/photos/{photoId}/complete')
  Future<PhotoUploaded> postApiMobileV1ProjectsProjectIdPhotosPhotoIdComplete({
    @Path('projectId') required String projectId,
    @Path('photoId') required String photoId,
    @Body() required PhotoUploadCompleteInput body,
  });
}
