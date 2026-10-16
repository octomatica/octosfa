import 'package:dio/dio.dart';

/// HTTP client of the API at [baseUrl]. No logging interceptor: bodies carry tokens and personal
/// data (root `CLAUDE.md`).
Dio createDio(String baseUrl) => Dio(
  BaseOptions(
    baseUrl: baseUrl,
    connectTimeout: const Duration(seconds: 10),
    sendTimeout: const Duration(seconds: 30),
    receiveTimeout: const Duration(seconds: 30),
    contentType: Headers.jsonContentType,
  ),
);
