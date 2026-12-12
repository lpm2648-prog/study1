import 'package:file_picker/file_picker.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../services/api_service.dart';
import 'pdf_viewer_screen.dart';

class FileManagerScreen extends StatefulWidget {
  const FileManagerScreen({
    required this.role,
    required this.userId,
    super.key,
  });

  final String role;
  final String userId;

  @override
  State<FileManagerScreen> createState() => _FileManagerScreenState();
}

class _FileManagerScreenState extends State<FileManagerScreen> {
  List<Map<String, dynamic>> _folders = [];
  List<Map<String, dynamic>> _files = [];
  List<Map<String, dynamic>> _batches = [];
  List<Map<String, dynamic>> _curricula = [];
  String? _currentFolderId;
  late String _scope;
  String _search = '';
  String _sort = 'name';
  String? _error;
  String? _batchLoadError;
  String? _curriculumLoadError;
  bool _isLoading = true;
  bool _isRefreshing = false;
  bool _isUploading = false;
  bool _isCreatingFolder = false;
  bool _isDeletingFolder = false;

  bool get _canManageFiles => [
    'SUPER_ADMIN',
    'INSTITUTE_ADMIN',
    'BRANCH_ADMIN',
    'TEACHER',
    'STUDENT',
  ].contains(widget.role);

  bool get _canCreateBatchFolders =>
      ['SUPER_ADMIN', 'BRANCH_ADMIN', 'TEACHER'].contains(widget.role);

  bool get _canDeleteFiles => widget.role != 'STUDENT';

  bool _canDeleteFolder(Map<String, dynamic> folder) =>
      _canDeleteFiles &&
      (widget.role == 'SUPER_ADMIN' ||
          (widget.role != 'PARENT' && folder['ownerUserId'] == widget.userId));

  @override
  void initState() {
    super.initState();
    _scope = widget.role == 'SUPER_ADMIN'
        ? 'all'
        : widget.role == 'STUDENT'
        ? 'shared'
        : 'mine';
    _refresh();
  }

  List<Map<String, dynamic>> _asMapList(Object? value) {
    if (value is! List) return [];
    return value
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();
  }

  Future<void> _refreshClassOptions() async {
    if (!_canCreateBatchFolders) return;

    try {
      final batches = _asMapList(await HighStudyApiService.get('batches'));
      if (!mounted) return;
      setState(() {
        _batches = batches;
        _batchLoadError = null;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _batches = [];
        _batchLoadError = error.toString();
      });
    }

    try {
      final curricula =
          _asMapList(await HighStudyApiService.get('courses'))
              .where(
                (course) => course['id'] is String && course['name'] is String,
              )
              .toList()
            ..sort(
              (left, right) => (left['name'] as String).toLowerCase().compareTo(
                (right['name'] as String).toLowerCase(),
              ),
            );
      if (!mounted) return;
      setState(() {
        _curricula = curricula;
        _curriculumLoadError = null;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _curricula = [];
        _curriculumLoadError = error.toString();
      });
    }
  }

  Future<void> _refresh({bool quiet = false}) async {
    if (quiet) {
      setState(() => _isRefreshing = true);
    } else {
      setState(() {
        _isLoading = true;
        _error = null;
      });
    }

    try {
      final values = await Future.wait<Object?>([
        HighStudyApiService.get(
          _scope == 'trash' ? 'files/folders?scope=trash' : 'files/folders',
        ),
        HighStudyApiService.get(
          _scope == 'trash' ? 'files?scope=trash' : 'files',
        ),
      ]);
      await _refreshClassOptions();
      if (!mounted) return;
      setState(() {
        _folders = _asMapList(values[0]);
        _files = _asMapList(values[1]);
        _error = null;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = error.toString());
    } finally {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _isRefreshing = false;
        });
      }
    }
  }

  List<Map<String, dynamic>> get _path {
    final result = <Map<String, dynamic>>[];
    var folder = _folders
        .where((item) => item['id'] == _currentFolderId)
        .firstOrNull;
    final seen = <String>{};
    while (folder != null &&
        folder['id'] is String &&
        seen.add(folder['id'] as String)) {
      result.insert(0, folder);
      final parentId = folder['parentFolderId'];
      folder = _folders.where((item) => item['id'] == parentId).firstOrNull;
    }
    return result;
  }

  List<Map<String, dynamic>> get _visibleFolders {
    if (_scope == 'trash') {
      var trash = _folders
          .where((folder) => folder['deletedAt'] != null)
          .toList();
      if (_search.trim().isNotEmpty) {
        trash = trash
            .where(
              (folder) => '${folder['name']}'.toLowerCase().contains(
                _search.trim().toLowerCase(),
              ),
            )
            .toList();
      }
      trash.sort(
        (left, right) => '${left['name']}'.toLowerCase().compareTo(
          '${right['name']}'.toLowerCase(),
        ),
      );
      return trash;
    }
    var result = _folders
        .where((folder) => folder['parentFolderId'] == _currentFolderId)
        .toList();
    if (_currentFolderId == null && _scope == 'mine') {
      result = result
          .where((folder) => folder['ownerUserId'] == widget.userId)
          .toList();
    }
    if (_currentFolderId == null && _scope == 'shared') {
      result = result
          .where((folder) => folder['ownerUserId'] != widget.userId)
          .toList();
    }
    if (_scope == 'recent') result = [];
    if (_search.trim().isNotEmpty) {
      result = result
          .where(
            (folder) => '${folder['name']}'.toLowerCase().contains(
              _search.trim().toLowerCase(),
            ),
          )
          .toList();
    }
    result.sort((left, right) {
      if (_sort == 'modified') {
        return _date(right['updatedAt']).compareTo(_date(left['updatedAt']));
      }
      return '${left['name']}'.toLowerCase().compareTo(
        '${right['name']}'.toLowerCase(),
      );
    });
    return result;
  }

  List<Map<String, dynamic>> get _visibleFiles {
    if (_scope == 'trash') {
      var trash = _files.where((file) => file['deletedAt'] != null).toList();
      if (_search.trim().isNotEmpty) {
        trash = trash
            .where(
              (file) => '${file['originalFileName']}'.toLowerCase().contains(
                _search.trim().toLowerCase(),
              ),
            )
            .toList();
      }
      trash.sort(
        (left, right) => '${left['originalFileName']}'.toLowerCase().compareTo(
          '${right['originalFileName']}'.toLowerCase(),
        ),
      );
      return trash;
    }
    var result = _scope == 'recent'
        ? [..._files]
        : _files.where((file) => file['folderId'] == _currentFolderId).toList();
    if (_currentFolderId == null && _scope == 'mine') {
      result = result
          .where((file) => file['ownerUserId'] == widget.userId)
          .toList();
    }
    if (_currentFolderId == null && _scope == 'shared') {
      result = result
          .where((file) => file['ownerUserId'] != widget.userId)
          .toList();
    }
    if (_search.trim().isNotEmpty) {
      result = result
          .where(
            (file) => '${file['originalFileName']}'.toLowerCase().contains(
              _search.trim().toLowerCase(),
            ),
          )
          .toList();
    }
    result.sort((left, right) {
      if (_sort == 'size') {
        return _number(
          right['fileSizeBytes'],
        ).compareTo(_number(left['fileSizeBytes']));
      }
      if (_sort == 'modified') {
        return _date(right['updatedAt']).compareTo(_date(left['updatedAt']));
      }
      return '${left['originalFileName']}'.toLowerCase().compareTo(
        '${right['originalFileName']}'.toLowerCase(),
      );
    });
    return result;
  }

  DateTime _date(Object? value) =>
      DateTime.tryParse(value?.toString() ?? '') ??
      DateTime.fromMillisecondsSinceEpoch(0);

  double _number(Object? value) =>
      value is num ? value.toDouble() : double.tryParse('$value') ?? 0;

  String _dateLabel(Object? value) {
    final date = DateTime.tryParse(value?.toString() ?? '');
    return date == null ? 'Date unavailable' : DateFormat.yMMMd().format(date);
  }

  String _sizeLabel(Object? value) {
    final bytes = _number(value);
    if (bytes < 1024) return '${bytes.toStringAsFixed(0)} B';
    if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
    if (bytes < 1024 * 1024 * 1024)
      return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
  }

  String get _scopeTitle => switch (_scope) {
    'all' => 'All Files',
    'shared' => 'Shared with Me',
    'recent' => 'Recent Files',
    'trash' => 'Trash',
    _ => 'My Files',
  };

  Future<void> _showActions() async {
    if (!_canManageFiles) return;
    await _refreshClassOptions();
    if (!mounted) return;
    final canUploadToClass = _canCreateBatchFolders && _curricula.isNotEmpty;
    final canUploadToBatch = _canCreateBatchFolders && _batches.isNotEmpty;
    final action = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Wrap(
          children: [
            ListTile(
              leading: const Icon(Icons.create_new_folder_outlined),
              title: const Text('Create folder'),
              onTap: () => Navigator.pop(context, 'folder'),
            ),
            ListTile(
              leading: const Icon(Icons.upload_file_outlined),
              title: const Text('Upload file'),
              onTap: () => Navigator.pop(context, 'upload'),
            ),
            if (canUploadToBatch)
              ListTile(
                leading: const Icon(Icons.folder_shared_outlined),
                title: const Text('Upload to batch folder'),
                onTap: () => Navigator.pop(context, 'batch'),
              ),
            if (canUploadToClass)
              ListTile(
                leading: const Icon(Icons.school_outlined),
                title: const Text('Upload by class'),
                onTap: () => Navigator.pop(context, 'class'),
              ),
          ],
        ),
      ),
    );
    if (!mounted) return;
    if (action == 'folder') await _createFolder();
    if (action == 'upload') await _uploadFile();
    if (action == 'batch') await _uploadToBatch();
    if (action == 'class') await _uploadToClass();
  }

  Future<void> _uploadToBatch() async {
    if (!_canCreateBatchFolders || _batches.isEmpty) return;

    String? selectedBatchId;
    final batchId = await showDialog<String>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Upload to batch folder'),
          content: DropdownButtonFormField<String>(
            initialValue: selectedBatchId,
            decoration: const InputDecoration(labelText: 'Batch'),
            items: _batches
                .map((batch) {
                  final id = batch['id']?.toString();
                  final name =
                      batch['name']?.toString() ??
                      batch['batchName']?.toString() ??
                      'Batch';
                  return DropdownMenuItem<String>(
                    value: id,
                    child: Text(name, overflow: TextOverflow.ellipsis),
                  );
                })
                .where((item) => item.value != null && item.value!.isNotEmpty)
                .toList(),
            onChanged: (value) => setDialogState(() => selectedBatchId = value),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: selectedBatchId == null
                  ? null
                  : () => Navigator.pop(dialogContext, selectedBatchId),
              child: const Text('Choose batch'),
            ),
          ],
        ),
      ),
    );
    if (batchId == null) return;

    final file = await _chooseFile();
    if (file == null) return;

    setState(() {
      _isCreatingFolder = true;
      _error = null;
    });
    try {
      await _refresh(quiet: true);
      if (_error != null) {
        throw HighStudyApiException(
          'Could not refresh the folder list: $_error',
        );
      }

      var folder = _folders.where((item) {
        final sharedBatchIds = item['sharedBatchIds'];
        return item['parentFolderId'] == null &&
            sharedBatchIds is List &&
            sharedBatchIds.contains(batchId);
      }).firstOrNull;

      if (folder == null) {
        final batch = _batches
            .where((item) => item['id'] == batchId)
            .firstOrNull;
        final batchName =
            batch?['name']?.toString() ??
            batch?['batchName']?.toString() ??
            'Batch';
        final proposedFolderName = '$batchName Files';
        final created = await HighStudyApiService.post('files/folders', {
          'name': proposedFolderName.length > 120
              ? proposedFolderName.substring(0, 120)
              : proposedFolderName,
          'batchId': batchId,
        });
        folder = created is Map ? Map<String, dynamic>.from(created) : null;
        if (folder == null || folder['id'] is! String) {
          throw const HighStudyApiException(
            'The batch folder was not available. Refresh and try again.',
          );
        }
        await _refresh(quiet: true);
      }

      await _uploadPickedFile(file, folder['id'] as String);
    } catch (error) {
      if (mounted) _showMessage('Could not prepare the batch folder: $error');
    } finally {
      if (mounted) setState(() => _isCreatingFolder = false);
    }
  }

  Future<void> _uploadToClass() async {
    if (!_canCreateBatchFolders) return;
    final curricula = <String, String>{};
    for (final curriculum in _curricula) {
      final courseId = curriculum['id'] as String;
      final courseName = curriculum['name'] as String;
      if (courseId.isNotEmpty && courseName.isNotEmpty) {
        curricula[courseId] = courseName;
      }
    }
    if (curricula.isEmpty) {
      if (_curriculumLoadError != null) {
        _showMessage('Could not load curricula: $_curriculumLoadError');
      }
      return;
    }

    String? selectedCourseId;
    final courseId = await showDialog<String>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Upload by class'),
          content: DropdownButtonFormField<String>(
            initialValue: selectedCourseId,
            decoration: const InputDecoration(labelText: 'Curriculum'),
            items: curricula.entries
                .map(
                  (curriculum) => DropdownMenuItem(
                    value: curriculum.key,
                    child: Text(
                      curriculum.value,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                )
                .toList(),
            onChanged: (value) =>
                setDialogState(() => selectedCourseId = value),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: selectedCourseId == null
                  ? null
                  : () => Navigator.pop(dialogContext, selectedCourseId),
              child: const Text('Choose curriculum'),
            ),
          ],
        ),
      ),
    );
    if (courseId == null) return;
    final file = await _chooseFile();
    if (file == null) return;

    setState(() {
      _isCreatingFolder = true;
      _error = null;
    });
    try {
      var folder = _folders.where((item) {
        final sharedCourseIds = item['sharedCourseIds'];
        return item['parentFolderId'] == null &&
            sharedCourseIds is List &&
            sharedCourseIds.contains(courseId);
      }).firstOrNull;

      if (folder == null) {
        final courseName = curricula[courseId];
        if (courseName == null) {
          throw const HighStudyApiException(
            'The selected curriculum is no longer available.',
          );
        }
        final proposedFolderName = '$courseName Resources';
        await HighStudyApiService.post('files/folders', {
          'name': proposedFolderName.length > 120
              ? proposedFolderName.substring(0, 120)
              : proposedFolderName,
          'courseId': courseId,
        });
        await _refresh(quiet: true);
        folder = _folders.where((item) {
          final sharedCourseIds = item['sharedCourseIds'];
          return item['parentFolderId'] == null &&
              sharedCourseIds is List &&
              sharedCourseIds.contains(courseId);
        }).firstOrNull;
      }

      if (folder == null || folder['id'] is! String) {
        throw const HighStudyApiException(
          'The curriculum folder was not available. Refresh and try again.',
        );
      }
      await _uploadPickedFile(file, folder['id'] as String);
    } catch (error) {
      if (mounted) _showMessage('Could not prepare the class folder: $error');
    } finally {
      if (mounted) setState(() => _isCreatingFolder = false);
    }
  }

  Future<void> _createFolder() async {
    if (!_canManageFiles) return;
    final nameController = TextEditingController();
    String? selectedBatchId;
    final canShareBatch =
        _currentFolderId == null &&
        _canCreateBatchFolders &&
        _batches.isNotEmpty;
    final formKey = GlobalKey<FormState>();
    final values = await showDialog<Map<String, String?>>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Create folder'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  controller: nameController,
                  autofocus: true,
                  maxLength: 120,
                  decoration: const InputDecoration(labelText: 'Folder name'),
                  validator: (value) => value == null || value.trim().isEmpty
                      ? 'Enter a folder name.'
                      : null,
                ),
                if (canShareBatch)
                  DropdownButtonFormField<String?>(
                    initialValue: selectedBatchId,
                    decoration: const InputDecoration(
                      labelText: 'Batch sharing (optional)',
                    ),
                    items: [
                      const DropdownMenuItem<String?>(
                        value: null,
                        child: Text('Private folder'),
                      ),
                      ..._batches
                          .map((batch) {
                            final id = batch['id']?.toString();
                            final name =
                                batch['name']?.toString() ??
                                batch['batchName']?.toString() ??
                                'Batch';
                            return DropdownMenuItem<String?>(
                              value: id,
                              child: Text(
                                name,
                                overflow: TextOverflow.ellipsis,
                              ),
                            );
                          })
                          .where((item) => item.value != null),
                    ],
                    onChanged: (value) =>
                        setDialogState(() => selectedBatchId = value),
                  ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (!formKey.currentState!.validate()) return;
                Navigator.pop(dialogContext, {
                  'name': nameController.text.trim(),
                  'batchId': selectedBatchId,
                });
              },
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );
    nameController.dispose();
    if (values == null) return;

    setState(() {
      _isCreatingFolder = true;
      _error = null;
    });
    try {
      await HighStudyApiService.post('files/folders', {
        'name': values['name'],
        if (_currentFolderId != null) 'parentFolderId': _currentFolderId,
        if (values['batchId'] != null) 'batchId': values['batchId'],
      });
      await _refresh(quiet: true);
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('Folder created.')));
      }
    } catch (error) {
      if (mounted) _showMessage('Could not create the folder: $error');
    } finally {
      if (mounted) setState(() => _isCreatingFolder = false);
    }
  }

  Future<void> _uploadFile({String? targetFolderId}) async {
    if (!_canManageFiles) return;
    final file = await _chooseFile();
    if (file == null) return;
    await _uploadPickedFile(file, targetFolderId ?? _currentFolderId);
  }

  Future<PlatformFile?> _chooseFile() async {
    PlatformFile? file;
    try {
      file = await FilePicker.pickFile(dialogTitle: 'Choose a file to upload');
    } catch (error) {
      if (mounted) _showMessage('Could not open the file picker: $error');
    }
    return file;
  }

  Future<void> _uploadPickedFile(
    PlatformFile file,
    String? targetFolderId,
  ) async {
    if (!_canManageFiles) return;
    setState(() {
      _isUploading = true;
      _error = null;
    });
    try {
      final fileSize = await file.length();
      if (fileSize <= 0) {
        throw const HighStudyApiException('The selected file is empty.');
      }
      await HighStudyApiService.uploadSharedFile(
        file.readAsByteStream(),
        fileSize,
        file.name,
        folderId: targetFolderId,
        mimeType: _mimeType(file.name),
      );
      await _refresh(quiet: true);
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('${file.name} uploaded.')));
      }
    } catch (error) {
      if (mounted) _showMessage('Could not upload this file: $error');
    } finally {
      if (mounted) setState(() => _isUploading = false);
    }
  }

  Future<void> _deleteFile(Map<String, dynamic> file) async {
    final fileId = file['id'];
    if (fileId is! String) return;
    final fileName = file['originalFileName']?.toString() ?? 'this file';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Move to Trash?'),
        content: Text('Move "$fileName" to Trash?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Move'),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true) return;
    try {
      await HighStudyApiService.delete('files/${Uri.encodeComponent(fileId)}');
      _showMessage('"$fileName" moved to Trash.');
      await _refresh(quiet: true);
    } catch (error) {
      _showMessage('Could not delete this file: $error');
    }
  }

  Future<void> _restoreFile(Map<String, dynamic> file) async {
    final fileId = file['id'];
    if (fileId is! String) return;
    try {
      await HighStudyApiService.postJson(
        'files/${Uri.encodeComponent(fileId)}/restore',
        const <String, dynamic>{},
      );
      _showMessage('File restored.');
      await _refresh(quiet: true);
    } catch (error) {
      _showMessage('Could not restore this file: $error');
    }
  }

  Future<void> _restoreFolder(Map<String, dynamic> folder) async {
    final folderId = folder['id'];
    if (folderId is! String) return;
    try {
      await HighStudyApiService.postJson(
        'files/folders/${Uri.encodeComponent(folderId)}/restore',
        const <String, dynamic>{},
      );
      _showMessage('Folder restored.');
      await _refresh(quiet: true);
    } catch (error) {
      _showMessage('Could not restore this folder: $error');
    }
  }

  Future<void> _deleteFolder(Map<String, dynamic> folder) async {
    if (!_canDeleteFolder(folder) || _isDeletingFolder) return;
    final folderId = folder['id'];
    if (folderId is! String) return;
    final folderName = folder['name']?.toString() ?? 'this folder';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Delete folder?'),
        content: Text(
          'Delete "$folderName" and everything inside it? Files will be removed from the file manager, but their stored data will be retained.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true) return;

    setState(() => _isDeletingFolder = true);
    try {
      await HighStudyApiService.delete(
        'files/folders/${Uri.encodeComponent(folderId)}',
      );
      if (!mounted) return;
      _showMessage('"$folderName" and its contents were deleted.');
      await _refresh(quiet: true);
    } catch (error) {
      if (mounted) _showMessage('Could not delete this folder: $error');
    } finally {
      if (mounted) setState(() => _isDeletingFolder = false);
    }
  }

  String _mimeType(String fileName) {
    final extension = fileName.split('.').last.toLowerCase();
    return switch (extension) {
      'pdf' => 'application/pdf',
      'doc' => 'application/msword',
      'docx' =>
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'xls' => 'application/vnd.ms-excel',
      'xlsx' =>
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'ppt' => 'application/vnd.ms-powerpoint',
      'pptx' =>
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'jpg' || 'jpeg' => 'image/jpeg',
      'png' => 'image/png',
      'gif' => 'image/gif',
      'mp4' => 'video/mp4',
      'mp3' => 'audio/mpeg',
      'zip' => 'application/zip',
      _ => 'application/octet-stream',
    };
  }

  Future<void> _downloadFile(Map<String, dynamic> file) async {
    try {
      final uri = await _getFileDownloadUri(file);
      if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
        throw const HighStudyApiException('Could not open the file download.');
      }
    } catch (error) {
      if (mounted) _showMessage('Could not download this file: $error');
    }
  }

  Future<void> _openPdfFile(Map<String, dynamic> file) async {
    try {
      final uri = await _getFileDownloadUri(file);
      if (!mounted) return;
      await Navigator.of(context).push<void>(
        MaterialPageRoute<void>(
          builder: (_) => PdfViewerScreen(
            uri: uri,
            title: '${file['originalFileName'] ?? 'PDF document'}',
          ),
        ),
      );
    } catch (error) {
      if (mounted) _showMessage('Could not open this PDF: $error');
    }
  }

  Future<Uri> _getFileDownloadUri(Map<String, dynamic> file) async {
    final fileId = file['id'];
    if (fileId is! String || fileId.isEmpty) {
      throw const HighStudyApiException('This file has no valid ID.');
    }
    final response = await HighStudyApiService.getSharedFileDownloadInfo(
      fileId,
    );
    final value = response['url'];
    final uri = value is String ? Uri.tryParse(value) : null;
    if (uri == null || !uri.hasScheme) {
      throw const HighStudyApiException(
        'The server returned an invalid download link.',
      );
    }
    return uri;
  }

  bool _isPdfFile(Map<String, dynamic> file) {
    final mimeType = '${file['mimeType']}'.toLowerCase();
    final fileName = '${file['originalFileName']}'.toLowerCase();
    return mimeType == 'application/pdf' || fileName.endsWith('.pdf');
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  IconData _fileIcon(Map<String, dynamic> file) {
    final mime = '${file['mimeType']}'.toLowerCase();
    final extension = '${file['originalFileName']}'
        .split('.')
        .last
        .toLowerCase();
    if (mime == 'application/pdf' ||
        ['doc', 'docx', 'txt'].contains(extension)) {
      return Icons.picture_as_pdf_outlined;
    }
    if (['xls', 'xlsx', 'csv'].contains(extension))
      return Icons.table_chart_outlined;
    if (['ppt', 'pptx'].contains(extension)) return Icons.slideshow_outlined;
    if (mime.startsWith('image/')) return Icons.image_outlined;
    if (mime.startsWith('video/')) return Icons.movie_outlined;
    if (mime.startsWith('audio/')) return Icons.audiotrack_outlined;
    if (['zip', 'rar', '7z', 'tar', 'gz'].contains(extension)) {
      return Icons.archive_outlined;
    }
    return Icons.insert_drive_file_outlined;
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final folders = _visibleFolders;
    final files = _visibleFiles;
    final hasItems = folders.isNotEmpty || files.isNotEmpty;

    return Scaffold(
      floatingActionButton: _canManageFiles
          ? FloatingActionButton.extended(
              onPressed: _isUploading || _isCreatingFolder
                  ? null
                  : _showActions,
              icon: _isUploading || _isCreatingFolder
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.add_rounded),
              label: Text(_isUploading ? 'Uploading' : 'New'),
            )
          : null,
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Row(
                children: [
                  if (_currentFolderId != null)
                    IconButton(
                      tooltip: 'Go back',
                      onPressed: () {
                        final parentId = _path.length > 1
                            ? _path[_path.length - 2]['id'] as String?
                            : null;
                        setState(() => _currentFolderId = parentId);
                      },
                      icon: const Icon(Icons.arrow_back_rounded),
                    ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _currentFolderId == null
                              ? _scopeTitle
                              : '${_path.lastOrNull?['name'] ?? 'Folder'}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          _currentFolderId == null
                              ? 'Learning Space files'
                              : 'Shared file folder',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'Refresh files',
                    onPressed: _isRefreshing
                        ? null
                        : () => _refresh(quiet: true),
                    icon: _isRefreshing
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.refresh_rounded),
                  ),
                ],
              ),
            ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Row(
                children: [
                  for (final item in [
                    if (widget.role == 'SUPER_ADMIN') ('all', 'All Files'),
                    ('mine', 'My Files'),
                    ('shared', 'Shared with Me'),
                    ('recent', 'Recent Files'),
                    if (widget.role != 'STUDENT') ('trash', 'Trash'),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(item.$2),
                        selected: _scope == item.$1,
                        onSelected: (_) => setState(() {
                          _scope = item.$1;
                          _currentFolderId = null;
                          if (item.$1 == 'recent') _sort = 'modified';
                        }),
                      ),
                    ),
                ],
              ),
            ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              child: Row(
                children: [
                  TextButton(
                    onPressed: () => setState(() => _currentFolderId = null),
                    child: Text(_scopeTitle),
                  ),
                  for (var index = 0; index < _path.length; index++) ...[
                    const Icon(Icons.chevron_right_rounded, size: 18),
                    TextButton(
                      onPressed: () => setState(
                        () => _currentFolderId = _path[index]['id'] as String,
                      ),
                      child: Text(
                        '${_path[index]['name']}',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      onChanged: (value) => setState(() => _search = value),
                      decoration: const InputDecoration(
                        prefixIcon: Icon(Icons.search_rounded),
                        hintText: 'Search files and folders',
                        isDense: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  DropdownButton<String>(
                    value: _sort,
                    underline: const SizedBox.shrink(),
                    items: const [
                      DropdownMenuItem(value: 'name', child: Text('Name')),
                      DropdownMenuItem(
                        value: 'modified',
                        child: Text('Modified'),
                      ),
                      DropdownMenuItem(value: 'size', child: Text('Size')),
                    ],
                    onChanged: (value) {
                      if (value != null) setState(() => _sort = value);
                    },
                  ),
                ],
              ),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 8,
                ),
                child: Material(
                  color: theme.colorScheme.errorContainer,
                  borderRadius: BorderRadius.circular(12),
                  child: ListTile(
                    leading: Icon(
                      Icons.error_outline,
                      color: theme.colorScheme.error,
                    ),
                    title: Text(
                      'Could not load files',
                      style: TextStyle(
                        color: theme.colorScheme.onErrorContainer,
                      ),
                    ),
                    subtitle: Text(
                      _error!,
                      style: TextStyle(
                        color: theme.colorScheme.onErrorContainer,
                      ),
                    ),
                    trailing: IconButton(
                      tooltip: 'Retry',
                      onPressed: () => _refresh(),
                      icon: const Icon(Icons.refresh_rounded),
                    ),
                  ),
                ),
              ),
            if (_batchLoadError != null)
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 4,
                ),
                child: Text(
                  'Batch folder options could not be loaded: $_batchLoadError',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.error,
                  ),
                ),
              ),
            if (_curriculumLoadError != null)
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 4,
                ),
                child: Text(
                  'Curricula could not be loaded: $_curriculumLoadError',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.error,
                  ),
                ),
              ),
            Expanded(
              child: _isLoading
                  ? const Center(child: CircularProgressIndicator())
                  : RefreshIndicator(
                      onRefresh: () => _refresh(quiet: true),
                      child: _error != null
                          ? ListView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              children: const [
                                SizedBox(height: 100),
                                Icon(Icons.cloud_off_outlined, size: 44),
                                SizedBox(height: 12),
                                Center(
                                  child: Text(
                                    'Files are unavailable right now',
                                  ),
                                ),
                              ],
                            )
                          : !hasItems
                          ? ListView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              children: const [
                                SizedBox(height: 100),
                                Icon(Icons.folder_open_outlined, size: 48),
                                SizedBox(height: 12),
                                Center(child: Text('This folder is empty')),
                                SizedBox(height: 6),
                                Center(
                                  child: Text(
                                    'Create a folder or upload a file.',
                                  ),
                                ),
                              ],
                            )
                          : ListView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.fromLTRB(12, 4, 12, 96),
                              children: [
                                for (final folder in folders)
                                  Card(
                                    child: ListTile(
                                      leading: Icon(
                                        Icons.folder_rounded,
                                        color: theme.colorScheme.primary,
                                        size: 32,
                                      ),
                                      title: Text(
                                        '${folder['name']}',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      subtitle: Text(
                                        'Folder · ${_dateLabel(folder['updatedAt'])}',
                                      ),
                                      trailing: PopupMenuButton<String>(
                                        onSelected: (action) {
                                          if (action == 'open') {
                                            setState(
                                              () => _currentFolderId =
                                                  folder['id'] as String,
                                            );
                                          } else if (action == 'delete') {
                                            _deleteFolder(folder);
                                          } else if (action == 'restore') {
                                            _restoreFolder(folder);
                                          }
                                        },
                                        itemBuilder: (context) => [
                                          if (_scope != 'trash')
                                            const PopupMenuItem(
                                              value: 'open',
                                              child: Text('Open folder'),
                                            ),
                                          if (_scope == 'trash')
                                            const PopupMenuItem(
                                              value: 'restore',
                                              child: Text('Restore folder'),
                                            )
                                          else if (_canDeleteFolder(folder))
                                            PopupMenuItem(
                                              value: 'delete',
                                              enabled: !_isDeletingFolder,
                                              child: const Text(
                                                'Delete folder',
                                              ),
                                            ),
                                        ],
                                      ),
                                      onTap: () => setState(
                                        () => _currentFolderId =
                                            folder['id'] as String,
                                      ),
                                    ),
                                  ),
                                for (final file in files)
                                  Card(
                                    child: ListTile(
                                      leading: Icon(
                                        _fileIcon(file),
                                        color: theme.colorScheme.primary,
                                        size: 28,
                                      ),
                                      title: Text(
                                        '${file['originalFileName']}',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      subtitle: Text(
                                        '${_sizeLabel(file['fileSizeBytes'])} · ${_dateLabel(file['updatedAt'])}',
                                      ),
                                      trailing: PopupMenuButton<String>(
                                        tooltip: 'File actions',
                                        onSelected: (action) {
                                          if (action == 'open-pdf') {
                                            _openPdfFile(file);
                                          } else if (action == 'download') {
                                            _downloadFile(file);
                                          } else if (action == 'delete') {
                                            _deleteFile(file);
                                          } else if (action == 'restore') {
                                            _restoreFile(file);
                                          }
                                        },
                                        itemBuilder: (context) => [
                                          if (_scope != 'trash')
                                            if (_isPdfFile(file))
                                              const PopupMenuItem(
                                                value: 'open-pdf',
                                                child: Text('Open PDF'),
                                              ),
                                          if (_scope != 'trash')
                                            const PopupMenuItem(
                                              value: 'download',
                                              child: Text('Download'),
                                            ),
                                          if (_scope == 'trash')
                                            const PopupMenuItem(
                                              value: 'restore',
                                              child: Text('Restore'),
                                            )
                                          else if (_canDeleteFiles)
                                            const PopupMenuItem(
                                              value: 'delete',
                                              child: Text('Move to Trash'),
                                            ),
                                        ],
                                      ),
                                      onTap: () {
                                        if (_scope == 'trash') return;
                                        if (_isPdfFile(file)) {
                                          _openPdfFile(file);
                                        } else {
                                          _downloadFile(file);
                                        }
                                      },
                                    ),
                                  ),
                              ],
                            ),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
