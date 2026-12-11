import 'package:material_ui/material_ui.dart';
import 'package:pdfrx/pdfrx.dart';

class PdfViewerScreen extends StatelessWidget {
  const PdfViewerScreen({required this.uri, required this.title, super.key});

  final Uri uri;
  final String title;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
      ),
      body: PdfViewer.uri(
        uri,
        params: PdfViewerParams(
          loadingBannerBuilder: (context, bytesDownloaded, totalBytes) {
            final progress = totalBytes == null || totalBytes == 0
                ? null
                : (bytesDownloaded / totalBytes).clamp(0.0, 1.0).toDouble();
            return Center(child: CircularProgressIndicator(value: progress));
          },
          errorBannerBuilder: (context, error, _, __) => Center(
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
          ),
        ),
      ),
    );
  }
}
