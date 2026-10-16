import 'package:dio/dio.dart';

import 'auth_errors.dart';
import 'auth_repository.dart';

/// Adds the access token to API requests; on 401 refreshes it once and repeats the request
/// (RFC-1 «Ошибки, повторы и триггеры»). If the refresh is rejected, the request fails and
/// [AuthRepository.sessionExpired] sends the user to the login screen.
///
/// Used on the API client of authorised endpoints; sign-in and refresh go through a client without
/// it.
class AuthInterceptor extends Interceptor {
  AuthInterceptor(this._auth, this._dio);

  final AuthRepository _auth;

  /// The client this interceptor is installed on, to repeat a request.
  final Dio _dio;

  static const _retried = 'auth_retried';

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    try {
      options.headers['Authorization'] = 'Bearer ${await _auth.accessToken()}';
      handler.next(options);
    } on SessionExpiredException catch (e) {
      handler.reject(DioException(requestOptions: options, error: e));
    } on DioException catch (e) {
      handler.reject(e);
    }
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final request = err.requestOptions;
    if (err.response?.statusCode != 401 || request.extra[_retried] == true) {
      handler.next(err);
      return;
    }
    try {
      // Another request may have refreshed already: then the new token is enough.
      final current = _auth.currentAccessToken;
      final token =
          current != null &&
              request.headers['Authorization'] != 'Bearer $current'
          ? current
          : await _auth.refresh();
      final retry = request.copyWith(
        headers: {...request.headers, 'Authorization': 'Bearer $token'},
        extra: {...request.extra, _retried: true},
      );
      handler.resolve(await _dio.fetch<dynamic>(retry));
    } on SessionExpiredException {
      handler.next(err);
    } on DioException catch (e) {
      handler.next(e);
    }
  }
}
