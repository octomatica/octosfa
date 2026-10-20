import 'dart:io';

import 'package:dio/dio.dart';

/// Why sign-in failed, as the login screen tells it to the user.
enum LoginFailure {
  /// 401: wrong email or password (the API does not say which, ADR-0002).
  invalidCredentials,

  /// 403: the role cannot use the mobile app (ADR-0002, S0-M4).
  notAllowed,

  /// 429: too many attempts.
  tooManyAttempts,

  /// No network or the API is unreachable.
  offline,

  /// Unlocking the database on this phone (ADR-0042 p. 8): it holds unsent data of another user,
  /// who must sign in here first; nothing is deleted.
  otherUserData,

  /// Anything else (5xx, unexpected response).
  unexpected,
}

class LoginException implements Exception {
  const LoginException(this.failure);

  final LoginFailure failure;

  @override
  String toString() => 'LoginException(${failure.name})';
}

/// The refresh token was not accepted: the user must sign in again (RFC-1, 401).
class SessionExpiredException implements Exception {
  const SessionExpiredException();

  @override
  String toString() => 'SessionExpiredException';
}

/// The server revoked this device or the upload window of the deactivated account is over
/// (403 `AccessRevoked`, ADR-0038 p. 4): the local data is deleted and the user must sign in again.
class AccessRevokedException extends SessionExpiredException {
  const AccessRevokedException(this.code);

  /// `user_deactivated` or `device_revoked`.
  final String code;

  @override
  String toString() => 'AccessRevokedException($code)';
}

/// Is this a network problem rather than an answer of the API?
bool isNetworkError(DioException e) => switch (e.type) {
  DioExceptionType.connectionTimeout ||
  DioExceptionType.sendTimeout ||
  DioExceptionType.receiveTimeout ||
  DioExceptionType.connectionError => true,
  DioExceptionType.unknown =>
    e.error is SocketException || e.error is HttpException,
  _ => false,
};

LoginFailure loginFailureOf(DioException e) {
  if (isNetworkError(e)) return LoginFailure.offline;
  return switch (e.response?.statusCode) {
    401 => LoginFailure.invalidCredentials,
    403 => LoginFailure.notAllowed,
    429 => LoginFailure.tooManyAttempts,
    _ => LoginFailure.unexpected,
  };
}
