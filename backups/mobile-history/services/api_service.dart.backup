import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

class HighStudyApiService {
  HighStudyApiService._();

  static const _storage = FlutterSecureStorage();
  static const _sessionCookieKey = 'highstudy.session_cookie';
  static const _apiUrlStorageKey = 'highstudy.api_url';
  static const _defaultBaseUrl = String.fromEnvironment(
    'HIGHSTUDY_API_URL',
    defaultValue: 'https://study1-yav7.onrender.com/api',
  );
  static String baseUrl = _defaultBaseUrl;

  static Future<void> initialize() async {
    final savedUrl = await _storage.read(key: _apiUrlStorageKey);
    if (savedUrl != null && savedUrl.isNotEmpty) {
      baseUrl = savedUrl;
    }
  }

  static Future<void> setBaseUrl(String url) async {
    final trimmed = url.trim().replaceFirst(RegExp(r'/+$'), '');
    final parsed = Uri.tryParse(trimmed);
    if (parsed == null ||
        !['http', 'https'].contains(parsed.scheme) ||
        parsed.host.isEmpty ||
        parsed.hasQuery ||
        parsed.hasFragment) {
      throw const HighStudyApiException(
        'Enter a valid server URL, such as http://192.168.1.20:3000/api.',
      );
    }
    final path = parsed.path.endsWith('/api')
        ? parsed.path
        : '${parsed.path}/api';
    baseUrl = parsed.replace(path: path).toString();
    await _storage.write(key: _apiUrlStorageKey, value: baseUrl);
  }

  static Future<Map<String, dynamic>> login(
    String role,
    String loginId,
    String password,
  ) async {
    final response = await http.post(
      _uri('/auth/login'),
      headers: const {'Content-Type': 'application/json'},
      body: jsonEncode({
        'role': role,
        'loginId': loginId,
        'password': password,
      }),
    );
    final payload = _asAccount(_decodeResponse(response));
    final cookie = response.headers['set-cookie'];
    if (cookie == null || cookie.isEmpty) {
      throw const HighStudyApiException(
        'The server did not create a sign-in session.',
      );
    }

    await _storage.write(
      key: _sessionCookieKey,
      value: cookie.split(';').first,
    );
    return payload;
  }

  static Future<Map<String, dynamic>?> restoreSession() async {
    final cookie = await _storage.read(key: _sessionCookieKey);
    if (cookie == null || cookie.isEmpty) return null;

    final response = await http.get(
      _uri('/auth/session'),
      headers: {'Cookie': cookie},
    );
    if (response.statusCode == 401) {
      await _storage.delete(key: _sessionCookieKey);
      return null;
    }
    return _asAccount(_decodeResponse(response));
  }

  static Future<void> logout() async {
    final cookie = await _storage.read(key: _sessionCookieKey);
    if (cookie == null || cookie.isEmpty) return;

    final response = await http.post(
      _uri('/auth/logout'),
      headers: {'Cookie': cookie},
    );
    _decodeResponse(response);
    await _storage.delete(key: _sessionCookieKey);
  }

  static Future<dynamic> get(String path) async {
    final response = await http.get(_uri(path), headers: await _headers());
    return _decodeResponse(response);
  }

  static Future<dynamic> post(String path, Map<String, dynamic> body) async {
    return postJson(path, body);
  }

  static Future<dynamic> postJson(String path, Object body) async {
    final response = await http.post(
      _uri(path),
      headers: await _headers(json: true),
      body: jsonEncode(body),
    );
    return _decodeResponse(response);
  }

  static Future<dynamic> patch(String path, Map<String, dynamic> body) async {
    final response = await http.patch(
      _uri(path),
      headers: await _headers(json: true),
      body: jsonEncode(body),
    );
    return _decodeResponse(response);
  }

  static Future<dynamic> delete(String path) async {
    final response = await http.delete(_uri(path), headers: await _headers());
    return _decodeResponse(response);
  }

  static Future<Map<String, dynamic>> uploadMaterialFile(
    String filePath,
    String fileName,
  ) async {
    final file = File(filePath);
    final request = http.StreamedRequest('POST', _uri('/materials/upload'))
      ..headers.addAll(await _headers())
      ..headers['Content-Type'] = 'application/octet-stream'
      ..headers['X-File-Name'] = Uri.encodeComponent(fileName)
      ..contentLength = await file.length();

    final client = http.Client();
    try {
      final responseFuture = client.send(request);
      await request.sink.addStream(file.openRead());
      await request.sink.close();
      final response = await http.Response.fromStream(await responseFuture);
      return _asMap(
        _decodeResponse(response),
        'The server returned invalid upload data.',
      );
    } finally {
      client.close();
    }
  }

  static String resolveUrl(String path) {
    final parsed = Uri.parse(path);
    if (parsed.hasScheme) return path;
    return Uri.parse(baseUrl).resolve(path).toString();
  }

  static Uri _uri(String path) {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    return Uri.parse('$baseUrl$normalizedPath');
  }

  static Future<Map<String, String>> _headers({bool json = false}) async {
    final headers = <String, String>{};
    if (json) headers['Content-Type'] = 'application/json';
    final cookie = await _storage.read(key: _sessionCookieKey);
    if (cookie != null && cookie.isNotEmpty) headers['Cookie'] = cookie;
    return headers;
  }

  static dynamic _decodeResponse(http.Response response) {
    dynamic payload;
    try {
      payload = response.body.isEmpty ? null : jsonDecode(response.body);
    } on FormatException {
      if (response.statusCode >= 200 && response.statusCode < 300) {
        throw const HighStudyApiException(
          'The server returned a web page instead of API data. Check the API URL and backend deployment.',
        );
      }
      payload = null;
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      final message = payload is Map && payload['error'] is String
          ? payload['error'] as String
          : 'Request failed (HTTP ${response.statusCode}).';
      throw HighStudyApiException(message);
    }
    return payload;
  }

  static Map<String, dynamic> _asMap(dynamic value, String error) {
    if (value is Map<String, dynamic>) return value;
    if (value is Map) return Map<String, dynamic>.from(value);
    throw HighStudyApiException(error);
  }

  static Map<String, dynamic> _asAccount(dynamic value) {
    final account = _asMap(value, 'The server returned invalid account data.');
    if (account['user'] is! Map || account['profiles'] is! List) {
      throw const HighStudyApiException(
        'The server returned invalid account data.',
      );
    }
    return account;
  }
}

class HighStudyApiException implements Exception {
  const HighStudyApiException(this.message);

  final String message;

  @override
  String toString() => message;
}
