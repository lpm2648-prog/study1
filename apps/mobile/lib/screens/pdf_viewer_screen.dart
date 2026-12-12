import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdfrx/pdfrx.dart';

import '../services/api_service.dart';

class PdfViewerScreen extends StatefulWidget {
  const PdfViewerScreen({required this.uri, required this.title, super.key})
    : downloadBytes = null;

  const PdfViewerScreen.fromBytes({
    required this.downloadBytes,
    required this.title,
    super.key,
  }) : uri = null;

  final Uri? uri;
  final Future<Uint8List> Function()? downloadBytes;
  final String title;

  @override
  State<PdfViewerScreen> createState() => _PdfViewerScreenState();
}

class _PdfViewerScreenState extends State<PdfViewerScreen> {
  late final Future<File> _document = _downloadPdf();
  File? _downloadedFile;
  bool _isDisposed = false;

  Future<File> _downloadPdf() async {
    final temporaryDirectory = await getTemporaryDirectory();
    final file = File(
      '${temporaryDirectory.path}${Platform.pathSeparator}'
      'highstudy-${DateTime.now().microsecondsSinceEpoch}.pdf',
    );
    final client = http.Client();

    try {
      final downloadBytes = widget.downloadBytes;
      if (downloadBytes != null) {
        await file.writeAsBytes(await downloadBytes(), flush: true);
      } else {
        final uri = widget.uri;
        if (uri == null) {
          throw const HighStudyApiException('The PDF source is missing.');
        }
        final response = await client.send(http.Request('GET', uri));
        if (response.statusCode < 200 || response.statusCode >= 300) {
          await response.stream.drain<void>();
          throw HighStudyApiException(
            'The PDF download failed (HTTP ${response.statusCode}).',
          );
        }
        await response.stream.pipe(file.openWrite());
      }

      final header = await file
          .openRead(0, 1024)
          .fold<List<int>>([], (bytes, chunk) => bytes..addAll(chunk));
      if (!_hasPdfSignature(header)) {
        throw const HighStudyApiException(
          'The downloaded file is not a valid PDF.',
        );
      }

      if (_isDisposed) {
        await file.delete();
      } else {
        _downloadedFile = file;
      }
      return file;
    } catch (error) {
      if (await file.exists()) {
        try {
          await file.delete();
        } catch (cleanupError) {
          debugPrint('Could not remove incomplete PDF download: $cleanupError');
        }
      }
      rethrow;
    } finally {
      client.close();
    }
  }

  bool _hasPdfSignature(List<int> bytes) {
    const signature = [0x25, 0x50, 0x44, 0x46, 0x2d];
    for (var start = 0; start <= bytes.length - signature.length; start++) {
      var matches = true;
      for (var index = 0; index < signature.length; index++) {
        if (bytes[start + index] != signature[index]) {
          matches = false;
          break;
        }
      }
      if (matches) return true;
    }
    return false;
  }

  Future<void> _deleteTemporaryFile(File file) async {
    try {
      if (await file.exists()) await file.delete();
    } catch (error) {
      debugPrint('Could not remove temporary PDF: $error');
    }
  }

  @override
  void dispose() {
    _isDisposed = true;
    final file = _downloadedFile;
    if (file != null) unawaited(_deleteTemporaryFile(file));
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.title, maxLines: 1, overflow: TextOverflow.ellipsis),
      ),
      body: FutureBuilder<File>(
        future: _document,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircularProgressIndicator(),
                  SizedBox(height: 12),
                  Text('Downloading PDF...'),
                ],
              ),
            );
          }
          if (snapshot.hasError) return _errorView(snapshot.error!);
          final file = snapshot.data;
          if (file == null) {
            return _errorView(
              const HighStudyApiException('The PDF could not be downloaded.'),
            );
          }

          return PdfViewer.file(
            file.path,
            params: PdfViewerParams(
              errorBannerBuilder: (context, error, _, __) => _errorView(error),
            ),
          );
        },
      ),
    );
  }

  Widget _errorView(Object error) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.picture_as_pdf_outlined, size: 40),
          const SizedBox(height: 12),
          const Text(
            'Could not open this PDF.',
            style: TextStyle(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          Text(
            '$error',
            textAlign: TextAlign.center,
            maxLines: 4,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    ),
  );
}
