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
import '../models/visit_accepted.dart';
import '../models/visit_upload_input.dart';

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

  /// Send a completed visit; repeating it is safe. 201 — accepted, 200 — already accepted.
  ///
  /// [xDeviceTime] - Device clock when the request is sent, RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00 (ADR-0017).
  @PUT('/api/mobile/v1/projects/{projectId}/visits/{visitId}')
  Future<VisitAccepted> putApiMobileV1ProjectsProjectIdVisitsVisitId({
    @Path('projectId') required String projectId,
    @Path('visitId') required String visitId,
    @Header('x-device-time') required String xDeviceTime,
    @Body() required VisitUploadInput body,
  });

  /// Presigned upload link (15 minutes) for a photo of an accepted visit; uploaded: true — already uploaded
  @POST('/api/mobile/v1/projects/{projectId}/photos/{photoId}/upload-url')
  Future<PhotoUploadUrl>
  postApiMobileV1ProjectsProjectIdPhotosPhotoIdUploadUrl({
    @Path('projectId') required String projectId,
    @Path('photoId') required String photoId,
    @Body() PhotoUploadCompleteInput? body,
  });

  /// Confirm an uploaded photo: checks the stored object; repeating it is safe
  @POST('/api/mobile/v1/projects/{projectId}/photos/{photoId}/complete')
  Future<PhotoUploaded> postApiMobileV1ProjectsProjectIdPhotosPhotoIdComplete({
    @Path('projectId') required String projectId,
    @Path('photoId') required String photoId,
    @Body() required PhotoUploadCompleteInput body,
  });
}
