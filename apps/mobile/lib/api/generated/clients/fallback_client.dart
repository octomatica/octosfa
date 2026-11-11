// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:dio/dio.dart';
import 'package:retrofit/retrofit.dart';

import '../models/chat_add_members_request_input.dart';
import '../models/chat_attachment.dart';
import '../models/chat_attachment_upload_input.dart';
import '../models/chat_contact.dart';
import '../models/chat_details.dart';
import '../models/chat_history.dart';
import '../models/chat_list.dart';
import '../models/chat_message.dart';
import '../models/chat_message_upload_input.dart';
import '../models/chat_read_request_input.dart';
import '../models/chat_read_result.dart';
import '../models/chat_upload_url.dart';
import '../models/db_key.dart';
import '../models/db_key_input.dart';
import '../models/delete_api_mobile_v1_me_push_token_response_enum1.dart';
import '../models/delete_api_mobile_v1_projects_project_id_chats_chat_id_members_user_id_response_enum4.dart';
import '../models/direct_chat_request_input.dart';
import '../models/group_chat_request_input.dart';
import '../models/location_points_accepted.dart';
import '../models/location_points_upload_input.dart';
import '../models/mobile_login_request_input.dart';
import '../models/mobile_login_response.dart';
import '../models/mobile_refresh_request_input.dart';
import '../models/mobile_tokens.dart';
import '../models/order_upload_input.dart';
import '../models/photo_upload_complete_input.dart';
import '../models/photo_upload_url.dart';
import '../models/photo_uploaded.dart';
import '../models/post_api_mobile_v1_auth_logout_response_enum3.dart';
import '../models/push_settings.dart';
import '../models/push_settings_update_input.dart';
import '../models/push_token_request_input.dart';
import '../models/put_api_mobile_v1_db_keys_db_id_response_enum2.dart';
import '../models/put_api_mobile_v1_me_push_token_response_enum0.dart';
import '../models/sync_order.dart';
import '../models/sync_pull_request_input.dart';
import '../models/sync_pull_response.dart';
import '../models/sync_status_response.dart';
import '../models/sync_task.dart';
import '../models/task_edit_input.dart';
import '../models/task_example_photo_link.dart';
import '../models/task_upload_input.dart';
import '../models/visit_accepted.dart';
import '../models/visit_upload_input.dart';

part 'fallback_client.g.dart';

@RestApi()
abstract class FallbackClient {
  factory FallbackClient(Dio dio, {String? baseUrl}) = _FallbackClient;

  /// Save the push token of this installation (repeatable).
  ///
  /// ADR-0116 п. 3: the token is bound to the device of the session; a token saved by another user of the same installation moves here. Send after sign-in, when FCM renews the token and when the interface language changes. 403 — the device is revoked or the session signed out, nothing saved.
  @PUT('/api/mobile/v1/me/push-token')
  Future<PutApiMobileV1MePushTokenResponseEnum0?> putApiMobileV1MePushToken({
    @Body() required PushTokenRequestInput body,
  });

  /// Delete the push token of this installation (repeatable).
  ///
  /// ADR-0116 п. 3: send before sign-out; the server also clears the token at sign-out, revocation and deactivation.
  @DELETE('/api/mobile/v1/me/push-token')
  Future<DeleteApiMobileV1MePushTokenResponseEnum1?>
  deleteApiMobileV1MePushToken();

  /// Notification settings of this installation.
  ///
  /// ADR-0116 п. 8: a switched off kind is not sent at all. Every kind is on by default.
  @GET('/api/mobile/v1/me/push-settings')
  Future<PushSettings> getApiMobileV1MePushSettings();

  /// Change notification settings of this installation.
  ///
  /// ADR-0116 п. 8: changes only the switches in the body and answers the whole settings. 403 — the device is revoked or the session signed out, nothing changed.
  @PUT('/api/mobile/v1/me/push-settings')
  Future<PushSettings> putApiMobileV1MePushSettings({
    @Body() required PushSettingsUpdateInput body,
  });

  /// Save the copy of the local database key (repeatable).
  ///
  /// ADR-0042: the copy belongs to the user and the database and is bound to the device of the session; a repeated save overwrites it. 403 — the device is revoked, nothing saved. 503 — the server keeps no copies (not configured): try again later.
  ///
  /// [dbId] - Open id of the local database file (ADR-0042 п. 6).
  @PUT('/api/mobile/v1/db-keys/{db_id}')
  Future<PutApiMobileV1DbKeysDbIdResponseEnum2?> putApiMobileV1DbKeysDbId({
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

  /// Sign out: revokes the session of the refresh token; unknown, used or expired tokens are ignored
  @POST('/api/mobile/v1/auth/logout')
  Future<PostApiMobileV1AuthLogoutResponseEnum3?> postApiMobileV1AuthLogout({
    @Body() required MobileRefreshRequestInput body,
  });

  /// Pull reference data and the plan by streams (up to 500 records per stream and page), the current config version and project settings.
  ///
  /// Every mobile response has the header X-Min-App-Version, the oldest app version served pull and config, and, once a version is released, X-Latest-App-Version, the highest released one (ADR-0069 п. 6: an app older than it but not older than the minimum offers an update and works on). An older app (X-App-Version) gets 426 here; visits, photos and sign-in are always accepted, so it sends its outbox first and asks to update between visits (ADR-0044).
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
  /// Any published version of the project, as stored. ETag — strong, stable for the version; Cache-Control: private, max-age=31536000, immutable. If-None-Match with that ETag or * → 304 without a body. No such version in the project → 404. Every mobile response has the header X-Min-App-Version, the oldest app version served pull and config, and, once a version is released, X-Latest-App-Version, the highest released one (ADR-0069 п. 6: an app older than it but not older than the minimum offers an update and works on). An older app (X-App-Version) gets 426 here; visits, photos and sign-in are always accepted, so it sends its outbox first and asks to update between visits (ADR-0044).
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

  /// Set a task (supervisor, RFC-1); repeating it with the same body is safe. 201 — set, 200 — already set (the task as it is now)
  @PUT('/api/mobile/v1/projects/{projectId}/tasks/{taskId}')
  Future<SyncTask> putApiMobileV1ProjectsProjectIdTasksTaskId({
    @Path('projectId') required String projectId,
    @Path('taskId') required String taskId,
    @Body() required TaskUploadInput body,
  });

  /// Change the text or due date of a task, or cancel it (supervisor); the last change by server time wins.
  ///
  /// A done task — 409 task_closed; a cancelled one too, except cancelling it again (200). A task of another team — 404.
  @PATCH('/api/mobile/v1/projects/{projectId}/tasks/{taskId}')
  Future<SyncTask> patchApiMobileV1ProjectsProjectIdTasksTaskId({
    @Path('projectId') required String projectId,
    @Path('taskId') required String taskId,
    @Body() required TaskEditInput body,
  });

  /// Presigned upload link (15 minutes) for the example photo of your task; uploaded: true — already uploaded
  @POST(
    '/api/mobile/v1/projects/{projectId}/tasks/{taskId}/example-photo/upload-url',
  )
  Future<PhotoUploadUrl>
  postApiMobileV1ProjectsProjectIdTasksTaskIdExamplePhotoUploadUrl({
    @Path('projectId') required String projectId,
    @Path('taskId') required String taskId,
    @Body() required PhotoUploadCompleteInput body,
  });

  /// Confirm the uploaded example photo of your task: checks the stored object; repeating it is safe
  @POST(
    '/api/mobile/v1/projects/{projectId}/tasks/{taskId}/example-photo/complete',
  )
  Future<PhotoUploaded>
  postApiMobileV1ProjectsProjectIdTasksTaskIdExamplePhotoComplete({
    @Path('projectId') required String projectId,
    @Path('taskId') required String taskId,
    @Body() required PhotoUploadCompleteInput body,
  });

  /// Download link (15 minutes) of the uploaded example photo of a task you do, set or supervise
  @GET('/api/mobile/v1/projects/{projectId}/tasks/{taskId}/example-photo')
  Future<TaskExamplePhotoLink>
  getApiMobileV1ProjectsProjectIdTasksTaskIdExamplePhoto({
    @Path('projectId') required String projectId,
    @Path('taskId') required String taskId,
  });

  /// The user's chats with unread counters, the latest message first (field worker, supervisor)
  @GET('/api/mobile/v1/projects/{projectId}/chats')
  Future<ChatList> getApiMobileV1ProjectsProjectIdChats({
    @Path('projectId') required String projectId,
  });

  /// People the user may start a direct chat with, by name (field worker, supervisor, ADR-0100 п. 4)
  @GET('/api/mobile/v1/projects/{projectId}/chat-contacts')
  Future<List<ChatContact>> getApiMobileV1ProjectsProjectIdChatContacts({
    @Path('projectId') required String projectId,
  });

  /// The direct chat with a person: 201 — made now, 200 — the chat of the pair as it is.
  ///
  /// A person the user may not talk to (another team, the observer, deactivated) — 403 `not_allowed`.
  @POST('/api/mobile/v1/projects/{projectId}/direct-chats')
  Future<ChatDetails> postApiMobileV1ProjectsProjectIdDirectChats({
    @Path('projectId') required String projectId,
    @Body() required DirectChatRequestInput body,
  });

  /// A group: a supervisor of their subtree, the Project admin of any members; the author is in it
  @POST('/api/mobile/v1/projects/{projectId}/group-chats')
  Future<ChatDetails> postApiMobileV1ProjectsProjectIdGroupChats({
    @Path('projectId') required String projectId,
    @Body() required GroupChatRequestInput body,
  });

  /// A chat of the user with its members; a chat they are not in — 404
  @GET('/api/mobile/v1/projects/{projectId}/chats/{chatId}')
  Future<ChatDetails> getApiMobileV1ProjectsProjectIdChatsChatId({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
  });

  /// A page of the history in `seq` order: the latest, older (`before`) or newer (`after`)
  @GET('/api/mobile/v1/projects/{projectId}/chats/{chatId}/messages')
  Future<ChatHistory> getApiMobileV1ProjectsProjectIdChatsChatIdMessages({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Query('limit') int? limit = 50,
    @Query('before') int? before,
    @Query('after') int? after,
  });

  /// Send a message; the id comes from the client, so repeating it is safe. 201 — sent, 200 — already sent (the message as it is now).
  ///
  /// A chat the user may only read — 403 `read_only`; the same id with another chat, author or content — 409 `conflict`.
  @PUT(
    '/api/mobile/v1/projects/{projectId}/chats/{chatId}/messages/{messageId}',
  )
  Future<ChatMessage>
  putApiMobileV1ProjectsProjectIdChatsChatIdMessagesMessageId({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Path('messageId') required String messageId,
    @Body() required ChatMessageUploadInput body,
  });

  /// Delete one's own message: the text and the card go at once, «Message deleted» stays; again — 200
  @DELETE(
    '/api/mobile/v1/projects/{projectId}/chats/{chatId}/messages/{messageId}',
  )
  Future<ChatMessage>
  deleteApiMobileV1ProjectsProjectIdChatsChatIdMessagesMessageId({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Path('messageId') required String messageId,
  });

  /// Read up to a number: the mark never goes back nor past the last message
  @POST('/api/mobile/v1/projects/{projectId}/chats/{chatId}/read')
  Future<ChatReadResult> postApiMobileV1ProjectsProjectIdChatsChatIdRead({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Body() required ChatReadRequestInput body,
  });

  /// Presigned upload link (15 minutes) for a photo or file of a message; the id comes from the client. uploaded: true — already uploaded.
  ///
  /// Into a chat the user may write into (otherwise 403 `read_only`); the same id with another chat or file — 409 `conflict`; over the limit — 422 `too_large`.
  @POST(
    '/api/mobile/v1/projects/{projectId}/chats/{chatId}/attachments/{attachmentId}/upload-url',
  )
  Future<ChatUploadUrl>
  postApiMobileV1ProjectsProjectIdChatsChatIdAttachmentsAttachmentIdUploadUrl({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Path('attachmentId') required String attachmentId,
    @Body() required ChatAttachmentUploadInput body,
  });

  /// Confirm an uploaded file: checks the stored object; repeating it is safe.
  ///
  /// No object — 409 `not_uploaded`, another size — 409 `size_mismatch`: upload the file again.
  @POST(
    '/api/mobile/v1/projects/{projectId}/chats/{chatId}/attachments/{attachmentId}/complete',
  )
  Future<ChatAttachment>
  postApiMobileV1ProjectsProjectIdChatsChatIdAttachmentsAttachmentIdComplete({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Path('attachmentId') required String attachmentId,
  });

  /// An attachment of a sent message with fresh links; an upload not sent, or of a deleted message — 404
  @GET(
    '/api/mobile/v1/projects/{projectId}/chats/{chatId}/attachments/{attachmentId}',
  )
  Future<ChatAttachment>
  getApiMobileV1ProjectsProjectIdChatsChatIdAttachmentsAttachmentId({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Path('attachmentId') required String attachmentId,
  });

  /// Add people to a group (its author, the Project admin), by the rules of making one
  @POST('/api/mobile/v1/projects/{projectId}/chats/{chatId}/members')
  Future<ChatDetails> postApiMobileV1ProjectsProjectIdChatsChatIdMembers({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Body() required ChatAddMembersRequestInput body,
  });

  /// Leave a group, or remove someone from it (its author, the Project admin); the messages stay
  @DELETE('/api/mobile/v1/projects/{projectId}/chats/{chatId}/members/{userId}')
  Future<
    DeleteApiMobileV1ProjectsProjectIdChatsChatIdMembersUserIdResponseEnum4?
  >
  deleteApiMobileV1ProjectsProjectIdChatsChatIdMembersUserId({
    @Path('projectId') required String projectId,
    @Path('chatId') required String chatId,
    @Path('userId') required String userId,
  });

  /// Points of the location log of the signed-in staff member, up to 500 (ADR-0124 п. 6); repeating a batch is safe.
  ///
  /// 200 — the phone deletes the whole batch: each point is accepted, a duplicate or skipped. The log turned off in the project — 200 with every point skipped. A body not in the schema — 400, repeating it does not help.
  ///
  /// [xDeviceTime] - Device clock when the request is sent, RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00 (ADR-0017).
  @POST('/api/mobile/v1/projects/{projectId}/location-points')
  Future<LocationPointsAccepted>
  postApiMobileV1ProjectsProjectIdLocationPoints({
    @Path('projectId') required String projectId,
    @Header('x-device-time') required String xDeviceTime,
    @Body() required LocationPointsUploadInput body,
  });

  /// Send an order (field worker with «Может создавать заказы», RFC-7); repeating it with the same body is safe. 201 — accepted, 200 — already accepted (the order as it is now).
  ///
  /// The server checks the order and prices it by its own catalog at this moment (spec §11.6): the answer carries the number and the sums of the server; a total other than `device_total_sum` is accepted and marked `prices_changed`. Fields of switches that are off in the project are ignored.
  @PUT('/api/mobile/v1/projects/{projectId}/orders/{orderId}')
  Future<SyncOrder> putApiMobileV1ProjectsProjectIdOrdersOrderId({
    @Path('projectId') required String projectId,
    @Path('orderId') required String orderId,
    @Body() required OrderUploadInput body,
  });
}
