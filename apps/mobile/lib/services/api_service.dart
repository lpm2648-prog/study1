import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

class HighStudyApiService {
  HighStudyApiService._();

  static const _storage = FlutterSecureStorage();
  static const _sessionCookieKey = 'highstudy.session_cookie';
  static const _sessionCookieName = 'highstudy_session';
  static String? _sessionCookie;

  // Fixed production API URL.
  static const String baseUrl = 'https://study1-yav7.onrender.com/api';

  static Future<void> initialize() async {
    // Production API is fixed. No manual configuration required.
    // Remove any previously saved custom API URL.
    await _storage.delete(key: 'highstudy.api_url');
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
    final setCookie = response.headers['set-cookie'];
    final cookie = setCookie?.split(';').first.trim();
    if (cookie == null ||
        !cookie.startsWith('$_sessionCookieName=') ||
        cookie.length == _sessionCookieName.length + 1) {
      throw const HighStudyApiException(
        'The server did not create a sign-in session.',
      );
    }

    await _storage.write(key: _sessionCookieKey, value: cookie);
    _sessionCookie = cookie;
    return payload;
  }

  static Future<Map<String, dynamic>?> restoreSession() async {
    final cookie = await _readSessionCookie();
    if (cookie == null || cookie.isEmpty) return null;

    final response = await http.get(
      _uri('/auth/session'),
      headers: await _headers(),
    );
    if (response.statusCode == 401) {
      await _clearSessionCookie();
      return null;
    }
    return _asAccount(_decodeResponse(response));
  }

  static Future<void> logout() async {
    final cookie = await _readSessionCookie();
    if (cookie == null || cookie.isEmpty) return;

    final response = await http.post(
      _uri('/auth/logout'),
      headers: await _headers(),
    );
    _decodeResponse(response);
    await _clearSessionCookie();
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
    Stream<List<int>> fileBytes,
    int fileSize,
    String fileName,
  ) async {
    final request = http.StreamedRequest('POST', _uri('/materials/upload'))
      ..headers.addAll(await _headers())
      ..headers['Content-Type'] = 'application/octet-stream'
      ..headers['X-File-Name'] = Uri.encodeComponent(fileName)
      ..contentLength = fileSize;

    final client = http.Client();
    try {
      final responseFuture = client.send(request);
      await request.sink.addStream(fileBytes);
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

  static Future<Map<String, dynamic>> uploadSharedFile(
    Stream<List<int>> fileBytes,
    int fileSize,
    String fileName, {
    String? folderId,
    String? mimeType,
  }) async {
    final request = http.StreamedRequest('POST', _uri('/files/upload'))
      ..headers.addAll(await _headers())
      ..headers['Content-Type'] = 'application/octet-stream'
      ..headers['X-File-Mime-Type'] = mimeType ?? 'application/octet-stream'
      ..headers['X-File-Name'] = Uri.encodeComponent(fileName)
      ..contentLength = fileSize;
    if (folderId != null && folderId.isNotEmpty) {
      request.headers['X-Folder-Id'] = folderId;
    }

    final client = http.Client();
    try {
      final responseFuture = client.send(request);
      await request.sink.addStream(fileBytes);
      await request.sink.close();
      final response = await http.Response.fromStream(await responseFuture);
      return _asMap(
        _decodeResponse(response),
        'The server returned invalid file upload data.',
      );
    } finally {
      client.close();
    }
  }

  static Future<Map<String, dynamic>> getSharedFileDownloadInfo(
    String fileId,
  ) async {
    final response = await http.get(
      _uri('/files/${Uri.encodeComponent(fileId)}/download'),
      headers: await _headers(),
    );
    return _asMap(
      _decodeResponse(response),
      'The server returned invalid file download data.',
    );
  }

  static Future<Uint8List> downloadMaterialFile(String filename) async {
    final response = await http.get(
      _uri('/materials/download/${Uri.encodeComponent(filename)}'),
      headers: await _headers(),
    );

    if (response.statusCode < 200 || response.statusCode >= 300) {
      _decodeResponse(response);
      throw const HighStudyApiException('The material download failed.');
    }

    return response.bodyBytes;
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
    final cookie = await _readSessionCookie();
    if (cookie != null && cookie.isNotEmpty) {
      headers['Cookie'] = cookie;
      const sessionCookiePrefix = '$_sessionCookieName=';
      if (cookie.startsWith(sessionCookiePrefix)) {
        headers['Authorization'] =
            'Bearer ${cookie.substring(sessionCookiePrefix.length)}';
      }
    }
    return headers;
  }

  static Future<String?> _readSessionCookie() async {
    final cached = _sessionCookie;
    if (cached != null && cached.isNotEmpty) return cached;

    final stored = await _storage.read(key: _sessionCookieKey);
    _sessionCookie = stored;
    return stored;
  }

  static Future<void> _clearSessionCookie() async {
    _sessionCookie = null;
    await _storage.delete(key: _sessionCookieKey);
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
