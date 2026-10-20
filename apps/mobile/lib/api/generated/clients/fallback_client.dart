// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:dio/dio.dart';
import 'package:retrofit/retrofit.dart';

import '../models/db_key.dart';
import '../models/db_key_input.dart';
import '../models/mobile_login_request_input.dart';
import '../models/mobile_login_response.dart';
import '../models/mobile_refresh_request_input.dart';
import '../models/mobile_tokens.dart';
import '../models/photo_upload_complete_input.dart';
import '../models/photo_upload_url.dart';
import '../models/photo_uploaded.dart';
import '../models/put_api_mobile_v1_db_keys_db_id_response_enum0.dart';
import '../models/sync_pull_request_input.dart';
import '../models/sync_pull_response.dart';
import '../models/sync_status_response.dart';
import '../models/visit_accepted.dart';
import '../models/visit_upload_input.dart';

part 'fallback_client.g.dart';

@RestApi()
abstract class FallbackClient {
  factory FallbackClient(Dio dio, {String? baseUrl}) = _FallbackClient;

  /// Save the copy of the local database key (repeatable).
  ///
  /// ADR-0042: the copy belongs to the user and the database and is bound to the device of the session; a repeated save overwrites it. 403 — the device is revoked, nothing saved. 503 — the server keeps no copies (not configured): try again later.
  ///
  /// [dbId] - Open id of the local database file (ADR-0042 п. 6).
  @PUT('/api/mobile/v1/db-keys/{db_id}')
  Future<PutApiMobileV1DbKeysDbIdResponseEnum0?> putApiMobileV1DbKeysDbId({
    @Path('db_id') required String dbId,
    @Body() required DbKeyInput body,
  });

  /// The copy of the local database key, after a new sign-in on a phone that lost it.
  ///
  /// ADR-0042: only the user's own copy, whose device is not revoked and signed in or refreshed within 30 days. 404 `db_key_not_found` — there is no key to give: delete the database. 409 `other_user` — another user of this database has a live copy: keep the database. 503 — not configured: keep the database and try again later.
  ///
  /// [dbId] - Open id of the local database file (ADR-0042 п. 6).
  @GET('/api/mobile/v1/db-keys/{db_id}')
  Future<DbKey> getApiMobileV1DbKeysDbId({@Path('db_id') required String dbId});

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

  /// Pull reference data and the plan by streams (up to 500 records per stream and page), the current config version and project settings.
  ///
  /// Every mobile response has the header X-Min-App-Version, the oldest app version served pull and config. An older app (X-App-Version) gets 426 here; visits, photos and sign-in are always accepted, so it sends its outbox first and asks to update between visits (ADR-0044).
  ///
  /// [xDeviceTime] - Device clock when the request is sent, RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00 (ADR-0017). Optional here; a wrong value is logged and does not fail the request (ADR-0019).
  ///
  /// [xAppVersion] - Version of the app, as `app_version` of the device registration (`1.4.0+12`). Missing or not a version — older than any minimum (ADR-0044).
  ///
  /// [xConfigSchemaVersion] - Highest visit-config `schema_version` the app understands; kept on the device for the publication warning (ADR-0044).
  @POST('/api/mobile/v1/projects/{projectId}/sync/pull')
  Future<SyncPullResponse> postApiMobileV1ProjectsProjectIdSyncPull({
    @Path('projectId') required String projectId,
    @Body() required SyncPullRequestInput body,
    @Header('x-device-time') String? xDeviceTime,
    @Header('x-app-version') String? xAppVersion,
    @Header('x-config-schema-version') String? xConfigSchemaVersion,
  });

  /// A published visit config version of the project; ETag, If-None-Match → 304 (ADR-0019).
  ///
  /// Any published version of the project, as stored. ETag — strong, stable for the version; Cache-Control: private, max-age=31536000, immutable. If-None-Match with that ETag or * → 304 without a body. No such version in the project → 404. Every mobile response has the header X-Min-App-Version, the oldest app version served pull and config. An older app (X-App-Version) gets 426 here; visits, photos and sign-in are always accepted, so it sends its outbox first and asks to update between visits (ADR-0044).
  ///
  /// [ifNoneMatch] - ETag of a downloaded copy, or *: 304 if it is still this version.
  ///
  /// [xDeviceTime] - Device clock when the request is sent, RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00 (ADR-0017). Optional here; a wrong value is logged and does not fail the request (ADR-0019).
  ///
  /// [xAppVersion] - Version of the app, as `app_version` of the device registration (`1.4.0+12`). Missing or not a version — older than any minimum (ADR-0044).
  ///
  /// [xConfigSchemaVersion] - Highest visit-config `schema_version` the app understands; kept on the device for the publication warning (ADR-0044).
  @GET('/api/mobile/v1/projects/{projectId}/config/{version}')
  Future<dynamic> getApiMobileV1ProjectsProjectIdConfigVersion({
    @Path('projectId') required String projectId,
    @Path('version') required int version,
    @Header('if-none-match') String? ifNoneMatch,
    @Header('x-device-time') String? xDeviceTime,
    @Header('x-app-version') String? xAppVersion,
    @Header('x-config-schema-version') String? xConfigSchemaVersion,
  });

  /// Send a completed, cancelled or corrected visit; repeating it is safe. 201 — accepted, 200 — already accepted or corrected.
  ///
  /// [xDeviceTime] - Device clock when the request is sent, RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00 (ADR-0017).
  @PUT('/api/mobile/v1/projects/{projectId}/visits/{visitId}')
  Future<VisitAccepted> putApiMobileV1ProjectsProjectIdVisitsVisitId({
    @Path('projectId') required String projectId,
    @Path('visitId') required String visitId,
    @Header('x-device-time') required String xDeviceTime,
    @Body() required VisitUploadInput body,
  });

  /// What the server received from you in the project over the last 30 days: visits, photos and refused uploads.
  ///
  /// [xDeviceTime] - Device clock when the request is sent, RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00 (ADR-0017). Optional here; a wrong value is logged and does not fail the request (ADR-0019).
  @GET('/api/mobile/v1/projects/{projectId}/me/sync-status')
  Future<SyncStatusResponse> getApiMobileV1ProjectsProjectIdMeSyncStatus({
    @Path('projectId') required String projectId,
    @Header('x-device-time') String? xDeviceTime,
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
