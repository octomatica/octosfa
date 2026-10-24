import 'package:dio/dio.dart';

/// HTTP client of the API at [baseUrl]. No logging interceptor: bodies carry tokens and personal
/// data (root `CLAUDE.md`).
Dio createDio(String baseUrl) =>
    Dio(
        BaseOptions(
          baseUrl: baseUrl,
          connectTimeout: const Duration(seconds: 10),
          sendTimeout: const Duration(seconds: 30),
          receiveTimeout: const Duration(seconds: 30),
          contentType: Headers.jsonContentType,
        ),
      )
      ..interceptors.add(
        InterceptorsWrapper(
          // A request without a body declares no type: the API (Fastify) answers 400 to an empty
          // body sent as JSON — `POST …/attachments/{id}/complete` of the messenger (ADR-0114).
          onRequest: (options, handler) {
            if (options.data == null) options.contentType = null;
            handler.next(options);
          },
        ),
      );
