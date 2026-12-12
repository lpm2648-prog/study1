import 'dart:async';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../services/api_service.dart';
import '../services/fee_pdf_service.dart';
import '../services/question_pdf_service.dart';
import '../widgets/learning_space_components.dart';
import 'file_manager_screen.dart';
import 'pdf_viewer_screen.dart';
import 'support_center_screen.dart';

class MobileWorkspaceScreen extends StatefulWidget {
  const MobileWorkspaceScreen({
    required this.account,
    required this.onSignOut,
    required this.onToggleTheme,
    super.key,
  });

  final Map<String, dynamic> account;
  final Future<void> Function() onSignOut;
  final VoidCallback onToggleTheme;

  @override
  State<MobileWorkspaceScreen> createState() => _MobileWorkspaceScreenState();
}

class _MobileWorkspaceScreenState extends State<MobileWorkspaceScreen> {
  static const _dataPaths = <String, String>{
    'branches': 'branches',
    'courses': 'courses',
    'batches': 'batches',
    'students': 'students',
    'deletedStudents': 'admin/deleted-students',
    'teachers': 'teachers',
    'attendance': 'attendance',
    'materials': 'materials/shared',
    'sharedFiles': 'files',
    'sharedFolders': 'files/folders',
    'assignments': 'assignments',
    'submissions': 'submissions',
    'exams': 'exams',
    'attempts': 'exams/attempts',
    'fees': 'fees',
    'announcements': 'announcements',
    'audit': 'audit-logs',
    'timetable': 'timetable',
    'questionTeachers': 'qa/teachers',
    'questions': 'qa/questions',
  };

  late final Map<String, dynamic> _user = _asMap(widget.account['user']);
  late final String _role = _user['role'] as String? ?? 'STUDENT';
  Map<String, List<Map<String, dynamic>>> _data = {};
  Map<String, String> _loadErrors = {};
  bool _isLoading = true;
  bool _isRefreshing = false;
  String _searchQuery = '';

  List<_WorkspaceTab> get _tabs => _tabsForRole(_role);
  List<_WorkspaceTab> get _primaryTabs => _primaryTabsForRole(_role);

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  Future<void> _createAnnouncement() async {
    await _showForm(
      'Publish institutional notice',
      [
        const _FormField('title', 'Notice title'),
        const _FormField('content', 'Notice details'),
        const _FormField(
          'priority',
          'Priority (NORMAL, HIGH, URGENT)',
          initial: 'NORMAL',
        ),
      ],
      (values) => HighStudyApiService.post('announcements', {
        ...values,
        'targetRoles': ['ALL'],
        'senderName': _user['name'] ?? 'Administration',
        'senderRole': _role,
      }),
    );
  }

  bool _canDeleteRecord(String key) {
    if (['SUPER_ADMIN', 'INSTITUTE_ADMIN'].contains(_role) &&
        ['branches', 'students', 'teachers'].contains(key)) {
      return true;
    }
    if (_role == 'BRANCH_ADMIN' && key == 'students') return true;
    return _role == 'TEACHER' && key == 'materials';
  }

  Future<void> _deleteRecord(String key, Map<String, dynamic> record) async {
    final id = record['id'];
    if (id is! String || id.isEmpty) {
      _showMessage('This record cannot be deleted because it has no ID.');
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(
          key == 'students'
              ? 'Move student to Deleted Students?'
              : 'Delete ${_sectionName(key).toLowerCase()}?',
        ),
        content: Text(
          key == 'students'
              ? 'Move "${_recordTitle(key, record)}" out of the active student list? You can restore this student later.'
              : 'Delete "${_recordTitle(key, record)}" permanently?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
            onPressed: () => Navigator.pop(context, true),
            child: Text(
              key == 'students' ? 'Move to Deleted Students' : 'Delete',
            ),
          ),
        ],
      ),
    );
    if (confirmed != true) return;

    final endpoint = switch (key) {
      'branches' => 'branches/${Uri.encodeComponent(id)}',
      'students' => 'admin/students/${Uri.encodeComponent(id)}',
      'teachers' => 'admin/teachers/${Uri.encodeComponent(id)}',
      'materials' => 'materials/shared/${Uri.encodeComponent(id)}',
      _ => null,
    };
    if (endpoint == null) return;
    try {
      await HighStudyApiService.delete(endpoint);
      await _refresh();

      if (!mounted) return;

      if (key == 'students') {
        final refreshError = _loadErrors['students'];

        if (refreshError != null) {
          _showMessage(
            'Student archive request completed, but the active student list could not be refreshed: $refreshError',
          );
          return;
        }

        final stillActive = (_data['students'] ?? []).any(
          (student) => student['id'] == id,
        );

        if (stillActive) {
          _showMessage(
            'The student is still appearing in the active list. Please check the archive operation and refresh again.',
          );
          return;
        }
      }

      _showMessage(
        key == 'students'
            ? 'Student moved to Deleted Students.'
            : 'Record deleted.',
      );
    } catch (error) {
      _showMessage('Could not delete the record: $error');
    }
  }

  Future<void> _restoreStudent(Map<String, dynamic> student) async {
    final id = student['id'];
    if (id is! String || id.isEmpty) {
      _showMessage(
        'This student cannot be restored because the record has no ID.',
      );
      return;
    }
    try {
      await HighStudyApiService.patch(
        'admin/students/${Uri.encodeComponent(id)}/restore',
        {},
      );
      await _refresh();
      _showMessage('Student restored to the active student list.');
    } catch (error) {
      _showMessage('Could not restore the student: $error');
    }
  }

  Future<void> _permanentlyDeleteStudent(Map<String, dynamic> student) async {
    final id = student['id'];
    if (id is! String || id.isEmpty) {
      _showMessage(
        'This student cannot be removed because the record has no ID.',
      );
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Permanently remove student access?'),
        content: Text(
          'Permanently remove the app account and student profile for '
          '"${_recordTitle('deletedStudents', student)}"? '
          'This cannot be undone. Historical fee, attendance, and exam records will be retained.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Permanently remove'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;

    try {
      await HighStudyApiService.delete(
        'admin/students/${Uri.encodeComponent(id)}/permanent',
      );
      await _refresh();
      _showMessage('Student app account and profile permanently removed.');
    } catch (error) {
      _showMessage('Could not permanently remove the student: $error');
    }
  }

  Future<void> _updateStudentFees(Map<String, dynamic> student) async {
    final totalFee = _number(student['totalFee']);
    await _showForm(
      'Update student fee statement',
      [
        _FormField(
          'totalFee',
          'Total fee',
          number: true,
          initial: totalFee == 0 ? '' : totalFee.toStringAsFixed(0),
        ),
        const _FormField('componentLabel', 'Fee component', initial: 'Tuition'),
        _FormField(
          'componentAmount',
          'Component amount (must equal total fee)',
          number: true,
          initial: totalFee == 0 ? '' : totalFee.toStringAsFixed(0),
        ),
      ],
      (values) {
        final total = values['totalFee'];
        final amount = values['componentAmount'];
        if (total != amount) {
          throw const HighStudyApiException(
            'For this update, the fee component amount must match the total.',
          );
        }
        return HighStudyApiService.patch(
          'admin/students/${Uri.encodeComponent(student['id'] as String)}/fees',
          {
            'totalFee': total,
            'feeBreakdown': [
              {'label': values['componentLabel'], 'amount': amount},
            ],
          },
        );
      },
    );
  }

  Future<void> _writeOffStudentBalance(Map<String, dynamic> student) async {
    final id = student['id'];
    if (id is! String || id.isEmpty) return;
    final pendingFee = _number(student['pendingFee']);
    if (pendingFee <= 0) return;

    final reasonController = TextEditingController();
    final reason = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Clear remaining balance?'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Write off ${_currency(pendingFee)} for '
              '${student['fullName'] ?? 'this student'}? Payment receipts will be kept.',
            ),
            const SizedBox(height: 12),
            TextField(
              controller: reasonController,
              minLines: 2,
              maxLines: 4,
              decoration: const InputDecoration(
                labelText: 'Reason for balance adjustment',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () =>
                Navigator.pop(dialogContext, reasonController.text),
            child: const Text('Clear balance'),
          ),
        ],
      ),
    );
    reasonController.dispose();
    if (reason == null) return;
    if (reason.trim().isEmpty) {
      _showMessage('Enter a reason for clearing the balance.');
      return;
    }

    try {
      await HighStudyApiService.post(
        'admin/students/${Uri.encodeComponent(id)}/fees/write-off',
        {'reason': reason.trim()},
      );
      await _refresh();
      _showMessage('Remaining balance cleared. Payment receipts were kept.');
    } catch (error) {
      _showMessage('Could not clear the remaining balance: $error');
    }
  }

  Future<void> _shareFeeStatement(Map<String, dynamic> student) async {
    final id = student['id'];
    if (id is! String || id.isEmpty) return;
    try {
      await HighStudyApiService.patch(
        'admin/students/${Uri.encodeComponent(id)}/fee-statement/share',
        {},
      );
      await _refresh();
      _showMessage('Fee statement shared with the parent.');
    } catch (error) {
      _showMessage('Could not share the fee statement: $error');
    }
  }

  Future<void> _updateCourseFees(Map<String, dynamic> course) async {
    final existingFee = _number(course['totalFee']);
    await _showForm(
      'Update course fee settings',
      [
        _FormField(
          'courseName',
          'Course name',
          initial: course['name']?.toString() ?? '',
        ),
        _FormField(
          'classLevel',
          'Class level (optional)',
          required: false,
          initial: course['classLevel']?.toString() ?? '',
        ),
        const _FormField('componentLabel', 'Fee component', initial: 'Tuition'),
        _FormField(
          'componentAmount',
          'Component amount',
          number: true,
          initial: existingFee == 0 ? '' : existingFee.toStringAsFixed(0),
        ),
      ],
      (values) => HighStudyApiService.patch(
        'admin/courses/${Uri.encodeComponent(course['id'] as String)}/fees',
        {
          'courseName': values['courseName'],
          if (values['classLevel']?.isNotEmpty ?? false)
            'classLevel': values['classLevel'],
          'feeBreakdown': [
            {
              'label': values['componentLabel'],
              'amount': values['componentAmount'],
            },
          ],
        },
      ),
    );
  }

  Future<void> _openSupportCenter() => Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => MobileSupportCenterScreen(user: _user),
    ),
  );

  Future<void> _refresh() async {
    if (mounted) {
      setState(() {
        _isLoading = _data.isEmpty;
        _isRefreshing = _data.isNotEmpty;
        _loadErrors = {};
      });
    }

    final requiredKeys = switch (_role) {
      'SUPER_ADMIN' => {
        'branches',
        'courses',
        'batches',
        'students',
        'deletedStudents',
        'teachers',
        'fees',
        'announcements',
        'audit',
      },
      'INSTITUTE_ADMIN' => {
        'branches',
        'courses',
        'batches',
        'students',
        'deletedStudents',
        'teachers',
        'fees',
        'announcements',
        'audit',
      },
      'BRANCH_ADMIN' => _dataPaths.keys.toSet(),
      'TEACHER' => {
        'batches',
        'students',
        'attendance',
        'materials',
        'assignments',
        'submissions',
        'exams',
        'announcements',
        'questions',
      },
      'STUDENT' => {
        'courses',
        'batches',
        'students',
        'materials',
        'sharedFiles',
        'sharedFolders',
        'assignments',
        'exams',
        'attempts',
        'fees',
        'announcements',
        'timetable',
        'questionTeachers',
        'questions',
      },
      'PARENT' => {
        'courses',
        'students',
        'assignments',
        'exams',
        'attempts',
        'attendance',
        'fees',
        'announcements',
      },
      _ => _dataPaths.keys.toSet(),
    };
    final endpoints = Map.fromEntries(
      _dataPaths.entries.where((entry) => requiredKeys.contains(entry.key)),
    );

    final results = await Future.wait(
      endpoints.entries.map((entry) async {
        try {
          final response = await HighStudyApiService.get(entry.value);

          if (entry.key == 'materials') {
            if (response is! Map) {
              throw const HighStudyApiException(
                'The server returned an invalid materials response.',
              );
            }

            final materials = response['materials'];
            if (materials is! List) {
              throw const HighStudyApiException(
                'The server returned an invalid materials list.',
              );
            }

            return MapEntry<String, Object>(entry.key, materials);
          }

          if (response is! List) {
            throw const HighStudyApiException(
              'The server returned an invalid list.',
            );
          }

          return MapEntry<String, Object>(entry.key, response);
        } catch (error) {
          return MapEntry<String, Object>(entry.key, error);
        }
      }),
    );

    if (!mounted) return;
    final nextData = Map<String, List<Map<String, dynamic>>>.from(_data);
    final nextErrors = <String, String>{};
    for (final result in results) {
      if (result.value is List) {
        nextData[result.key] = (result.value as List)
            .whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList();
      } else {
        nextErrors[result.key] = result.value.toString();
      }
    }
    setState(() {
      _data = nextData;
      _loadErrors = nextErrors;
      _isLoading = false;
      _isRefreshing = false;
    });
  }

  Future<void> _showMoreTabs(
    TabController controller,
    List<_WorkspaceTab> tabs,
  ) async {
    final primaryIds = _primaryTabs.map((tab) => tab.id).toSet();
    final additionalTabs = tabs
        .where((tab) => !primaryIds.contains(tab.id))
        .toList();
    final selectedTab = await showModalBottomSheet<_WorkspaceTab>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 0, 8, 12),
              child: Text(
                'More from your workspace',
                style: Theme.of(
                  context,
                ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
              ),
            ),
            for (final tab in additionalTabs)
              ListTile(
                leading: Icon(tab.icon),
                title: Text(tab.label),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => Navigator.pop(context, tab),
              ),
          ],
        ),
      ),
    );
    if (selectedTab == null) return;
    final index = tabs.indexWhere((tab) => tab.id == selectedTab.id);
    if (index >= 0) controller.animateTo(index);
  }

  @override
  Widget build(BuildContext context) {
    final tabs = _tabs;
    return DefaultTabController(
      length: tabs.length,
      child: Builder(
        builder: (context) {
          final controller = DefaultTabController.of(context);
          final activeTab = tabs[controller.index];
          final selectedNavIndex = _primaryTabs.indexWhere(
            (tab) => tab.id == activeTab.id,
          );
          return Scaffold(
            appBar: AppBar(
              titleSpacing: 4,
              leading: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
                child: CircleAvatar(
                  backgroundColor: Theme.of(context).colorScheme.primary,
                  foregroundColor: Theme.of(context).colorScheme.onPrimary,
                  child: Text(
                    ((_user['name'] as String? ?? '').trim().isEmpty
                            ? 'U'
                            : (_user['name'] as String).trim().substring(0, 1))
                        .toUpperCase(),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              ),
              title: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Learning Space',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
                  ),
                  Text(
                    _roleLabel(_role),
                    style: Theme.of(context).textTheme.labelSmall,
                  ),
                ],
              ),
              actions: [
                if (_role == 'SUPER_ADMIN' ||
                    _role == 'INSTITUTE_ADMIN' ||
                    _role == 'BRANCH_ADMIN')
                  IconButton(
                    tooltip: 'Create notice',
                    onPressed: _createAnnouncement,
                    icon: const Icon(Icons.add_alert_outlined),
                  ),
                if (['STUDENT', 'PARENT', 'TEACHER'].contains(_role))
                  IconButton(
                    tooltip: 'Help & support',
                    onPressed: _openSupportCenter,
                    icon: const Icon(Icons.support_agent_rounded),
                  ),
                IconButton(
                  tooltip: 'Toggle appearance',
                  onPressed: widget.onToggleTheme,
                  icon: const Icon(Icons.contrast_rounded),
                ),
                IconButton(
                  tooltip: 'Refresh workspace',
                  onPressed: _isRefreshing ? null : _refresh,
                  icon: const Icon(Icons.refresh_rounded),
                ),
                IconButton(
                  tooltip: 'Notifications',
                  onPressed: _showAnnouncements,
                  icon: Badge(
                    isLabelVisible:
                        (_data['announcements']?.isNotEmpty ?? false),
                    child: const Icon(Icons.notifications_none_rounded),
                  ),
                ),
                IconButton(
                  tooltip: 'More workspace screens',
                  onPressed: () => _showMoreTabs(controller, tabs),
                  icon: const Icon(Icons.grid_view_rounded),
                ),
                PopupMenuButton<String>(
                  tooltip: 'Account',
                  onSelected: (value) {
                    if (value == 'signout') widget.onSignOut();
                    if (value == 'reset') _confirmClearData();
                  },
                  itemBuilder: (context) => [
                    PopupMenuItem<String>(
                      enabled: false,
                      child: Text(_user['name'] as String? ?? 'Account'),
                    ),
                    if (_role == 'SUPER_ADMIN' || _role == 'INSTITUTE_ADMIN')
                      const PopupMenuItem(
                        value: 'reset',
                        child: Text('Data controls'),
                      ),
                    const PopupMenuItem(
                      value: 'signout',
                      child: Text('Sign out'),
                    ),
                  ],
                ),
                const SizedBox(width: 4),
              ],
            ),
            body: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : TabBarView(
                    children: tabs.map((tab) => _buildTab(tab)).toList(),
                  ),
            bottomNavigationBar: NavigationBar(
              selectedIndex: selectedNavIndex < 0 ? 0 : selectedNavIndex,
              onDestinationSelected: (index) {
                final selected = _primaryTabs[index];
                final tabIndex = tabs.indexWhere(
                  (tab) => tab.id == selected.id,
                );
                if (tabIndex >= 0) controller.animateTo(tabIndex);
              },
              destinations: _primaryTabs
                  .map(
                    (tab) => NavigationDestination(
                      icon: Icon(tab.icon),
                      selectedIcon: Icon(tab.icon),
                      label: tab.label,
                    ),
                  )
                  .toList(),
            ),
          );
        },
      ),
    );
  }

  Widget _buildTab(_WorkspaceTab tab) {
    if (tab.id == 'support') {
      return MobileSupportCenterScreen(user: _user, embedded: true);
    }
    if (tab.id == 'files') {
      return FileManagerScreen(
        role: _role,
        userId: _user['id'] as String? ?? '',
      );
    }
    if (tab.id == 'overview') return _buildOverview();
    if (tab.id == 'ai') return _buildAiTutorTab();
    if (tab.id == 'profile') return _buildProfileTab();
    if (tab.id == 'courses' && _role == 'STUDENT') return _buildCoursesTab();

    final dataKeys = switch (tab.id) {
      'live' => const ['timetable'],
      'materials' when _role == 'STUDENT' => const ['materials', 'sharedFiles'],
      'mylearning' => const ['materials'],
      'assignments' when _role == 'TEACHER' => const [
        'assignments',
        'submissions',
      ],
      'qna' => const ['questions'],
      'performance' => const ['attempts'],
      'audit' => const ['audit'],
      'finance' || 'fees' => const ['fees'],
      _ => [tab.id],
    };

    final key = dataKeys.first;
    final records = _visibleRecords(key);
    return RefreshIndicator(
      onRefresh: _refresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
        children: [
          _tabHeader(tab),
          if (tab.id == 'fees' || tab.id == 'finance') ...[
            _feeSummary(),
            ..._feeStatementActions(),
          ],
          if (_loadErrors.containsKey(key)) _errorCard(key),
          if (dataKeys.length > 1)
            for (final dataKey in dataKeys) ...[
              _sectionTitle(_sectionName(dataKey)),
              if (_loadErrors.containsKey(dataKey)) _errorCard(dataKey),
              ..._recordCards(dataKey, _visibleRecords(dataKey)),
            ]
          else ...[
            if (tab.id == 'exams' && _role == 'STUDENT') ...[
              _sectionTitle('Teacher assessments'),
              if (_studentAssessments().isEmpty &&
                  !_loadErrors.containsKey('exams'))
                _emptyState(
                  'No assessments assigned',
                  'Your teacher’s assessments for this batch will appear here.',
                ),
              ..._studentAssessments().map(_assessmentCard),
              _sectionTitle('Recent results'),
              ..._recordCards(
                'attempts',
                _visibleRecords('attempts').take(5).toList(),
              ),
            ] else ...[
              if (records.isEmpty && !_loadErrors.containsKey(key))
                _emptyState(
                  'Nothing here yet',
                  'New records will appear here.',
                ),
              ..._recordCards(key, records),
            ],
          ],
        ],
      ),
    );
  }

  Widget _tabHeader(_WorkspaceTab tab) {
    final actionLabel = _actionLabel(tab.id);
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  tab.label,
                  style: Theme.of(
                    context,
                  ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 3),
                Text(
                  '${_visibleRecords(_dataKeyForTab(tab.id)).length} records',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
          if (actionLabel != null)
            FilledButton.tonalIcon(
              onPressed: () => _runTabAction(tab.id),
              icon: const Icon(Icons.add_rounded),
              label: Text(actionLabel),
            ),
        ],
      ),
    );
  }

  Widget _buildAiTutorTab() {
    final colors = Theme.of(context).colorScheme;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
      children: [
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(22),
            gradient: const LinearGradient(
              colors: [Color(0xFF1D4ED8), Color(0xFF7C3AED)],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'AI Study Tutor',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    SizedBox(height: 6),
                    Text(
                      'Get instant explanations, practice prompts, and study guidance.',
                      style: TextStyle(color: Color(0xFFE0E7FF), height: 1.4),
                    ),
                  ],
                ),
              ),
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: const Icon(
                  Icons.auto_awesome_rounded,
                  color: Colors.white,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        FilledButton.icon(
          onPressed: _openAiTutor,
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
          icon: const Icon(Icons.chat_rounded),
          label: const Text('Start a new conversation'),
        ),
        const SizedBox(height: 18),
        _sectionTitle('Study starters'),
        for (final prompt in const [
          ('Explain a difficult topic', Icons.school_outlined),
          ('Create a quick revision plan', Icons.calendar_month_outlined),
          ('Generate practice questions', Icons.quiz_outlined),
          ('Help improve an answer', Icons.edit_note_outlined),
        ])
          Card(
            margin: const EdgeInsets.only(bottom: 8),
            child: ListTile(
              leading: CircleAvatar(
                backgroundColor: colors.primaryContainer,
                foregroundColor: colors.onPrimaryContainer,
                child: Icon(prompt.$2),
              ),
              title: Text(prompt.$1),
              trailing: const Icon(Icons.chevron_right_rounded),
              onTap: _openAiTutor,
            ),
          ),
      ],
    );
  }

  Widget _buildCoursesTab() {
    final profile = _activeProfile();
    final profileCourseId = profile['courseId'];
    final courses = _visibleRecords('courses').where((course) {
      return profileCourseId == null || course['id'] == profileCourseId;
    }).toList();

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
      children: [
        Text(
          'My Courses',
          style: Theme.of(
            context,
          ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 4),
        Text(
          'Your enrolled programs and course progress.',
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
        ),
        const SizedBox(height: 16),
        if (courses.isEmpty && profile['courseName'] is String)
          Card(
            child: ListTile(
              leading: CircleAvatar(
                backgroundColor: Theme.of(context).colorScheme.primaryContainer,
                foregroundColor: Theme.of(context).colorScheme.primary,
                child: const Icon(Icons.menu_book_rounded),
              ),
              title: Text(profile['courseName'] as String),
              subtitle: Text(
                [
                      profile['classLevel'],
                      profile['batchName'],
                      profile['branchName'],
                    ]
                    .whereType<String>()
                    .where((value) => value.isNotEmpty)
                    .join(' • '),
              ),
            ),
          ),
        if (courses.isEmpty && profile['courseName'] is! String)
          _emptyState(
            'No course enrolled',
            'Your institute will show your courses here.',
          ),
        for (final course in courses)
          Card(
            margin: const EdgeInsets.only(bottom: 12),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      CircleAvatar(
                        backgroundColor: Theme.of(
                          context,
                        ).colorScheme.primaryContainer,
                        foregroundColor: Theme.of(context).colorScheme.primary,
                        child: const Icon(Icons.menu_book_rounded),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          course['name']?.toString() ??
                              course['courseName']?.toString() ??
                              'Course',
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.w800),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Text(
                    [
                          course['targetExam'],
                          course['classLevel'],
                          course['durationMonths'] == null
                              ? null
                              : '${course['durationMonths']} months',
                        ]
                        .whereType<String>()
                        .where((value) => value.isNotEmpty)
                        .join(' • '),
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: Theme.of(context).colorScheme.onSurfaceVariant,
                    ),
                  ),
                  if (course['description'] is String &&
                      (course['description'] as String).isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(course['description'] as String),
                  ],
                  const SizedBox(height: 14),
                  LinearProgressIndicator(
                    value: (_number(profile['overallScorePercent']) / 100)
                        .clamp(0, 1)
                        .toDouble(),
                    minHeight: 6,
                    borderRadius: BorderRadius.circular(99),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Learning progress ${_number(profile['overallScorePercent']).toStringAsFixed(0)}%',
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: Theme.of(context).colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildProfileTab() {
    final profile = _activeProfile();
    final name = _user['name'] as String? ?? 'Learning Space member';
    final email = _user['email'] as String? ?? '';
    final colors = Theme.of(context).colorScheme;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
      children: [
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(24),
            gradient: LinearGradient(
              colors: [colors.primary, const Color(0xFF8278F2)],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
          ),
          child: Row(
            children: [
              CircleAvatar(
                radius: 32,
                backgroundColor: Colors.white.withValues(alpha: .18),
                foregroundColor: Colors.white,
                child: Text(
                  name.trim().isEmpty ? 'U' : name.trim()[0].toUpperCase(),
                  style: const TextStyle(
                    fontSize: 24,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      _roleLabel(_role),
                      style: const TextStyle(color: Color(0xFFE7E5FF)),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        _sectionTitle('Personal information'),
        Card(
          child: Column(
            children: [
              _profileInfoTile(Icons.email_outlined, 'Email', email),
              const Divider(height: 1, indent: 56),
              _profileInfoTile(
                Icons.phone_outlined,
                'Phone',
                _user['phone']?.toString() ?? 'Not provided',
              ),
              if (profile['courseName'] != null) ...[
                const Divider(height: 1, indent: 56),
                _profileInfoTile(
                  Icons.menu_book_outlined,
                  'Course',
                  profile['courseName'].toString(),
                ),
              ],
              if (profile['branchName'] != null) ...[
                const Divider(height: 1, indent: 56),
                _profileInfoTile(
                  Icons.apartment_outlined,
                  'Branch',
                  profile['branchName'].toString(),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 20),
        _sectionTitle('Preferences and support'),
        Card(
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.palette_outlined),
                title: const Text('Appearance'),
                subtitle: Text(
                  Theme.of(context).brightness == Brightness.dark
                      ? 'Dark mode'
                      : 'Light mode',
                ),
                trailing: IconButton(
                  tooltip: 'Toggle appearance',
                  onPressed: widget.onToggleTheme,
                  icon: const Icon(Icons.contrast_rounded),
                ),
              ),
              const Divider(height: 1, indent: 56),
              ListTile(
                leading: const Icon(Icons.edit_note_rounded),
                title: const Text('Profile setup'),
                subtitle: const Text('Preview profile details and preferences'),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => _ProfileSetupPreviewScreen(
                      name: name,
                      email: email,
                      phone: _user['phone']?.toString() ?? '',
                    ),
                  ),
                ),
              ),
              if (['STUDENT', 'PARENT', 'TEACHER'].contains(_role)) ...[
                const Divider(height: 1, indent: 56),
                ListTile(
                  leading: const Icon(Icons.support_agent_rounded),
                  title: const Text('Help & support'),
                  subtitle: const Text(
                    'Send a request to missioncarrier8@gmail.com',
                  ),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: _openSupportCenter,
                ),
              ],
            ],
          ),
        ),
        if (_role == 'SUPER_ADMIN' || _role == 'INSTITUTE_ADMIN') ...[
          const SizedBox(height: 16),
          OutlinedButton.icon(
            onPressed: _confirmClearData,
            icon: const Icon(Icons.storage_outlined),
            label: const Text('Institute data controls'),
          ),
        ],
        const SizedBox(height: 12),
        OutlinedButton.icon(
          onPressed: widget.onSignOut,
          icon: const Icon(Icons.logout_rounded),
          label: const Text('Sign out securely'),
          style: OutlinedButton.styleFrom(
            foregroundColor: colors.error,
            minimumSize: const Size.fromHeight(52),
          ),
        ),
      ],
    );
  }

  Widget _profileInfoTile(IconData icon, String label, String value) =>
      ListTile(
        leading: Icon(icon),
        title: Text(label, style: Theme.of(context).textTheme.labelSmall),
        subtitle: Text(value.isEmpty ? 'Not provided' : value),
      );

  Widget _buildOverview() {
    final profile = _activeProfile();
    final name = _user['name'] as String? ?? 'there';
    final attendance = _number(profile['attendanceRate']);
    final score = _number(profile['overallScorePercent']);
    final metrics = _overviewMetrics();

    return RefreshIndicator(
      onRefresh: _refresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(22),
              gradient: LinearGradient(
                colors: [
                  Theme.of(context).colorScheme.primary,
                  const Color(0xFF8278F2),
                ],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Welcome back, $name',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 21,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  _profileSubtitle(profile),
                  style: const TextStyle(color: Color(0xFFCBD5E1)),
                ),
                const SizedBox(height: 18),
                Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    if (_role == 'STUDENT') ...[
                      _heroMetric(
                        'Attendance',
                        '${attendance.toStringAsFixed(1)}%',
                      ),
                      _heroMetric(
                        'Study streak',
                        '${profile['studyStreakDays'] ?? 0} days',
                      ),
                      _heroMetric(
                        'Average score',
                        '${score.toStringAsFixed(1)}%',
                      ),
                    ] else ...[
                      for (final metric in metrics.take(3))
                        _heroMetric(metric.label, metric.value),
                    ],
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          TextField(
            onChanged: (value) => setState(() => _searchQuery = value.trim()),
            decoration: InputDecoration(
              hintText: 'Search courses, lessons, assignments',
              prefixIcon: const Icon(Icons.search_rounded),
              suffixIcon: _searchQuery.isEmpty
                  ? null
                  : IconButton(
                      tooltip: 'Clear search',
                      onPressed: () => setState(() => _searchQuery = ''),
                      icon: const Icon(Icons.close_rounded),
                    ),
            ),
          ),
          if (_searchQuery.isNotEmpty) ...[
            const SizedBox(height: 12),
            _buildSearchResults(),
          ],
          if (_role == 'STUDENT' && _searchQuery.isEmpty) ...[
            _sectionTitle('Learning progress'),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.trending_up_rounded),
                        const SizedBox(width: 8),
                        const Expanded(child: Text('Course progress')),
                        Text(
                          '${score.toStringAsFixed(0)}%',
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    LinearProgressIndicator(
                      value: (score / 100).clamp(0, 1).toDouble(),
                      minHeight: 8,
                      borderRadius: BorderRadius.circular(99),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      '${profile['courseName'] ?? 'Your course'} · ${profile['batchName'] ?? 'Current batch'}',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: Theme.of(context).colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 14),
            _sectionTitle('Continue learning'),
            ..._recordCards(
              'materials',
              (_data['materials'] ?? []).take(2).toList(),
            ),
            _sectionTitle('Files shared by your teachers'),
            ..._recordCards(
              'sharedFiles',
              (_data['sharedFiles'] ?? []).take(2).toList(),
            ),
            if ((_data['materials'] ?? []).isEmpty &&
                (_data['sharedFiles'] ?? []).isEmpty &&
                !_loadErrors.containsKey('materials') &&
                !_loadErrors.containsKey('sharedFiles'))
              _emptyState(
                'No study resources yet',
                'Your teacher’s notes and lessons will appear here.',
              ),
            _sectionTitle("Today's timetable"),
            ..._recordCards(
              'timetable',
              (_data['timetable'] ?? []).take(2).toList(),
            ),
            if ((_data['timetable'] ?? []).isEmpty &&
                !_loadErrors.containsKey('timetable'))
              _emptyState(
                'No classes scheduled',
                'Your institute has not added any upcoming classes.',
              ),
          ],
          if (_loadErrors.isNotEmpty)
            Card(
              color: Theme.of(context).colorScheme.errorContainer,
              child: ListTile(
                leading: const Icon(Icons.cloud_off_outlined),
                title: const Text('Some workspace data could not be loaded'),
                subtitle: Text(
                  '${_loadErrors.length} request(s) failed:\n'
                  '${_loadErrors.entries.map((entry) => '${_sectionName(entry.key)}: ${entry.value}').join('\n')}\n'
                  'Refresh to retry.',
                ),
                trailing: IconButton(
                  onPressed: _refresh,
                  icon: const Icon(Icons.refresh),
                ),
              ),
            ),
          if (metrics.isNotEmpty) ...[
            _sectionTitle('Workspace at a glance'),
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 1.65,
              children: metrics
                  .take(4)
                  .map((metric) => _metricCard(metric))
                  .toList(),
            ),
            const SizedBox(height: 20),
          ],
          _sectionTitle(
            _role == 'STUDENT' ? "Today's learning" : 'Quick access',
          ),
          Wrap(
            spacing: 9,
            runSpacing: 9,
            children: _tabs
                .where((tab) => tab.id != 'overview')
                .map(
                  (tab) => ActionChip(
                    avatar: Icon(tab.icon, size: 17),
                    label: Text(tab.label),
                    onPressed: () {
                      final controller = DefaultTabController.of(context);
                      controller.animateTo(_tabs.indexOf(tab));
                    },
                  ),
                )
                .toList(),
          ),
          const SizedBox(height: 20),
          _sectionTitle('Recent announcements'),
          ..._recordCards(
            'announcements',
            (_data['announcements'] ?? []).take(3).toList(),
          ),
          if ((_data['announcements'] ?? []).isEmpty &&
              !_loadErrors.containsKey('announcements'))
            _emptyState('No announcements', 'There are no recent notices.'),
          if (_role == 'SUPER_ADMIN') ...[
            const SizedBox(height: 12),
            _sectionTitle('Recent system operations'),
            ..._recordCards('audit', _visibleRecords('audit').take(4).toList()),
            if ((_data['audit'] ?? []).isEmpty &&
                !_loadErrors.containsKey('audit'))
              _emptyState(
                'No recent operations',
                'Audit entries will appear here.',
              ),
          ],
          const SizedBox(height: 12),
          if (_role == 'STUDENT' || _role == 'PARENT') ...[
            _sectionTitle('Upcoming assessments'),
            if (_role == 'STUDENT') ...[
              if (_studentAssessments().isEmpty &&
                  !_loadErrors.containsKey('exams'))
                _emptyState(
                  'No assessments assigned',
                  'Your teacher’s assessment will appear here when it is assigned to your batch.',
                ),
              ..._studentAssessments().take(3).map(_assessmentCard),
            ] else
              ..._recordCards(
                'exams',
                (_data['exams'] ?? [])
                    .where((exam) => exam['status'] != 'COMPLETED')
                    .take(3)
                    .toList(),
              ),
          ],
        ],
      ),
    );
  }

  Widget _buildSearchResults() {
    final query = _searchQuery.toLowerCase();
    final matches = <MapEntry<String, Map<String, dynamic>>>[];
    for (final entry in _data.entries) {
      for (final record in _visibleRecords(entry.key)) {
        final content =
            '${_recordTitle(entry.key, record)} ${_recordSubtitle(entry.key, record)}'
                .toLowerCase();
        if (content.contains(query)) {
          matches.add(MapEntry(entry.key, record));
          if (matches.length == 6) break;
        }
      }
      if (matches.length == 6) break;
    }

    if (matches.isEmpty) {
      return _emptyState(
        'No matching results',
        'Try a different course, lesson, or assignment name.',
      );
    }

    return Card(
      child: Column(
        children: [
          for (final match in matches)
            ListTile(
              leading: Icon(_iconForData(match.key)),
              title: Text(_recordTitle(match.key, match.value)),
              subtitle: Text(_recordSubtitle(match.key, match.value)),
              trailing: const Icon(Icons.chevron_right_rounded),
              onTap: () => _openDataTab(match.key),
            ),
        ],
      ),
    );
  }

  void _openDataTab(String dataKey) {
    final tabId = switch (dataKey) {
      'attempts' => 'performance',
      'timetable' => 'live',
      'questions' => 'qna',
      'fees' =>
        _role == 'SUPER_ADMIN' || _role == 'INSTITUTE_ADMIN'
            ? 'finance'
            : 'fees',
      _ => dataKey,
    };
    final index = _tabs.indexWhere((tab) => tab.id == tabId);
    if (index >= 0) DefaultTabController.of(context).animateTo(index);
  }

  List<_MetricValue> _overviewMetrics() {
    if (_role == 'SUPER_ADMIN') {
      final students = _data['students'] ?? [];
      final totalCollected = students.fold<double>(
        0,
        (total, student) => total + _number(student['paidFee']),
      );
      final meanAttendance = students.isEmpty
          ? 0.0
          : students.fold<double>(
                  0,
                  (total, student) =>
                      total + _number(student['attendanceRate']),
                ) /
                students.length;
      return [
        _MetricValue(
          'Enrolled students',
          '${students.length}',
          Icons.school_outlined,
        ),
        _MetricValue(
          'Faculty registry',
          '${_data['teachers']?.length ?? 0}',
          Icons.co_present_outlined,
        ),
        _MetricValue(
          'Student fee collections',
          _currency(totalCollected),
          Icons.payments_outlined,
        ),
        _MetricValue(
          'Mean attendance',
          '${meanAttendance.toStringAsFixed(1)}%',
          Icons.event_available_outlined,
        ),
      ];
    }

    final values = <_MetricValue>[
      _MetricValue(
        'Students',
        '${_data['students']?.length ?? 0}',
        Icons.school_outlined,
      ),
      _MetricValue(
        'Teachers',
        '${_data['teachers']?.length ?? 0}',
        Icons.co_present_outlined,
      ),
      _MetricValue(
        'Batches',
        '${_data['batches']?.length ?? 0}',
        Icons.groups_outlined,
      ),
      _MetricValue(
        'Branches',
        '${_data['branches']?.length ?? 0}',
        Icons.apartment_outlined,
      ),
      _MetricValue(
        'Assignments',
        '${_data['assignments']?.length ?? 0}',
        Icons.assignment_outlined,
      ),
      _MetricValue(
        'Exams',
        '${_data['exams']?.length ?? 0}',
        Icons.quiz_outlined,
      ),
    ];
    if (_role == 'STUDENT' || _role == 'PARENT') {
      final linkedStudents = _linkedStudentRecords();
      final attendanceRate = _role == 'STUDENT'
          ? _activeProfile()['attendanceRate']
          : linkedStudents.firstOrNull?['attendanceRate'];
      final pendingFees = _role == 'STUDENT'
          ? _activeProfile()['pendingFee']
          : linkedStudents.fold<num>(
              0,
              (total, student) =>
                  total +
                  (student['pendingFee'] is num
                      ? student['pendingFee'] as num
                      : 0),
            );
      return [
        _MetricValue(
          'Attendance',
          '${_number(attendanceRate).toStringAsFixed(1)}%',
          Icons.event_available_outlined,
        ),
        _MetricValue(
          'Pending fees',
          _currency(pendingFees),
          Icons.payments_outlined,
        ),
        _MetricValue(
          'Assignments',
          '${_data['assignments']?.length ?? 0}',
          Icons.assignment_outlined,
        ),
        _MetricValue(
          'Upcoming tests',
          '${_data['exams']?.length ?? 0}',
          Icons.quiz_outlined,
        ),
      ];
    }
    if (_role == 'TEACHER') {
      return [
        _MetricValue(
          'My batches',
          '${_data['batches']?.length ?? 0}',
          Icons.groups_outlined,
        ),
        _MetricValue(
          'Students',
          '${_data['students']?.length ?? 0}',
          Icons.school_outlined,
        ),
        _MetricValue(
          'Assignments',
          '${_data['assignments']?.length ?? 0}',
          Icons.assignment_outlined,
        ),
        _MetricValue(
          'Submissions',
          '${_data['submissions']?.length ?? 0}',
          Icons.task_alt_outlined,
        ),
      ];
    }
    return values;
  }

  Widget _metricCard(_MetricValue metric) {
    final colors = Theme.of(context).colorScheme;
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            CircleAvatar(
              backgroundColor: colors.primaryContainer,
              foregroundColor: colors.onPrimaryContainer,
              child: Icon(metric.icon, size: 19),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    metric.value,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  Text(
                    metric.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _feeSummary() {
    final students = switch (_role) {
      'STUDENT' => [_activeProfile()],
      'PARENT' => _linkedStudentRecords(),
      _ => _visibleRecords('students'),
    };
    final total = students.fold<double>(
      0,
      (sum, student) => sum + _number(student['totalFee']),
    );
    final paid = students.fold<double>(
      0,
      (sum, student) => sum + _number(student['paidFee']),
    );
    final pending = students.fold<double>(
      0,
      (sum, student) => sum + _number(student['pendingFee']),
    );
    return Card(
      margin: const EdgeInsets.only(bottom: 16),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _role == 'STUDENT' || _role == 'PARENT'
                  ? 'Fee summary'
                  : 'Collections summary',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 20,
              runSpacing: 12,
              children: [
                _feeAmount('Total', total),
                _feeAmount('Paid', paid),
                _feeAmount('Pending', pending),
              ],
            ),
            if ([
                  'SUPER_ADMIN',
                  'INSTITUTE_ADMIN',
                  'BRANCH_ADMIN',
                ].contains(_role) &&
                students.isNotEmpty) ...[
              ExpansionTile(
                tilePadding: EdgeInsets.zero,
                title: Text('Student-wise balances (${students.length})'),
                children: [
                  for (final student in students)
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        student['fullName']?.toString() ?? 'Student',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      subtitle: Text(
                        'Paid ${_currency(student['paidFee'])} · '
                        'Pending ${_currency(student['pendingFee'])}',
                      ),
                      trailing: PopupMenuButton<String>(
                        tooltip: 'Fee actions',
                        onSelected: (action) {
                          if (action == 'update') {
                            _updateStudentFees(student);
                          } else if (action == 'write-off') {
                            _writeOffStudentBalance(student);
                          }
                        },
                        itemBuilder: (context) => [
                          const PopupMenuItem(
                            value: 'update',
                            child: Text('Update fee'),
                          ),
                          if (_number(student['pendingFee']) > 0)
                            const PopupMenuItem(
                              value: 'write-off',
                              child: Text('Clear remaining balance'),
                            ),
                        ],
                      ),
                    ),
                ],
              ),
            ],
            for (final student in students)
              if (student['feeBreakdown'] is List) ...[
                const Divider(height: 24),
                Text(
                  student['fullName'] as String? ?? 'Fee breakdown',
                  style: Theme.of(context).textTheme.labelLarge,
                ),
                ...(student['feeBreakdown'] as List).whereType<Map>().map(
                  (item) => ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(item['label']?.toString() ?? 'Fee'),
                    trailing: Text(_currency(item['amount'])),
                  ),
                ),
              ],
          ],
        ),
      ),
    );
  }

  List<Widget> _feeStatementActions() {
    if (_role == 'SUPER_ADMIN' || _role == 'INSTITUTE_ADMIN') {
      final students = _visibleRecords('students');
      if (students.isEmpty) return [];
      return [
        _sectionTitle('Student fee statements'),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final student in students)
              OutlinedButton.icon(
                onPressed: () => _generateFeeStatementPdf(student),
                icon: const Icon(Icons.picture_as_pdf_outlined),
                label: Text(
                  'Fee PDF · ${student['fullName'] as String? ?? 'Student'}',
                ),
              ),
          ],
        ),
        const SizedBox(height: 12),
      ];
    }

    if (_role == 'STUDENT') {
      final profile = _activeProfile();
      final student = {
        ...profile,
        'fullName': profile['fullName'] ?? _user['name'],
      };
      return [
        Align(
          alignment: Alignment.centerLeft,
          child: FilledButton.tonalIcon(
            onPressed: () => _generateFeeStatementPdf(student),
            icon: const Icon(Icons.picture_as_pdf_outlined),
            label: const Text('Generate fee PDF'),
          ),
        ),
        const SizedBox(height: 12),
      ];
    }

    if (_role == 'PARENT') {
      final students = _linkedStudentRecords();
      if (students.isEmpty) return [];
      return [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final student in students)
              OutlinedButton.icon(
                onPressed: () => _generateFeeStatementPdf(student),
                icon: const Icon(Icons.picture_as_pdf_outlined),
                label: Text(
                  'Fee PDF · ${student['fullName'] as String? ?? 'Student'}',
                ),
              ),
          ],
        ),
        const SizedBox(height: 12),
      ];
    }

    return [];
  }

  Future<void> _generateFeeStatementPdf(Map<String, dynamic> student) async {
    try {
      await FeePdfService.shareStatement(student);
    } catch (error) {
      _showMessage('Could not create the fee PDF: $error');
    }
  }

  Future<void> _generatePaymentReceiptPdf(Map<String, dynamic> payment) async {
    try {
      await FeePdfService.shareReceipt(payment);
    } catch (error) {
      _showMessage('Could not create the receipt PDF: $error');
    }
  }

  Widget _feeAmount(String label, double amount) => SizedBox(
    width: 96,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.bodySmall),
        const SizedBox(height: 2),
        Text(
          _currency(amount),
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
      ],
    ),
  );

  List<Map<String, dynamic>> _visibleRecords(String key) {
    final records = _data[key] ?? [];
    if (_role == 'BRANCH_ADMIN') {
      final branchId = _user['branchId'];
      if (branchId is String && branchId.isNotEmpty) {
        if (key == 'batches') {
          return records.where((item) => item['branchId'] == branchId).toList();
        }
        if (key == 'students') {
          return records.where((item) => item['branchId'] == branchId).toList();
        }
        if (key == 'attendance') {
          final branchStudentIds = (_data['students'] ?? [])
              .where((student) => student['branchId'] == branchId)
              .map((student) => student['id'])
              .toSet();
          return records
              .where((item) => branchStudentIds.contains(item['studentId']))
              .toList();
        }
      }
    }
    if (_role == 'STUDENT') {
      final profile = _activeProfile();
      final batchId = profile['batchId'];
      if (key == 'materials') {
        final studentBatchIds = (_data['batches'] ?? [])
            .map((batch) => batch['id'])
            .whereType<String>()
            .toSet();
        if (studentBatchIds.isEmpty) return [];
        return records.where((item) {
          final batchIds = item['batchIds'];
          return batchIds is List &&
              batchIds.any((id) => studentBatchIds.contains(id));
        }).toList();
      }
      if (key == 'assignments' && batchId is String) {
        return records.where((item) => item['batchId'] == batchId).toList();
      }
      if (key == 'attendance') {
        final studentId = profile['id'];
        return records.where((item) => item['studentId'] == studentId).toList();
      }
      if (key == 'timetable') {
        final batchId = profile['batchId'];
        if (batchId is String && batchId.isNotEmpty) {
          return records.where((item) => item['batchId'] == batchId).toList();
        }
      }
      if (key == 'fees') {
        return records
            .where((item) => item['studentId'] == profile['id'])
            .toList();
      }
      if (key == 'attempts') {
        return records
            .where((item) => item['studentId'] == profile['id'])
            .toList();
      }
      if (key == 'exams') {
        final batchName = profile['batchName'];
        return records.where((item) {
          if (item['status'] == 'COMPLETED') return false;
          final batchNames = item['batchNames'] is List
              ? (item['batchNames'] as List).whereType<String>().toList()
              : <String>[];
          final batchIds = item['batchIds'] is List
              ? (item['batchIds'] as List).whereType<String>().toList()
              : <String>[];
          return (profile['batchId'] is String &&
                  batchIds.contains(profile['batchId'])) ||
              (batchName is String && batchNames.contains(batchName)) ||
              (batchIds.isEmpty &&
                  (batchNames.isEmpty || batchNames.contains('All Batches')));
        }).toList();
      }
    }
    if (_role == 'PARENT') {
      final studentIds = _linkedStudentRecords()
          .map((student) => student['id'])
          .whereType<String>()
          .toSet();
      if (key == 'students') {
        return records
            .where((item) => studentIds.contains(item['id']))
            .toList();
      }
      if (key == 'attendance' ||
          key == 'fees' ||
          key == 'attempts' ||
          key == 'assignments') {
        return records
            .where((item) => studentIds.contains(item['studentId']))
            .toList();
      }
    }
    return records;
  }

  List<Map<String, dynamic>> _studentAssessments() {
    final exams = _visibleRecords('exams');
    exams.sort((left, right) {
      final leftDate = DateTime.tryParse(left['startsAt']?.toString() ?? '');
      final rightDate = DateTime.tryParse(right['startsAt']?.toString() ?? '');
      return (rightDate ?? DateTime.fromMillisecondsSinceEpoch(0)).compareTo(
        leftDate ?? DateTime.fromMillisecondsSinceEpoch(0),
      );
    });
    return exams;
  }

  Widget _assessmentCard(Map<String, dynamic> exam) {
    final profile = _activeProfile();
    final examId = exam['id'];
    final attempts =
        (_data['attempts'] ?? [])
            .where(
              (attempt) =>
                  attempt['studentId'] == profile['id'] &&
                  attempt['examId'] == examId,
            )
            .toList()
          ..sort((left, right) {
            final leftDate = DateTime.tryParse(
              left['submittedAt']?.toString() ?? '',
            );
            final rightDate = DateTime.tryParse(
              right['submittedAt']?.toString() ?? '',
            );
            return (rightDate ?? DateTime.fromMillisecondsSinceEpoch(0))
                .compareTo(leftDate ?? DateTime.fromMillisecondsSinceEpoch(0));
          });
    final latestAttempt = attempts.isEmpty ? null : attempts.first;
    final questions = exam['questions'] is List
        ? (exam['questions'] as List).whereType<Map>().toList()
        : <Map>[];
    final hasNegativeMarking = questions.any(
      (question) => _number(question['negativeMarks']) > 0,
    );
    final colors = Theme.of(context).colorScheme;

    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      color: colors.primaryContainer.withValues(alpha: .42),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: colors.primary.withValues(alpha: .2)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 7,
              runSpacing: 6,
              children: [
                _assessmentTag(
                  _humanize(exam['type']?.toString() ?? 'Assessment'),
                ),
                _assessmentTag(
                  hasNegativeMarking
                      ? 'Negative marking'
                      : 'No negative marking',
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              exam['title']?.toString() ?? 'Teacher assessment',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 5),
            Text(
              '${_number(exam['durationMinutes']).toStringAsFixed(0)} min'
              ' · ${_number(exam['totalMarks']).toStringAsFixed(0)} marks'
              ' · ${questions.length} questions',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
            ),
            if (latestAttempt != null) ...[
              const SizedBox(height: 10),
              Text(
                'Latest result: ${_number(latestAttempt['score']).toStringAsFixed(1)}'
                ' / ${_number(latestAttempt['totalMarks']).toStringAsFixed(1)}'
                ' (${_number(latestAttempt['percentage']).toStringAsFixed(1)}%)',
                style: TextStyle(
                  color: colors.primary,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: questions.isEmpty ? null : () => _launchExam(exam),
                icon: const Icon(Icons.play_arrow_rounded),
                label: Text(
                  latestAttempt == null
                      ? 'Start assessment'
                      : 'Retake assessment',
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _assessmentTag(String label) => DecoratedBox(
    decoration: BoxDecoration(
      color: Theme.of(context).colorScheme.surface.withValues(alpha: .75),
      borderRadius: BorderRadius.circular(99),
    ),
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      child: Text(
        label,
        style: Theme.of(
          context,
        ).textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w700),
      ),
    ),
  );

  List<Map<String, dynamic>> _linkedStudentRecords() {
    final linked = _activeProfile()['linkedStudents'];
    if (linked is! List) return [];
    final studentIds = linked
        .whereType<Map>()
        .map((entry) => entry['studentId'])
        .whereType<String>()
        .toSet();
    return (_data['students'] ?? [])
        .where((student) => studentIds.contains(student['id']))
        .toList();
  }

  List<Widget> _recordCards(String key, List<Map<String, dynamic>> records) {
    return records.map((record) {
      final title = _recordTitle(key, record);
      final subtitle = _recordSubtitle(key, record);
      return Card(
        margin: const EdgeInsets.only(bottom: 10),
        clipBehavior: Clip.antiAlias,
        child: ExpansionTile(
          leading: CircleAvatar(
            backgroundColor: Theme.of(context).colorScheme.primaryContainer,
            child: Icon(_iconForData(key), size: 19),
          ),
          title: Text(
            title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
          subtitle: subtitle.isEmpty
              ? null
              : Text(subtitle, maxLines: 2, overflow: TextOverflow.ellipsis),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
          children: [
            ...record.entries
                .where((entry) => entry.key != 'id' && entry.value != null)
                .take(10)
                .map(
                  (entry) => Padding(
                    padding: const EdgeInsets.symmetric(vertical: 3),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SizedBox(
                          width: 108,
                          child: Text(
                            _humanize(entry.key),
                            style: Theme.of(context).textTheme.labelMedium,
                          ),
                        ),
                        Expanded(child: Text(_formatValue(entry.value))),
                      ],
                    ),
                  ),
                ),
            if (key == 'deletedStudents' &&
                [
                  'SUPER_ADMIN',
                  'INSTITUTE_ADMIN',
                  'BRANCH_ADMIN',
                ].contains(_role))
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: [
                  TextButton.icon(
                    onPressed: () => _restoreStudent(record),
                    icon: const Icon(Icons.restore_rounded),
                    label: const Text('Restore'),
                  ),
                  TextButton.icon(
                    onPressed: () => _permanentlyDeleteStudent(record),
                    icon: const Icon(Icons.delete_forever_outlined),
                    label: const Text('Permanently delete'),
                    style: TextButton.styleFrom(
                      foregroundColor: Theme.of(context).colorScheme.error,
                    ),
                  ),
                ],
              ),
            if (_canDeleteRecord(key))
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: () => _deleteRecord(key, record),
                  icon: const Icon(Icons.delete_outline),
                  label: const Text('Delete'),
                ),
              ),
            if (key == 'students' &&
                (_role == 'SUPER_ADMIN' ||
                    _role == 'INSTITUTE_ADMIN' ||
                    _role == 'BRANCH_ADMIN'))
              Wrap(
                spacing: 8,
                children: [
                  TextButton.icon(
                    onPressed: () => _generateFeeStatementPdf(record),
                    icon: const Icon(Icons.picture_as_pdf_outlined),
                    label: const Text('Generate fee PDF'),
                  ),
                  TextButton.icon(
                    onPressed: () => _updateStudentFees(record),
                    icon: const Icon(Icons.edit_note_outlined),
                    label: const Text('Fee settings'),
                  ),
                  TextButton.icon(
                    onPressed: () => _shareFeeStatement(record),
                    icon: const Icon(Icons.share_outlined),
                    label: const Text('Share statement'),
                  ),
                ],
              ),
            if (key == 'fees')
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: () => _generatePaymentReceiptPdf(record),
                  icon: const Icon(Icons.picture_as_pdf_outlined),
                  label: const Text('Generate receipt PDF'),
                ),
              ),
            if (key == 'courses' &&
                (_role == 'SUPER_ADMIN' || _role == 'INSTITUTE_ADMIN'))
              TextButton.icon(
                onPressed: () => _updateCourseFees(record),
                icon: const Icon(Icons.payments_outlined),
                label: const Text('Course fee settings'),
              ),
            if (key == 'exams' && record['questions'] is List)
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: FilledButton.icon(
                    onPressed: () => _launchExam(record),
                    icon: const Icon(Icons.play_arrow_rounded),
                    label: const Text('Start exam'),
                  ),
                ),
              ),
            if (key == 'assignments' && _role == 'STUDENT')
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: FilledButton.tonalIcon(
                    onPressed: () => _submitAssignment(record),
                    icon: const Icon(Icons.upload_file_outlined),
                    label: const Text('Submit work'),
                  ),
                ),
              ),
            if (key == 'questions' && _role == 'TEACHER')
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: FilledButton.tonalIcon(
                    onPressed: record['answerText'] == null
                        ? () => _answerQuestion(record)
                        : null,
                    icon: const Icon(Icons.reply_rounded),
                    label: Text(
                      record['answerText'] == null
                          ? 'Answer question'
                          : 'Answered',
                    ),
                  ),
                ),
              ),
            if (key == 'materials' && record['fileUrl'] is String)
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: OutlinedButton.icon(
                    onPressed: () => _openMaterial(record),
                    icon: Icon(
                      _isPdfMaterial(record)
                          ? Icons.picture_as_pdf_outlined
                          : Icons.open_in_new,
                    ),
                    label: Text(
                      _isPdfMaterial(record) ? 'Open PDF' : 'Open material',
                    ),
                  ),
                ),
              ),
            if (key == 'sharedFiles' && record['id'] is String)
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: OutlinedButton.icon(
                    onPressed: () => _openSharedFile(record),
                    icon: const Icon(Icons.download_outlined),
                    label: const Text('Open shared file'),
                  ),
                ),
              ),
            if (key == 'timetable' && record['liveClassUrl'] is String)
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: FilledButton.tonalIcon(
                    onPressed: () =>
                        _openLink(record['liveClassUrl'] as String),
                    icon: const Icon(Icons.play_circle_outline),
                    label: const Text('Join live class'),
                  ),
                ),
              ),
            if (key == 'submissions' && _role == 'TEACHER')
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: FilledButton.tonalIcon(
                    onPressed: () => _evaluateSubmission(record),
                    icon: const Icon(Icons.rate_review_outlined),
                    label: const Text('Evaluate'),
                  ),
                ),
              ),
            if (key == 'attempts' && record['percentage'] != null)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    'Score: ${_number(record['percentage']).toStringAsFixed(1)}%',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              ),
          ],
        ),
      );
    }).toList();
  }

  Widget _errorCard(String key) {
    return Card(
      color: Theme.of(context).colorScheme.errorContainer,
      child: ListTile(
        leading: const Icon(Icons.error_outline),
        title: Text('Could not load ${_sectionName(key).toLowerCase()}'),
        subtitle: Text(_loadErrors[key] ?? 'Unknown error'),
        trailing: IconButton(
          tooltip: 'Retry',
          onPressed: _refresh,
          icon: const Icon(Icons.refresh),
        ),
      ),
    );
  }

  Widget _emptyState(String title, String subtitle) => Card(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        children: [
          const Icon(Icons.inbox_outlined, size: 36),
          const SizedBox(height: 8),
          Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(subtitle, textAlign: TextAlign.center),
        ],
      ),
    ),
  );

  Widget _sectionTitle(String title) => Padding(
    padding: const EdgeInsets.only(bottom: 10, top: 4),
    child: Text(
      title,
      style: Theme.of(
        context,
      ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
    ),
  );

  Widget _heroMetric(String label, String value) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
    decoration: BoxDecoration(
      color: Colors.white.withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          value,
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w800,
            fontSize: 15,
          ),
        ),
        Text(label, style: const TextStyle(color: Color(0xFFCBD5E1))),
      ],
    ),
  );

  Future<void> _runTabAction(String tabId) async {
    switch (tabId) {
      case 'branches':
        await _showForm('Add branch', [
          const _FormField('name', 'Branch name'),
          const _FormField('code', 'Branch code'),
          const _FormField('city', 'City'),
          const _FormField('address', 'Address', required: false),
          const _FormField('phone', 'Phone', required: false),
          const _FormField('email', 'Email', required: false),
        ], (values) => HighStudyApiService.post('branches', values));
      case 'courses':
        await _showForm('Create course', [
          const _FormField('name', 'Course name'),
          const _FormField('code', 'Course code'),
          const _FormField('targetExam', 'Target exam'),
          const _FormField('durationMonths', 'Duration (months)', number: true),
          const _FormField('totalFee', 'Total fee', number: true),
          const _FormField('description', 'Description', required: false),
        ], (values) => HighStudyApiService.post('courses', values));
      case 'batches':
        final branch = _data['branches']?.firstOrNull ?? {};
        final courses = _data['courses'] ?? const <Map<String, dynamic>>[];
        final course = courses.firstOrNull ?? {};
        await _showForm(
          'Schedule batch',
          [
            const _FormField('name', 'Batch name'),
            const _FormField('code', 'Batch code'),
            _FormField(
              'branchId',
              'Branch ID',
              required: false,
              initial: '${branch['id'] ?? ''}',
            ),
            _FormField(
              'branchName',
              'Branch name',
              required: false,
              initial: '${branch['name'] ?? ''}',
            ),
            _FormField(
              'courseId',
              'Course Curriculum *',
              initial: '${course['id'] ?? ''}',
              options: [
                for (final item in courses)
                  if (item['id'] != null && item['name'] != null)
                    _FormOption('${item['id']}', '${item['name']}'),
              ],
              emptyOptionsHint:
                  'Create a course curriculum before scheduling a batch.',
              emptyOptionsError: 'No course curricula available',
            ),
            const _FormField('roomNumber', 'Room', required: false),
            const _FormField('timing', 'Timing', required: false),
            const _FormField('maxCapacity', 'Maximum capacity', number: true),
          ],
          (values) {
            final selectedCourse = courses
                .where((item) => '${item['id']}' == values['courseId'])
                .firstOrNull;
            if (selectedCourse == null) {
              throw StateError(
                'Select an existing course curriculum before scheduling this batch.',
              );
            }
            return HighStudyApiService.post('batches', {
              ...values,
              'courseName': selectedCourse['name'],
              if (selectedCourse['classLevel'] != null)
                'classLevel': selectedCourse['classLevel'],
            });
          },
        );
      case 'students':
        final branch = _data['branches']?.firstOrNull ?? {};
        final course = _data['courses']?.firstOrNull ?? {};
        final batch = _data['batches']?.firstOrNull ?? {};
        await _showForm('Admit student', [
          const _FormField('fullName', 'Student full name'),
          const _FormField('email', 'Email'),
          const _FormField('phone', 'Phone'),
          const _FormField(
            'dateOfBirth',
            'Date of birth (YYYY-MM-DD)',
            required: false,
          ),
          const _FormField(
            'gender',
            'Gender (MALE, FEMALE, OTHER)',
            required: false,
            initial: 'OTHER',
          ),
          _FormField(
            'branchId',
            'Branch ID',
            required: false,
            initial: '${branch['id'] ?? ''}',
          ),
          _FormField(
            'branchName',
            'Branch name',
            required: false,
            initial: '${branch['name'] ?? ''}',
          ),
          _FormField(
            'courseId',
            'Course ID',
            required: false,
            initial: '${course['id'] ?? ''}',
          ),
          _FormField(
            'courseName',
            'Course name',
            required: false,
            initial: '${course['name'] ?? ''}',
          ),
          _FormField(
            'batchId',
            'Batch ID',
            required: false,
            initial: '${batch['id'] ?? ''}',
          ),
          _FormField(
            'batchName',
            'Batch name',
            required: false,
            initial: '${batch['name'] ?? ''}',
          ),
          const _FormField('rollNumber', 'Roll number', required: false),
          const _FormField('studentLoginId', 'Student login ID'),
          const _FormField('studentPassword', 'Student password', secret: true),
          const _FormField('parentName', 'Parent / guardian'),
          const _FormField('parentEmail', 'Parent email'),
          const _FormField('parentPhone', 'Parent phone'),
          const _FormField('parentLoginId', 'Parent login ID'),
          const _FormField('parentPassword', 'Parent password', secret: true),
          const _FormField('totalFee', 'Total fee', number: true),
        ], _createStudentAccounts);
      case 'teachers':
        await _showForm('Add teacher', [
          const _FormField('fullName', 'Full name'),
          const _FormField('email', 'Email'),
          const _FormField('phone', 'Phone'),
          const _FormField('designation', 'Designation', required: false),
          const _FormField('department', 'Department', required: false),
          const _FormField('specialization', 'Specialization'),
          const _FormField('loginId', 'Teacher login ID'),
          const _FormField('password', 'Teacher password', secret: true),
          const _FormField('qualifications', 'Qualifications', required: false),
          const _FormField(
            'experienceYears',
            'Experience (years)',
            number: true,
            required: false,
          ),
          _FormField(
            'branchId',
            'Branch ID',
            required: false,
            initial: '${_data['branches']?.firstOrNull?['id'] ?? ''}',
          ),
          const _FormField('branchName', 'Branch name', required: false),
        ], _createTeacherAccount);
      case 'attendance':
        await _markAttendance();
      case 'materials':
        await _uploadMaterial();
      case 'assignments':
        await _showForm(
          'Post assignment',
          [
            const _FormField('title', 'Assignment title'),
            const _FormField('description', 'Instructions'),
            const _FormField('subjectName', 'Subject'),
            _FormField(
              'batchId',
              'Batch ID',
              initial: '${_data['batches']?.firstOrNull?['id'] ?? ''}',
            ),
            _FormField(
              'batchName',
              'Batch name',
              initial: '${_data['batches']?.firstOrNull?['name'] ?? ''}',
            ),
            const _FormField('dueDate', 'Due date (YYYY-MM-DD)'),
            const _FormField('maxMarks', 'Maximum marks', number: true),
          ],
          (values) => HighStudyApiService.post('assignments', {
            ...values,
            'assignedByTeacherName': _user['name'],
          }),
        );
      case 'exams':
        await _createExam();
      case 'qna':
        if (_role == 'STUDENT') {
          await _askTeacher();
        } else {
          _showMessage('Select a question to answer it.');
        }
      case 'fees' || 'finance':
        await _collectFee();
      case 'ai':
        await _openAiTutor();
      case 'live':
        if (_role == 'TEACHER') {
          await _createLiveClass();
        } else {
          _showMessage(
            'Open a scheduled class and use Join live class to enter Google Meet.',
          );
        }
    }
  }

  Future<void> _showForm(
    String title,
    List<_FormField> fields,
    Future<dynamic> Function(Map<String, dynamic>) submit,
  ) async {
    final values = await showModalBottomSheet<Map<String, String>>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => _RecordFormSheet(title: title, fields: fields),
    );
    if (values == null) return;

    final payload = <String, dynamic>{};
    for (final field in fields) {
      final value = values[field.key]?.trim() ?? '';
      if (value.isEmpty) continue;
      if (field.number) {
        final number = num.tryParse(value);
        if (number == null) {
          _showMessage('${field.label} must be a number.');
          return;
        }
        payload[field.key] = number;
      } else {
        payload[field.key] = value;
      }
    }

    try {
      await submit(payload);
      await _refresh();
      _showMessage('$title saved.');
    } catch (error) {
      _showMessage('Could not save $title: $error');
    }
  }

  Future<void> _createExam() async {
    final batches = _visibleRecords('batches');
    if (batches.isEmpty) {
      _showMessage('Create a batch before publishing an assessment.');
      return;
    }

    final draft = await showModalBottomSheet<_ExamCreationDraft>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (context) => _ExamCreationSheet(batches: batches),
    );
    if (draft == null) return;

    final batch = batches
        .where((item) => item['id'] == draft.batchId)
        .firstOrNull;
    if (batch == null) {
      _showMessage('Choose an available batch before publishing.');
      return;
    }
    final totalMarks = draft.marksPerQuestion * draft.questions.length;
    if (draft.passingMarks < 0 || draft.passingMarks > totalMarks) {
      _showMessage('Passing marks must be between zero and $totalMarks.');
      return;
    }

    try {
      await HighStudyApiService.post('exams', {
        'title': draft.title,
        'courseName': batch['courseName'] ?? 'Course',
        'batchNames': [batch['name']],
        'totalQuestions': draft.questions.length,
        'totalMarks': totalMarks,
        'passingMarks': draft.passingMarks,
        'durationMinutes': draft.durationMinutes,
        'type': 'MOCK_TEST',
        'questions': [
          for (var index = 0; index < draft.questions.length; index++)
            {
              'id': 'question-${DateTime.now().microsecondsSinceEpoch}-$index',
              'subjectName': batch['courseName'] ?? 'General',
              'questionText': draft.questions[index].questionText,
              'options': [
                for (var optionIndex = 0; optionIndex < 4; optionIndex++)
                  {
                    'id': String.fromCharCode(65 + optionIndex),
                    'optionText': draft.questions[index].options[optionIndex],
                    'isCorrect':
                        optionIndex ==
                        draft.questions[index].correctOptionIndex,
                  },
              ],
              'explanation': '',
              'marks': draft.marksPerQuestion,
              'negativeMarks': draft.negativeMarks,
            },
        ],
      });
      await _refresh();
      _showMessage('Online assessment published.');
    } catch (error) {
      _showMessage('Could not publish the assessment: $error');
    }
  }

  Future<dynamic> _createStudentAccounts(Map<String, dynamic> values) async {
    final totalFee = values['totalFee'];
    if (totalFee is! int || totalFee < 0 || totalFee > 200000) {
      throw const HighStudyApiException(
        'Student fees must be a whole number between ₹0 and ₹2,00,000.',
      );
    }
    final studentRow = await HighStudyApiService.post('students', {
      for (final entry in values.entries)
        if (![
          'studentLoginId',
          'studentPassword',
          'parentLoginId',
          'parentPassword',
        ].contains(entry.key))
          entry.key: entry.value,
    });
    if (studentRow is! Map) {
      throw const HighStudyApiException(
        'The student was saved, but the server returned invalid profile data.',
      );
    }

    final row = Map<String, dynamic>.from(studentRow);
    final studentUserId = _newId('user-student');
    final parentUserId = _newId('user-parent');
    final studentId = row['id'] as String? ?? _newId('student');
    final now = DateTime.now().toIso8601String();
    final studentProfile = <String, dynamic>{
      'id': studentId,
      'userId': studentUserId,
      'enrollmentNumber': row['enrollmentNumber'],
      'fullName': values['fullName'],
      'email': values['email'],
      'phone': values['phone'],
      'dateOfBirth': values['dateOfBirth'] ?? '',
      'gender': values['gender'] ?? 'OTHER',
      'branchId': values['branchId'] ?? row['branchId'],
      'branchName': values['branchName'] ?? row['branchName'],
      'courseId': values['courseId'] ?? row['courseId'],
      'courseName': values['courseName'] ?? row['courseName'],
      'batchId': values['batchId'] ?? row['batchId'],
      'batchName': values['batchName'] ?? row['batchName'],
      'rollNumber': values['rollNumber'] ?? row['rollNumber'],
      'admissionDate': row['admissionDate'] ?? now.substring(0, 10),
      'parentUserId': parentUserId,
      'parentName': values['parentName'],
      'parentPhone': values['parentPhone'],
      'parentEmail': values['parentEmail'],
      'parentRelation': 'GUARDIAN',
      'attendanceRate': 100,
      'studyStreakDays': 0,
      'overallScorePercent': 0,
      'totalFee': totalFee,
      'feeBreakdown': [
        {'label': 'Tuition', 'amount': totalFee},
      ],
      'paidFee': 0,
      'pendingFee': totalFee,
      'status': 'ACTIVE',
    };
    final parentProfile = <String, dynamic>{
      'id': _newId('parent'),
      'userId': parentUserId,
      'fullName': values['parentName'],
      'email': values['parentEmail'],
      'phone': values['parentPhone'],
      'occupation': '',
      'address': '',
      'linkedStudents': [
        {
          'studentId': studentId,
          'enrollmentNumber': row['enrollmentNumber'],
          'studentName': values['fullName'],
          'batchName': values['batchName'] ?? row['batchName'],
          'branchName': values['branchName'] ?? row['branchName'],
          'attendancePercent': 100,
          'pendingFee': totalFee,
        },
      ],
    };

    try {
      await HighStudyApiService.postJson('admin/accounts', [
        {
          'id': studentUserId,
          'loginId': values['studentLoginId'],
          'password': values['studentPassword'],
          'role': 'STUDENT',
          'name': values['fullName'],
          'email': values['email'],
          'phone': values['phone'],
          'branchId': studentProfile['branchId'],
          'branchName': studentProfile['branchName'],
          'profiles': [
            {'role': 'STUDENT', 'profile': studentProfile},
          ],
        },
        {
          'id': parentUserId,
          'loginId': values['parentLoginId'],
          'password': values['parentPassword'],
          'role': 'PARENT',
          'name': values['parentName'],
          'email': values['parentEmail'],
          'phone': values['parentPhone'],
          'branchId': studentProfile['branchId'],
          'branchName': studentProfile['branchName'],
          'profiles': [
            {'role': 'PARENT', 'profile': parentProfile},
            {'role': 'STUDENT', 'profile': studentProfile},
          ],
        },
      ]);
    } catch (error) {
      await _refresh();
      throw HighStudyApiException(
        'The student roster entry was saved, but login account creation failed: $error',
      );
    }
    return row;
  }

  Future<dynamic> _createTeacherAccount(Map<String, dynamic> values) async {
    final teacherRow = await HighStudyApiService.post('teachers', {
      for (final entry in values.entries)
        if (entry.key != 'loginId' && entry.key != 'password')
          entry.key: entry.value,
    });
    if (teacherRow is! Map) {
      throw const HighStudyApiException(
        'The teacher was saved, but the server returned invalid profile data.',
      );
    }

    final row = Map<String, dynamic>.from(teacherRow);
    final userId = _newId('user-teacher');
    final profile = <String, dynamic>{
      'id': row['id'],
      'userId': userId,
      'employeeCode': row['employeeCode'],
      'fullName': values['fullName'],
      'email': values['email'],
      'phone': values['phone'],
      'specialization': values['specialization'],
      'qualification': values['qualifications'] ?? row['qualifications'],
      'experienceYears': values['experienceYears'] ?? row['experienceYears'],
      'assignedBranchIds': values['branchId'] is String
          ? [values['branchId']]
          : <String>[],
      'assignedSubjectIds': <String>[],
      'assignedSubjects': [values['specialization']],
      'assignedBatches': <Map<String, dynamic>>[],
      'rating': 5,
      'joiningDate': row['joiningDate'],
    };
    try {
      await HighStudyApiService.postJson('admin/accounts', [
        {
          'id': userId,
          'loginId': values['loginId'],
          'password': values['password'],
          'role': 'TEACHER',
          'name': values['fullName'],
          'email': values['email'],
          'phone': values['phone'],
          'branchId': values['branchId'],
          'branchName': values['branchName'],
          'profiles': [
            {'role': 'TEACHER', 'profile': profile},
          ],
        },
      ]);
    } catch (error) {
      await _refresh();
      throw HighStudyApiException(
        'The teacher roster entry was saved, but login account creation failed: $error',
      );
    }
    return row;
  }

  String _newId(String prefix) =>
      '$prefix-${DateTime.now().microsecondsSinceEpoch}';

  Future<void> _markAttendance() async {
    final availableStudents = _visibleRecords('students');
    if (availableStudents.isEmpty) {
      _showMessage('There are no students available to mark attendance.');
      return;
    }
    final batchId = availableStudents.first['batchId'] as String? ?? '';
    final students = availableStudents
        .where((student) => student['batchId'] == batchId)
        .toList();
    final batchName = students.first['batchName'] as String? ?? 'Current batch';
    final statuses = <String, String>{
      for (final student in students)
        if (student['id'] is String) student['id'] as String: 'PRESENT',
    };

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Mark attendance'),
          content: SizedBox(
            width: 420,
            child: ListView(
              shrinkWrap: true,
              children: students.take(60).map((student) {
                final id = student['id'] as String? ?? '';
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(student['fullName'] as String? ?? 'Student'),
                  subtitle: Text('Roll ${student['rollNumber'] ?? '—'}'),
                  trailing: DropdownButton<String>(
                    value: statuses[id] ?? 'PRESENT',
                    items: const [
                      DropdownMenuItem(
                        value: 'PRESENT',
                        child: Text('Present'),
                      ),
                      DropdownMenuItem(value: 'ABSENT', child: Text('Absent')),
                      DropdownMenuItem(value: 'LATE', child: Text('Late')),
                    ],
                    onChanged: (value) {
                      if (value != null) {
                        setDialogState(() => statuses[id] = value);
                      }
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Save attendance'),
            ),
          ],
        ),
      ),
    );
    if (confirmed != true) return;

    try {
      await HighStudyApiService.post('attendance/batch', {
        'batchId': batchId,
        'batchName': batchName,
        'markedByTeacherName': _user['name'],
        'records': students.take(60).map((student) {
          final id = student['id'] as String? ?? '';
          return {
            'studentId': id,
            'studentName': student['fullName'] ?? 'Student',
            'roll': student['rollNumber'] ?? '',
            'status': statuses[id] ?? 'PRESENT',
          };
        }).toList(),
      });
      await _refresh();
      _showMessage('Attendance saved.');
    } catch (error) {
      _showMessage('Could not save attendance: $error');
    }
  }

  Future<void> _submitAssignment(Map<String, dynamic> assignment) async {
    final student = _activeProfile();
    await _showForm(
      'Submit ${assignment['title'] ?? 'assignment'}',
      [
        const _FormField('attachmentUrl', 'Submission file URL'),
        const _FormField('remarks', 'Note to teacher', required: false),
      ],
      (values) => HighStudyApiService.post('submissions', {
        ...values,
        'assignmentId': assignment['id'],
        'studentId': student['id'] ?? _user['id'],
        'studentName': student['fullName'] ?? _user['name'],
      }),
    );
  }

  Future<void> _createLiveClass() async {
    final batches = _visibleRecords('batches');
    if (batches.isEmpty) {
      _showMessage('Create or assign a batch before scheduling a live class.');
      return;
    }
    await _showForm(
      'Schedule Google Meet live class',
      [
        const _FormField('subjectName', 'Class title / subject'),
        _FormField(
          'batchId',
          'Assign to batch',
          options: [
            for (final batch in batches)
              if (batch['id'] is String)
                _FormOption(
                  batch['id'] as String,
                  batch['name']?.toString() ?? 'Batch',
                ),
          ],
          emptyOptionsHint: 'Assign a batch before scheduling a class.',
          emptyOptionsError: 'No batches available',
        ),
        _FormField(
          'dayOfWeek',
          'Class date (YYYY-MM-DD)',
          initial: DateTime.now().toIso8601String().substring(0, 10),
        ),
        const _FormField('startTime', 'Start time'),
        const _FormField('endTime', 'End time'),
        const _FormField(
          'liveClassUrl',
          'Google Meet link (https://meet.google.com/...)',
        ),
      ],
      (values) {
        final batchId = values.remove('batchId') as String?;
        final batch = batches
            .where((item) => item['id'] == batchId)
            .firstOrNull;
        if (batch == null) {
          throw const HighStudyApiException('Choose an available batch.');
        }
        final meetUri = Uri.tryParse(values.remove('liveClassUrl') as String);
        if (meetUri == null ||
            meetUri.scheme != 'https' ||
            meetUri.host.toLowerCase() != 'meet.google.com') {
          throw const HighStudyApiException(
            'Enter a valid Google Meet link beginning with https://meet.google.com/.',
          );
        }
        return HighStudyApiService.post('timetable', {
          ...values,
          'batchId': batchId,
          'teacherName': _user['name'] ?? 'Teacher',
          'liveClassUrl': meetUri.toString(),
          'batchName': batch['name'],
        });
      },
    );
  }

  Future<void> _uploadMaterial() async {
    if (_role != 'TEACHER') {
      _showMessage('Only teacher accounts can upload study materials.');
      return;
    }

    final assignedBatches = (_activeProfile()['assignedBatches'] as List? ?? [])
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();

    if (assignedBatches.isEmpty) {
      _showMessage(
        'No batches are assigned to your teacher account. '
        'Please ask an administrator to assign your batches and subjects.',
      );
      return;
    }

    final visibleBatches = _visibleRecords('batches');
    final batchById = <String, Map<String, dynamic>>{
      for (final batch in visibleBatches)
        if ((batch['id']?.toString() ?? '').isNotEmpty)
          batch['id'].toString(): batch,
    };

    final subjectsResponse = await HighStudyApiService.get('subjects');

    if (!mounted) return;
    if (subjectsResponse is! List) {
      _showMessage('Could not load subjects. Please refresh and try again.');
      return;
    }

    final subjects = subjectsResponse
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();

    final subjectByName = <String, Map<String, dynamic>>{
      for (final subject in subjects)
        if ((subject['name']?.toString().trim() ?? '').isNotEmpty)
          subject['name'].toString().trim().toLowerCase(): subject,
    };

    final assignmentPairs = <Map<String, dynamic>>[];

    for (final assignment in assignedBatches) {
      final batchId = assignment['batchId']?.toString() ?? '';
      final subjectName = assignment['subjectName']?.toString().trim() ?? '';

      if (batchId.isEmpty || subjectName.isEmpty) continue;

      final batch = batchById[batchId];
      final subject = subjectByName[subjectName.toLowerCase()];

      if (batch == null || subject == null) continue;

      final subjectId = subject['id']?.toString() ?? '';
      if (subjectId.isEmpty) continue;

      assignmentPairs.add({
        'batchId': batchId,
        'batchName':
            batch['name']?.toString() ??
            assignment['batchName']?.toString() ??
            'Batch',
        'subjectId': subjectId,
        'subjectName': subject['name']?.toString() ?? subjectName,
      });
    }

    if (assignmentPairs.isEmpty) {
      _showMessage(
        'No valid batch and subject assignments were found. '
        'Please ask an administrator to verify your teacher assignments.',
      );
      return;
    }

    final pairOptions = <_FormOption>[
      for (var index = 0; index < assignmentPairs.length; index++)
        _FormOption(
          index.toString(),
          '${assignmentPairs[index]['batchName']} — '
          '${assignmentPairs[index]['subjectName']}',
        ),
    ];

    final values = await showModalBottomSheet<Map<String, String>>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => _RecordFormSheet(
        title: 'Publish study material',
        fields: [
          const _FormField('title', 'Title'),
          _FormField(
            'batchSubject',
            'Assigned batch and subject',
            options: pairOptions,
            emptyOptionsHint: 'No valid assignments available.',
          ),
          const _FormField('chapterName', 'Chapter', required: false),
          const _FormField(
            'type',
            'Material type',
            initial: 'PDF_NOTE',
            options: [
              _FormOption('PDF_NOTE', 'PDF Notes'),
              _FormOption('VIDEO_LECTURE', 'Video Lecture'),
              _FormOption('FORMULA_SHEET', 'Formula Sheet'),
              _FormOption('PRACTICE_SET', 'Practice Set'),
              _FormOption('RECORDED_CLASS', 'Recorded Class'),
            ],
          ),
          const _FormField('description', 'Description', required: false),
          const _FormField(
            'durationMinutes',
            'Duration in minutes',
            number: true,
            required: false,
          ),
        ],
      ),
    );

    if (values == null) return;

    final pairIndex = int.tryParse(values['batchSubject'] ?? '');
    if (pairIndex == null ||
        pairIndex < 0 ||
        pairIndex >= assignmentPairs.length) {
      _showMessage('Select a valid assigned batch and subject.');
      return;
    }

    final selectedPair = assignmentPairs[pairIndex];
    final title = values['title']?.trim() ?? '';
    final chapterName = values['chapterName']?.trim() ?? '';
    final description = values['description']?.trim() ?? '';
    final materialType = values['type']?.trim().toUpperCase() ?? 'PDF_NOTE';
    final durationText = values['durationMinutes']?.trim() ?? '';

    if (title.isEmpty) {
      _showMessage('A material title is required.');
      return;
    }

    num? durationMinutes;
    if (durationText.isNotEmpty) {
      durationMinutes = num.tryParse(durationText);
      if (durationMinutes == null ||
          !durationMinutes.isFinite ||
          durationMinutes < 0) {
        _showMessage('Duration must be a valid non-negative number.');
        return;
      }
    }

    final allowedExtensions =
        materialType == 'VIDEO_LECTURE' || materialType == 'RECORDED_CLASS'
        ? const ['mp4', 'mov', 'm4v', 'webm', 'mp3', 'm4a', 'wav']
        : const [
            'pdf',
            'doc',
            'docx',
            'ppt',
            'pptx',
            'txt',
            'csv',
            'png',
            'jpg',
            'jpeg',
          ];

    PlatformFile? file;

    try {
      file = await FilePicker.pickFile(
        dialogTitle: 'Choose study material to upload',
        type: FileType.custom,
        allowedExtensions: allowedExtensions,
      );
    } catch (error) {
      _showMessage('Could not open the file picker: $error');
      return;
    }

    if (file == null) return;

    late final int fileSize;

    try {
      fileSize = await file.length();
    } catch (error) {
      _showMessage('Could not read the selected file: $error');
      return;
    }

    if (fileSize > 2 * 1024 * 1024 * 1024) {
      _showMessage('Study material files must be 2 GB or smaller.');
      return;
    }

    final extension = file.name.contains('.')
        ? file.name.split('.').last.toLowerCase()
        : '';

    if (!allowedExtensions.contains(extension)) {
      _showMessage('Choose a supported file type for this material.');
      return;
    }

    try {
      final uploaded = await HighStudyApiService.uploadMaterialFile(
        file.readAsByteStream(),
        fileSize,
        file.name,
      );

      final record = <String, dynamic>{
        'id': 'material-${DateTime.now().microsecondsSinceEpoch}',
        'title': title,
        'description': description,
        'subjectId': selectedPair['subjectId'],
        'subjectName': selectedPair['subjectName'],
        'chapterId': '',
        'chapterName': chapterName,
        'batchIds': [selectedPair['batchId']],
        'type': materialType,
        'fileUrl': uploaded['fileUrl'],
        'fileSizeBytes': uploaded['fileSizeBytes'],
        'uploaderTeacherName': _user['name']?.toString() ?? '',
        'uploadedAt': DateTime.now().toUtc().toIso8601String(),
        'downloadCount': 0,
        if (durationMinutes != null) 'durationMinutes': durationMinutes,
      };

      await HighStudyApiService.postJson('materials/shared', [record]);

      await _refresh();
      _showMessage('Study material uploaded successfully.');
    } catch (error) {
      _showMessage('Could not upload the study material: $error');
    }
  }

  Future<void> _openLink(String value) async {
    final uri = Uri.tryParse(HighStudyApiService.resolveUrl(value));
    if (uri == null || !uri.hasScheme) {
      _showMessage('This link is invalid.');
      return;
    }

    try {
      final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!opened) _showMessage('No app could open this link.');
    } catch (error) {
      _showMessage('Could not open this link: $error');
    }
  }

  bool _isPdfMaterial(Map<String, dynamic> record) {
    final fileUrl = record['fileUrl']?.toString() ?? '';
    final uri = Uri.tryParse(fileUrl);
    return record['type'] == 'PDF_NOTE' ||
        (uri?.path.toLowerCase().endsWith('.pdf') ?? false);
  }

  Future<void> _openMaterial(Map<String, dynamic> record) async {
    final fileUrl = record['fileUrl'];
    if (fileUrl is! String || fileUrl.isEmpty) {
      _showMessage('This material has no valid file link.');
      return;
    }

    if (!_isPdfMaterial(record)) {
      await _openLink(fileUrl);
      return;
    }

    final uri = Uri.tryParse(fileUrl);
    final filename = uri?.pathSegments.lastOrNull;
    if (filename == null || filename.isEmpty) {
      _showMessage('This material has no valid PDF filename.');
      return;
    }

    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (_) => PdfViewerScreen.fromBytes(
          downloadBytes: () =>
              HighStudyApiService.downloadMaterialFile(filename),
          title: record['title']?.toString() ?? 'PDF document',
        ),
      ),
    );
  }

  Future<void> _openSharedFile(Map<String, dynamic> file) async {
    try {
      final fileId = file['id'];
      if (fileId is! String || fileId.isEmpty) {
        throw const HighStudyApiException('This file has no valid ID.');
      }
      final response = await HighStudyApiService.getSharedFileDownloadInfo(
        fileId,
      );
      final url = response['url'];
      final uri = url is String ? Uri.tryParse(url) : null;
      if (uri == null || !uri.hasScheme) {
        throw const HighStudyApiException(
          'The server returned an invalid file link.',
        );
      }
      final mimeType = file['mimeType']?.toString().toLowerCase() ?? '';
      final fileName = file['originalFileName']?.toString().toLowerCase() ?? '';
      if (mimeType == 'application/pdf' || fileName.endsWith('.pdf')) {
        if (!mounted) return;
        await Navigator.of(context).push<void>(
          MaterialPageRoute<void>(
            builder: (_) => PdfViewerScreen(
              uri: uri,
              title: file['originalFileName']?.toString() ?? 'PDF document',
            ),
          ),
        );
      } else {
        await _openLink(uri.toString());
      }
    } catch (error) {
      _showMessage('Could not open this shared file: $error');
    }
  }

  Future<void> _answerQuestion(Map<String, dynamic> question) async {
    await _showForm(
      'Answer student question',
      [const _FormField('answerText', 'Your answer')],
      (values) => HighStudyApiService.patch(
        'qa/questions/${Uri.encodeComponent(question['id'] as String)}/answer',
        values,
      ),
    );
  }

  Future<void> _evaluateSubmission(Map<String, dynamic> submission) async {
    await _showForm(
      'Evaluate submission',
      [
        const _FormField('obtainedMarks', 'Marks awarded', number: true),
        const _FormField('teacherFeedback', 'Feedback', required: false),
      ],
      (values) => HighStudyApiService.patch(
        'submissions/${Uri.encodeComponent(submission['id'] as String)}/evaluate',
        values,
      ),
    );
  }

  Future<void> _askTeacher() async {
    final teachers = _data['questionTeachers'] ?? [];
    if (teachers.isEmpty) {
      _showMessage('No teachers are available for questions.');
      return;
    }
    String? teacherId = teachers.first['userId'] as String?;
    String? subject =
        (teachers.first['subjects'] as List?)?.firstOrNull as String?;
    final questionController = TextEditingController();

    final submitted = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialogState) {
          final teacher = teachers.firstWhere(
            (item) => item['userId'] == teacherId,
            orElse: () => teachers.first,
          );
          final subjects = (teacher['subjects'] as List? ?? []).cast<String>();
          if (subject == null || !subjects.contains(subject)) {
            subject = subjects.firstOrNull;
          }
          return AlertDialog(
            title: const Text('Ask your teacher'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: teacherId,
                  decoration: const InputDecoration(labelText: 'Teacher'),
                  items: teachers
                      .map(
                        (item) => DropdownMenuItem<String>(
                          value: item['userId'] as String,
                          child: Text(item['name'] as String? ?? 'Teacher'),
                        ),
                      )
                      .toList(),
                  onChanged: (value) => setDialogState(() {
                    teacherId = value;
                    subject = null;
                  }),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: subject,
                  decoration: const InputDecoration(labelText: 'Subject'),
                  items: subjects
                      .map(
                        (value) => DropdownMenuItem<String>(
                          value: value,
                          child: Text(value),
                        ),
                      )
                      .toList(),
                  onChanged: (value) => setDialogState(() => subject = value),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: questionController,
                  minLines: 3,
                  maxLines: 6,
                  decoration: const InputDecoration(
                    labelText: 'Your question',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Send'),
              ),
            ],
          );
        },
      ),
    );
    if (submitted != true) {
      questionController.dispose();
      return;
    }
    try {
      await HighStudyApiService.post('qa/questions', {
        'teacherUserId': teacherId,
        'subjectName': subject,
        'questionText': questionController.text.trim(),
      });
      await _refresh();
      _showMessage('Question sent.');
    } catch (error) {
      _showMessage('Could not send your question: $error');
    } finally {
      questionController.dispose();
    }
  }

  Future<void> _collectFee() async {
    final student = await _chooseFeeStudent();
    if (student == null) {
      if ((_data['students'] ?? []).isEmpty) {
        _showMessage('No student account is available for a fee payment.');
      }
      return;
    }
    if (student['id'] == null) {
      _showMessage('No student account is available for a fee payment.');
      return;
    }
    await _showForm(
      'Record fee payment',
      [
        const _FormField('amount', 'Amount', number: true),
        const _FormField(
          'paymentMethod',
          'Payment method (UPI, CASH, etc.)',
          initial: 'UPI',
        ),
        const _FormField(
          'feeType',
          'Installment type',
          initial: 'FIRST_INSTALLMENT',
        ),
      ],
      (values) => HighStudyApiService.post('fees/collect', {
        ...values,
        'studentId': student['id'],
      }),
    );
  }

  Future<Map<String, dynamic>?> _chooseFeeStudent() async {
    final students = _visibleRecords('students');
    final profile = _activeProfile();
    final allowedStudentIds = <String>{};

    if (_role == 'STUDENT' && profile['id'] is String) {
      allowedStudentIds.add(profile['id'] as String);
    } else if (_role == 'PARENT') {
      final linkedStudents = profile['linkedStudents'];
      if (linkedStudents is List) {
        for (final linked in linkedStudents.whereType<Map>()) {
          final id = linked['studentId'];
          if (id is String) allowedStudentIds.add(id);
        }
      }
    }

    final eligible = allowedStudentIds.isEmpty
        ? students
        : students
              .where((student) => allowedStudentIds.contains(student['id']))
              .toList();
    if (eligible.isEmpty) return null;
    if (eligible.length == 1) return eligible.first;

    return showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              'Choose student',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 10),
            ...eligible.map(
              (student) => ListTile(
                leading: const CircleAvatar(child: Icon(Icons.school_outlined)),
                title: Text(student['fullName'] as String? ?? 'Student'),
                subtitle: Text(student['enrollmentNumber'] as String? ?? ''),
                onTap: () => Navigator.pop(context, student),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _launchExam(Map<String, dynamic> exam) async {
    final questions = (exam['questions'] as List? ?? [])
        .whereType<Map>()
        .map((value) => Map<String, dynamic>.from(value))
        .toList();
    if (questions.isEmpty) {
      _showMessage('This exam does not have any questions yet.');
      return;
    }
    final answers = await Navigator.of(context).push<Map<String, String>>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (context) =>
            _ExamRunnerScreen(exam: exam, questions: questions),
      ),
    );
    if (answers == null) return;
    try {
      await HighStudyApiService.post('exams/submit', {
        'examId': exam['id'],
        'studentId': _activeProfile()['id'] ?? _user['id'],
        'studentName': _activeProfile()['fullName'] ?? _user['name'],
        'answers': answers,
      });
      await _refresh();
      _showMessage('Exam submitted. Your result is available in performance.');
    } catch (error) {
      _showMessage('Could not submit the exam: $error');
    }
  }

  Future<void> _openAiTutor() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (context) => _AiTutorSheet(
        studentName:
            _activeProfile()['fullName'] as String? ??
            _user['name'] as String? ??
            'Student',
      ),
    );
  }

  Future<void> _showAnnouncements() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: SizedBox(
          height: MediaQuery.sizeOf(context).height * .75,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text(
                'Institutional notices',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 12),
              if ((_data['announcements'] ?? []).isEmpty)
                _emptyState(
                  'No active notices',
                  'New notices will appear here.',
                ),
              ..._recordCards('announcements', _data['announcements'] ?? []),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _confirmClearData() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Clear institute data?'),
        content: const Text(
          'This removes shared institute records for every signed-in user. This action cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Clear data'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await HighStudyApiService.post('db/clear', {});
      await _refresh();
      _showMessage('Institute data cleared.');
    } catch (error) {
      _showMessage('Could not clear institute data: $error');
    }
  }

  Future<void> _showMessage(String message) async {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  Map<String, dynamic> _activeProfile() {
    final profiles = widget.account['profiles'];
    if (profiles is List) {
      for (final entry in profiles.whereType<Map>()) {
        if (entry['role'] == _role && entry['profile'] is Map) {
          return Map<String, dynamic>.from(entry['profile'] as Map);
        }
      }
    }
    return {};
  }

  String _profileSubtitle(Map<String, dynamic> profile) {
    final course = profile['courseName'] ?? profile['specialization'];
    final batch = profile['batchName'];
    final branch = profile['branchName'];
    return [
      course,
      batch,
      branch,
    ].where((value) => value is String && value.isNotEmpty).join(' • ');
  }

  String? _actionLabel(String tabId) {
    if (tabId == 'attendance') return 'Mark';
    if (tabId == 'materials' && _role == 'TEACHER') return 'Upload material';
    if (tabId == 'live' && _role == 'TEACHER') return 'Schedule class';
    if (tabId == 'qna' && _role == 'STUDENT') return 'Ask';
    if (tabId == 'ai' && _role == 'STUDENT') return 'Ask AI';
    if (tabId == 'fees' || tabId == 'finance') {
      if (_role == 'STUDENT' || _role == 'PARENT') return 'Pay fee';
      if (_role == 'BRANCH_ADMIN' || _role == 'INSTITUTE_ADMIN') {
        return 'Record payment';
      }
      return null;
    }
    if (_role == 'SUPER_ADMIN' || _role == 'INSTITUTE_ADMIN') {
      return const {
        'branches': 'Add',
        'courses': 'Add',
        'batches': 'Add',
        'students': 'Admit',
        'teachers': 'Add',
      }[tabId];
    }
    if (_role == 'BRANCH_ADMIN') {
      return const {'batches': 'Add', 'students': 'Admit'}[tabId];
    }
    if (_role == 'TEACHER') {
      return const {
        'batches': null,
        'assignments': 'Create',
        'exams': 'Create',
      }[tabId];
    }
    return null;
  }

  String _dataKeyForTab(String id) => switch (id) {
    'live' => 'timetable',
    'mylearning' => 'materials',
    'qna' => 'questions',
    'performance' => 'attempts',
    'audit' => 'audit',
    'finance' => 'fees',
    _ => id,
  };

  String _recordTitle(String key, Map<String, dynamic> record) {
    final fields = switch (key) {
      'sharedFiles' => ['originalFileName'],
      'branches' => ['name'],
      'courses' => ['name'],
      'batches' => ['name', 'batchName'],
      'students' || 'deletedStudents' => ['fullName', 'studentName'],
      'teachers' => ['fullName', 'name'],
      'attendance' => ['studentName', 'date'],
      'materials' => ['title'],
      'assignments' => ['title'],
      'submissions' => ['studentName', 'assignmentId'],
      'exams' => ['title'],
      'attempts' => ['examTitle'],
      'fees' => ['receiptNumber', 'studentName'],
      'announcements' => ['title'],
      'audit' => ['action'],
      'timetable' => ['subjectName', 'dayOfWeek'],
      'questions' => ['questionText'],
      _ => ['name', 'title', 'id'],
    };
    for (final field in fields) {
      final value = record[field];
      if (value is String && value.isNotEmpty) return value;
    }
    return key == 'questions' ? 'Student question' : _sectionName(key);
  }

  String _recordSubtitle(String key, Map<String, dynamic> record) {
    if (key == 'sharedFiles') {
      final bytes = _number(record['fileSizeBytes']);
      final size = bytes >= 1024 * 1024
          ? '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB'
          : '${(bytes / 1024).toStringAsFixed(0)} KB';
      final mimeType = record['mimeType']?.toString();
      final foldersById = {
        for (final folder in _data['sharedFolders'] ?? [])
          if (folder['id'] is String) folder['id'] as String: folder,
      };
      final folderPath = <String>[];
      final seenFolders = <String>{};
      var folderId = record['folderId'];
      while (folderId is String && seenFolders.add(folderId)) {
        final folder = foldersById[folderId];
        if (folder == null) break;
        folderPath.insert(0, folder['name']?.toString() ?? 'Folder');
        folderId = folder['parentFolderId'];
      }
      return [
        folderPath.isEmpty ? 'Shared resources' : folderPath.join(' / '),
        if (mimeType != null && mimeType.isNotEmpty) mimeType,
        size,
      ].join(' • ');
    }
    final fields = switch (key) {
      'branches' => ['city', 'code', 'totalStudents'],
      'courses' => ['targetExam', 'durationMonths'],
      'batches' => ['courseName', 'timing'],
      'students' || 'deletedStudents' => ['batchName', 'enrollmentNumber'],
      'teachers' => ['specialization', 'branchName'],
      'attendance' => ['status', 'batchName'],
      'materials' => ['subjectName', 'type'],
      'assignments' => ['subjectName', 'dueDate'],
      'submissions' => ['submittedAt', 'status'],
      'exams' => ['status', 'durationMinutes'],
      'attempts' => ['submittedAt', 'percentage'],
      'fees' => ['paymentDate', 'amount'],
      'announcements' => ['publishedAt', 'priority'],
      'audit' => ['actorName', 'timestamp'],
      'timetable' => ['dayOfWeek', 'startTime', 'teacherName'],
      'questions' => ['teacherName', 'subjectName'],
      _ => ['description'],
    };
    return fields
        .map((field) => record[field])
        .where((value) => value != null && value.toString().isNotEmpty)
        .map(_formatValue)
        .join(' • ');
  }

  IconData _iconForData(String key) => switch (key) {
    'branches' => Icons.apartment_outlined,
    'courses' => Icons.menu_book_outlined,
    'batches' => Icons.groups_outlined,
    'students' || 'deletedStudents' => Icons.school_outlined,
    'teachers' => Icons.co_present_outlined,
    'attendance' => Icons.event_available_outlined,
    'materials' || 'sharedFiles' => Icons.folder_open_outlined,
    'assignments' || 'submissions' => Icons.assignment_outlined,
    'exams' || 'attempts' => Icons.quiz_outlined,
    'fees' => Icons.payments_outlined,
    'announcements' => Icons.campaign_outlined,
    'audit' => Icons.receipt_long_outlined,
    'timetable' => Icons.calendar_month_outlined,
    'questions' => Icons.forum_outlined,
    _ => Icons.article_outlined,
  };

  String _sectionName(String key) => switch (key) {
    'branches' => 'Branches',
    'courses' => 'Courses & curriculum',
    'batches' => 'Batches',
    'students' => 'Students',
    'deletedStudents' => 'Deleted Students',
    'teachers' => 'Teachers',
    'attendance' => 'Attendance',
    'materials' => 'Study materials',
    'sharedFiles' => 'Files shared by your teachers',
    'assignments' => 'Assignments',
    'submissions' => 'Submissions',
    'exams' => 'Examinations',
    'attempts' => 'Exam results',
    'fees' => 'Fee records',
    'announcements' => 'Announcements',
    'audit' => 'Security & audit logs',
    'timetable' => 'Timetable',
    'questions' => 'Teacher Q&A',
    _ => _humanize(key),
  };

  String _humanize(String value) => value
      .replaceAllMapped(RegExp(r'([A-Z])'), (match) => ' ${match[1]}')
      .replaceAll('_', ' ')
      .split(' ')
      .where((part) => part.isNotEmpty)
      .map((part) => '${part[0].toUpperCase()}${part.substring(1)}')
      .join(' ');

  String _formatValue(Object? value) {
    if (value is Map || value is List) return value.toString();
    if (value is num && value.abs() >= 10000) return _currency(value);
    return value?.toString() ?? '—';
  }

  String _currency(Object? value) {
    final amount = _number(value);
    return '₹${amount.toStringAsFixed(0)}';
  }

  double _number(Object? value) => value is num
      ? value.toDouble()
      : double.tryParse(value?.toString() ?? '') ?? 0;

  static Map<String, dynamic> _asMap(Object? value) {
    if (value is Map<String, dynamic>) return value;
    if (value is Map) return Map<String, dynamic>.from(value);
    return {};
  }
}

List<_WorkspaceTab> _tabsForRole(String role) {
  switch (role) {
    case 'SUPER_ADMIN':
      return const [
        _WorkspaceTab('overview', 'Overview', Icons.dashboard_outlined),
        _WorkspaceTab('courses', 'Courses', Icons.menu_book_outlined),
        _WorkspaceTab('batches', 'Batches', Icons.calendar_month_outlined),
        _WorkspaceTab('students', 'Students', Icons.school_outlined),
        _WorkspaceTab(
          'deletedStudents',
          'Deleted Students',
          Icons.delete_sweep_outlined,
        ),
        _WorkspaceTab('teachers', 'Teachers', Icons.co_present_outlined),
        _WorkspaceTab('finance', 'Finance', Icons.payments_outlined),
        _WorkspaceTab('audit', 'Audit logs', Icons.receipt_long_outlined),
        _WorkspaceTab('files', 'File Manager', Icons.folder_copy_outlined),
        _WorkspaceTab('profile', 'Profile', Icons.person_outline_rounded),
      ];
    case 'INSTITUTE_ADMIN':
      return const [
        _WorkspaceTab('overview', 'Overview', Icons.dashboard_outlined),
        _WorkspaceTab('branches', 'Branches', Icons.apartment_outlined),
        _WorkspaceTab('courses', 'Courses', Icons.menu_book_outlined),
        _WorkspaceTab('batches', 'Batches', Icons.calendar_month_outlined),
        _WorkspaceTab('students', 'Students', Icons.school_outlined),
        _WorkspaceTab(
          'deletedStudents',
          'Deleted Students',
          Icons.delete_sweep_outlined,
        ),
        _WorkspaceTab('teachers', 'Teachers', Icons.co_present_outlined),
        _WorkspaceTab('finance', 'Finance', Icons.payments_outlined),
        _WorkspaceTab('audit', 'Audit logs', Icons.receipt_long_outlined),
        _WorkspaceTab('files', 'File Manager', Icons.folder_copy_outlined),
        _WorkspaceTab('profile', 'Profile', Icons.person_outline_rounded),
      ];
    case 'BRANCH_ADMIN':
      return const [
        _WorkspaceTab('overview', 'Overview', Icons.dashboard_outlined),
        _WorkspaceTab('batches', 'Batches', Icons.calendar_month_outlined),
        _WorkspaceTab('students', 'Students', Icons.school_outlined),
        _WorkspaceTab(
          'deletedStudents',
          'Deleted Students',
          Icons.delete_sweep_outlined,
        ),
        _WorkspaceTab(
          'attendance',
          'Attendance',
          Icons.event_available_outlined,
        ),
        _WorkspaceTab('fees', 'Fees', Icons.payments_outlined),
        _WorkspaceTab('files', 'File Manager', Icons.folder_copy_outlined),
        _WorkspaceTab('profile', 'Profile', Icons.person_outline_rounded),
      ];
    case 'TEACHER':
      return const [
        _WorkspaceTab('overview', 'Overview', Icons.dashboard_outlined),
        _WorkspaceTab('batches', 'My batches', Icons.groups_outlined),
        _WorkspaceTab(
          'attendance',
          'Attendance',
          Icons.event_available_outlined,
        ),
        _WorkspaceTab('materials', 'Materials', Icons.folder_open_outlined),
        _WorkspaceTab('files', 'File Manager', Icons.folder_copy_outlined),
        _WorkspaceTab('live', 'Live classes', Icons.video_call_outlined),
        _WorkspaceTab('assignments', 'Assignments', Icons.assignment_outlined),
        _WorkspaceTab('exams', 'Exams', Icons.quiz_outlined),
        _WorkspaceTab('qna', 'Student Q&A', Icons.forum_outlined),
        _WorkspaceTab(
          'support',
          'Help & Support',
          Icons.support_agent_outlined,
        ),
        _WorkspaceTab('profile', 'Profile', Icons.person_outline_rounded),
      ];
    case 'STUDENT':
      return const [
        _WorkspaceTab('overview', 'Overview', Icons.dashboard_outlined),
        _WorkspaceTab('courses', 'Courses', Icons.menu_book_outlined),
        _WorkspaceTab('files', 'File Manager', Icons.folder_copy_outlined),
        _WorkspaceTab('materials', 'Materials', Icons.folder_open_outlined),
        _WorkspaceTab('exams', 'Exams', Icons.quiz_outlined),
        _WorkspaceTab('assignments', 'Assignments', Icons.assignment_outlined),
        _WorkspaceTab('live', 'Live classes', Icons.video_call_outlined),
        _WorkspaceTab('qna', 'Ask a teacher', Icons.forum_outlined),
        _WorkspaceTab('ai', 'AI tutor', Icons.auto_awesome_outlined),
        _WorkspaceTab('fees', 'Fees', Icons.payments_outlined),
        _WorkspaceTab('performance', 'Results', Icons.bar_chart_outlined),
        _WorkspaceTab(
          'support',
          'Help & Support',
          Icons.support_agent_outlined,
        ),
        _WorkspaceTab('profile', 'Profile', Icons.person_outline_rounded),
      ];
    case 'PARENT':
      return const [
        _WorkspaceTab('overview', 'Overview', Icons.dashboard_outlined),
        _WorkspaceTab(
          'attendance',
          'Attendance',
          Icons.event_available_outlined,
        ),
        _WorkspaceTab('performance', 'Performance', Icons.bar_chart_outlined),
        _WorkspaceTab('fees', 'Fees', Icons.payments_outlined),
        _WorkspaceTab(
          'support',
          'Help & Support',
          Icons.support_agent_outlined,
        ),
        _WorkspaceTab('profile', 'Profile', Icons.person_outline_rounded),
      ];
    default:
      return const [
        _WorkspaceTab('overview', 'Overview', Icons.dashboard_outlined),
        _WorkspaceTab('profile', 'Profile', Icons.person_outline_rounded),
      ];
  }
}

List<_WorkspaceTab> _primaryTabsForRole(String role) {
  final tabs = _tabsForRole(role);
  final preferredIds = switch (role) {
    'SUPER_ADMIN' => ['overview', 'courses', 'students', 'finance', 'profile'],
    'INSTITUTE_ADMIN' => [
      'overview',
      'branches',
      'students',
      'finance',
      'profile',
    ],
    'BRANCH_ADMIN' => ['overview', 'students', 'attendance', 'fees', 'profile'],
    'TEACHER' => ['overview', 'files', 'materials', 'live', 'support'],
    'STUDENT' => ['overview', 'files', 'materials', 'exams', 'support'],
    'PARENT' => ['overview', 'attendance', 'performance', 'fees', 'support'],
    _ => ['overview', 'profile'],
  };
  return tabs.where((tab) => preferredIds.contains(tab.id)).toList();
}

String _roleLabel(String role) => switch (role) {
  'SUPER_ADMIN' => 'Super Admin',
  'INSTITUTE_ADMIN' => 'Institute Admin',
  'BRANCH_ADMIN' => 'Branch Admin',
  'TEACHER' => 'Teacher workspace',
  'STUDENT' => 'Student workspace',
  'PARENT' => 'Parent workspace',
  _ => 'Workspace',
};

class _WorkspaceTab {
  const _WorkspaceTab(this.id, this.label, this.icon);

  final String id;
  final String label;
  final IconData icon;
}

class _MetricValue {
  const _MetricValue(this.label, this.value, this.icon);

  final String label;
  final String value;
  final IconData icon;
}

class _ProfileSetupPreviewScreen extends StatelessWidget {
  const _ProfileSetupPreviewScreen({
    required this.name,
    required this.email,
    required this.phone,
  });

  final String name;
  final String email;
  final String phone;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Profile setup')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const LearningSpacePrototypeNotice(
            message:
                'Preview only: profile editing is not connected to the institute account service. Changes will not be saved.',
          ),
          const SizedBox(height: 20),
          TextFormField(
            initialValue: name,
            readOnly: true,
            decoration: const InputDecoration(
              labelText: 'Full name',
              prefixIcon: Icon(Icons.person_outline_rounded),
            ),
          ),
          const SizedBox(height: 14),
          TextFormField(
            initialValue: email,
            readOnly: true,
            decoration: const InputDecoration(
              labelText: 'Email',
              prefixIcon: Icon(Icons.email_outlined),
            ),
          ),
          const SizedBox(height: 14),
          TextFormField(
            initialValue: phone,
            readOnly: true,
            decoration: const InputDecoration(
              labelText: 'Phone',
              prefixIcon: Icon(Icons.phone_outlined),
            ),
          ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: () => showDialog<void>(
              context: context,
              builder: (context) => AlertDialog(
                title: const Text('Profile editing is not connected'),
                content: const Text(
                  'Please contact your institute administrator to update your account details.',
                ),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(context),
                    child: const Text('OK'),
                  ),
                ],
              ),
            ),
            child: const Text('Preview profile setup'),
          ),
        ],
      ),
    );
  }
}

class _FormField {
  const _FormField(
    this.key,
    this.label, {
    this.initial = '',
    this.required = true,
    this.number = false,
    this.secret = false,
    this.options,
    this.emptyOptionsHint = 'No options available.',
    this.emptyOptionsError = 'No options available',
  });

  final String key;
  final String label;
  final String initial;
  final bool required;
  final bool number;
  final bool secret;
  final List<_FormOption>? options;
  final String emptyOptionsHint;
  final String emptyOptionsError;
}

class _FormOption {
  const _FormOption(this.value, this.label);

  final String value;
  final String label;
}

class _ExamCreationDraft {
  const _ExamCreationDraft({
    required this.title,
    required this.batchId,
    required this.marksPerQuestion,
    required this.passingMarks,
    required this.durationMinutes,
    required this.negativeMarks,
    required this.questions,
  });

  final String title;
  final String batchId;
  final num marksPerQuestion;
  final num passingMarks;
  final num durationMinutes;
  final num negativeMarks;
  final List<ImportedExamQuestion> questions;
}

class _ExamQuestionFields {
  _ExamQuestionFields([ImportedExamQuestion? question])
    : questionText = TextEditingController(text: question?.questionText ?? ''),
      options = [
        for (var index = 0; index < 4; index++)
          TextEditingController(
            text: question != null && index < question.options.length
                ? question.options[index]
                : '',
          ),
      ],
      correctOptionIndex = question?.correctOptionIndex;

  final TextEditingController questionText;
  final List<TextEditingController> options;
  int? correctOptionIndex;

  ImportedExamQuestion toQuestion() => ImportedExamQuestion(
    questionText: questionText.text.trim(),
    options: options.map((option) => option.text.trim()).toList(),
    correctOptionIndex: correctOptionIndex,
  );

  void dispose() {
    questionText.dispose();
    for (final option in options) {
      option.dispose();
    }
  }
}

class _ExamCreationSheet extends StatefulWidget {
  const _ExamCreationSheet({required this.batches});

  final List<Map<String, dynamic>> batches;

  @override
  State<_ExamCreationSheet> createState() => _ExamCreationSheetState();
}

class _ExamCreationSheetState extends State<_ExamCreationSheet> {
  final _formKey = GlobalKey<FormState>();
  final _titleController = TextEditingController();
  final _marksController = TextEditingController(text: '4');
  final _passingMarksController = TextEditingController(text: '1');
  final _durationController = TextEditingController(text: '45');
  final _negativeMarksController = TextEditingController(text: '0');
  final List<_ExamQuestionFields> _questions = [_ExamQuestionFields()];
  late String? _batchId = widget.batches
      .where((batch) => batch['id'] is String)
      .map((batch) => batch['id'] as String)
      .firstOrNull;
  bool _isImporting = false;
  String? _errorMessage;

  @override
  void dispose() {
    _titleController.dispose();
    _marksController.dispose();
    _passingMarksController.dispose();
    _durationController.dispose();
    _negativeMarksController.dispose();
    for (final question in _questions) {
      question.dispose();
    }
    super.dispose();
  }

  Future<void> _importQuestionsPdf() async {
    PlatformFile? file;
    try {
      file = await FilePicker.pickFile(
        dialogTitle: 'Import exam questions from PDF',
        type: FileType.custom,
        allowedExtensions: const ['pdf'],
      );
    } catch (error) {
      if (mounted) {
        setState(
          () => _errorMessage = 'Could not open the file picker: $error',
        );
      }
      return;
    }
    if (!mounted) return;
    if (file == null) return;
    final extension = file.name.split('.').last.toLowerCase();
    if (extension != 'pdf') {
      setState(() => _errorMessage = 'Choose a PDF file.');
      return;
    }
    setState(() {
      _isImporting = true;
      _errorMessage = null;
    });
    try {
      if (await file.length() > 20 * 1024 * 1024) {
        throw const FormatException('PDF files must be 20 MB or smaller.');
      }
      final imported = await QuestionPdfService.parsePdf(
        await file.readAsBytes(),
      );
      setState(() {
        for (final question in _questions) {
          question.dispose();
        }
        _questions
          ..clear()
          ..addAll(imported.map(_ExamQuestionFields.new));
      });
    } catch (error) {
      if (mounted) setState(() => _errorMessage = error.toString());
    } finally {
      if (mounted) setState(() => _isImporting = false);
    }
  }

  void _publish() {
    if (!_formKey.currentState!.validate()) return;
    if (_questions.isEmpty) {
      setState(() => _errorMessage = 'Add at least one question.');
      return;
    }
    if (_questions.any((question) => question.correctOptionIndex == null)) {
      setState(
        () => _errorMessage = 'Choose the correct answer for each question.',
      );
      return;
    }

    final marks = num.parse(_marksController.text.trim());
    final passingMarks = num.parse(_passingMarksController.text.trim());
    final duration = num.parse(_durationController.text.trim());
    final negativeMarks = num.parse(_negativeMarksController.text.trim());
    if (marks <= 0 || duration <= 0 || negativeMarks < 0) {
      setState(
        () => _errorMessage =
            'Marks and duration must be positive; negative marks cannot be below zero.',
      );
      return;
    }
    Navigator.pop(
      context,
      _ExamCreationDraft(
        title: _titleController.text.trim(),
        batchId: _batchId!,
        marksPerQuestion: marks,
        passingMarks: passingMarks,
        durationMinutes: duration,
        negativeMarks: negativeMarks,
        questions: _questions.map((question) => question.toQuestion()).toList(),
      ),
    );
  }

  String? _requiredNumber(
    String? value, {
    required String label,
    bool allowZero = false,
  }) {
    final number = num.tryParse(value?.trim() ?? '');
    if (number == null) return 'Enter $label';
    if (allowZero ? number < 0 : number <= 0) {
      return '$label must be ${allowZero ? 'zero or greater' : 'greater than zero'}';
    }
    return null;
  }

  @override
  Widget build(BuildContext context) => SizedBox(
    height: MediaQuery.sizeOf(context).height * .9,
    child: Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  'Create online assessment',
                  style: Theme.of(
                    context,
                  ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
                ),
              ),
              OutlinedButton.icon(
                onPressed: _isImporting ? null : _importQuestionsPdf,
                icon: _isImporting
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.picture_as_pdf_outlined),
                label: Text(_isImporting ? 'Reading PDF' : 'Import PDF'),
              ),
            ],
          ),
        ),
        if (_isImporting) const LinearProgressIndicator(),
        Expanded(
          child: Form(
            key: _formKey,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
              children: [
                TextFormField(
                  controller: _titleController,
                  decoration: const InputDecoration(
                    labelText: 'Exam title',
                    border: OutlineInputBorder(),
                  ),
                  validator: (value) => value == null || value.trim().isEmpty
                      ? 'Enter an exam title'
                      : null,
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: _batchId,
                  decoration: const InputDecoration(
                    labelText: 'Assign to batch',
                    border: OutlineInputBorder(),
                  ),
                  items: [
                    for (final batch in widget.batches)
                      if (batch['id'] is String)
                        DropdownMenuItem(
                          value: batch['id'] as String,
                          child: Text(
                            '${batch['name'] ?? 'Batch'} · ${batch['courseName'] ?? ''}',
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                  ],
                  validator: (value) =>
                      value == null || value.isEmpty ? 'Choose a batch' : null,
                  onChanged: (value) => setState(() => _batchId = value),
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    _examNumberField(
                      controller: _marksController,
                      label: 'Marks per question',
                      validator: (value) =>
                          _requiredNumber(value, label: 'marks'),
                    ),
                    _examNumberField(
                      controller: _passingMarksController,
                      label: 'Passing marks',
                      validator: (value) => _requiredNumber(
                        value,
                        label: 'passing marks',
                        allowZero: true,
                      ),
                    ),
                    _examNumberField(
                      controller: _durationController,
                      label: 'Duration (minutes)',
                      validator: (value) =>
                          _requiredNumber(value, label: 'duration'),
                    ),
                    _examNumberField(
                      controller: _negativeMarksController,
                      label: 'Negative marks',
                      validator: (value) => _requiredNumber(
                        value,
                        label: 'negative marks',
                        allowZero: true,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Text(
                  'Review imported questions and select each correct answer before publishing.',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 10),
                for (var index = 0; index < _questions.length; index++)
                  _questionCard(index),
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    onPressed: () =>
                        setState(() => _questions.add(_ExamQuestionFields())),
                    icon: const Icon(Icons.add),
                    label: const Text('Add question'),
                  ),
                ),
                if (_errorMessage != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      _errorMessage!,
                      style: TextStyle(
                        color: Theme.of(context).colorScheme.error,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 10, 20, 16),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Cancel'),
              ),
              const SizedBox(width: 8),
              FilledButton.icon(
                onPressed: _isImporting ? null : _publish,
                icon: const Icon(Icons.publish_outlined),
                label: const Text('Publish exam'),
              ),
            ],
          ),
        ),
      ],
    ),
  );

  Widget _examNumberField({
    required TextEditingController controller,
    required String label,
    required String? Function(String?) validator,
  }) => SizedBox(
    width: 160,
    child: TextFormField(
      controller: controller,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      decoration: InputDecoration(
        labelText: label,
        border: const OutlineInputBorder(),
      ),
      validator: validator,
    ),
  );

  Widget _questionCard(int index) {
    final question = _questions[index];
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Question ${index + 1}',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
                if (_questions.length > 1)
                  IconButton(
                    tooltip: 'Remove question',
                    onPressed: () => setState(() {
                      _questions.removeAt(index).dispose();
                    }),
                    icon: const Icon(Icons.delete_outline),
                  ),
              ],
            ),
            TextFormField(
              controller: question.questionText,
              minLines: 2,
              maxLines: 4,
              decoration: const InputDecoration(
                labelText: 'Question',
                border: OutlineInputBorder(),
              ),
              validator: (value) => value == null || value.trim().isEmpty
                  ? 'Enter question text'
                  : null,
            ),
            const SizedBox(height: 10),
            for (var optionIndex = 0; optionIndex < 4; optionIndex++) ...[
              TextFormField(
                controller: question.options[optionIndex],
                decoration: InputDecoration(
                  labelText: 'Option ${String.fromCharCode(65 + optionIndex)}',
                  border: const OutlineInputBorder(),
                ),
                validator: (value) => value == null || value.trim().isEmpty
                    ? 'Complete all four options'
                    : null,
              ),
              const SizedBox(height: 8),
            ],
            DropdownButtonFormField<int>(
              initialValue: question.correctOptionIndex,
              decoration: const InputDecoration(
                labelText: 'Correct answer',
                border: OutlineInputBorder(),
              ),
              items: [
                for (var optionIndex = 0; optionIndex < 4; optionIndex++)
                  DropdownMenuItem(
                    value: optionIndex,
                    child: Text(
                      'Option ${String.fromCharCode(65 + optionIndex)}',
                    ),
                  ),
              ],
              validator: (value) =>
                  value == null ? 'Choose the correct answer' : null,
              onChanged: (value) =>
                  setState(() => question.correctOptionIndex = value),
            ),
          ],
        ),
      ),
    );
  }
}

class _RecordFormSheet extends StatefulWidget {
  const _RecordFormSheet({required this.title, required this.fields});

  final String title;
  final List<_FormField> fields;

  @override
  State<_RecordFormSheet> createState() => _RecordFormSheetState();
}

class _RecordFormSheetState extends State<_RecordFormSheet> {
  final _formKey = GlobalKey<FormState>();
  late final Map<String, TextEditingController> _controllers = {
    for (final field in widget.fields)
      field.key: TextEditingController(text: field.initial),
  };
  late final Map<String, String?> _selectedOptions = {
    for (final field in widget.fields)
      if (field.options != null)
        field.key: field.options!.any((option) => option.value == field.initial)
            ? field.initial
            : null,
  };

  @override
  void dispose() {
    for (final controller in _controllers.values) {
      controller.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        8,
        20,
        MediaQuery.viewInsetsOf(context).bottom + 20,
      ),
      child: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: Text(
                widget.title,
                style: Theme.of(
                  context,
                ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
              ),
            ),
            const SizedBox(height: 14),
            Flexible(
              child: SingleChildScrollView(
                child: Column(
                  children: widget.fields
                      .map(
                        (field) => Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: field.options == null
                              ? TextFormField(
                                  controller: _controllers[field.key],
                                  obscureText: field.secret,
                                  keyboardType: field.number
                                      ? const TextInputType.numberWithOptions(
                                          decimal: true,
                                        )
                                      : TextInputType.text,
                                  minLines: field.label.length > 30 ? 2 : 1,
                                  maxLines: field.label.length > 30 ? 4 : 1,
                                  decoration: InputDecoration(
                                    labelText: field.label,
                                    border: const OutlineInputBorder(),
                                  ),
                                  validator: (value) {
                                    if (field.required &&
                                        (value == null ||
                                            value.trim().isEmpty)) {
                                      return 'Required';
                                    }
                                    if (field.number &&
                                        value != null &&
                                        value.trim().isNotEmpty &&
                                        num.tryParse(value.trim()) == null) {
                                      return 'Enter a number';
                                    }
                                    return null;
                                  },
                                )
                              : DropdownButtonFormField<String>(
                                  initialValue: _selectedOptions[field.key],
                                  items: [
                                    for (final option in field.options!)
                                      DropdownMenuItem(
                                        value: option.value,
                                        child: Text(
                                          option.label,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                  ],
                                  decoration: InputDecoration(
                                    labelText: field.label,
                                    helperText: field.options!.isEmpty
                                        ? field.emptyOptionsHint
                                        : null,
                                    border: const OutlineInputBorder(),
                                  ),
                                  validator: (value) {
                                    if (field.required &&
                                        (value == null || value.isEmpty)) {
                                      return field.options!.isEmpty
                                          ? field.emptyOptionsError
                                          : 'Required';
                                    }
                                    return null;
                                  },
                                  onChanged: field.options!.isEmpty
                                      ? null
                                      : (value) => setState(
                                          () => _selectedOptions[field.key] =
                                              value,
                                        ),
                                ),
                        ),
                      )
                      .toList(),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                TextButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('Cancel'),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: () {
                    if (!_formKey.currentState!.validate()) return;
                    Navigator.pop(context, {
                      for (final field in widget.fields)
                        field.key: field.options == null
                            ? _controllers[field.key]!.text
                            : _selectedOptions[field.key] ?? '',
                    });
                  },
                  child: const Text('Save'),
                ),
              ],
            ),
          ],
        ),
      ),
    ),
  );
}

class _ExamRunnerScreen extends StatefulWidget {
  const _ExamRunnerScreen({required this.exam, required this.questions});

  final Map<String, dynamic> exam;
  final List<Map<String, dynamic>> questions;

  @override
  State<_ExamRunnerScreen> createState() => _ExamRunnerScreenState();
}

class _ExamRunnerScreenState extends State<_ExamRunnerScreen> {
  final Map<String, String> _answers = {};
  int _currentIndex = 0;
  late int _secondsRemaining;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    final duration = widget.exam['durationMinutes'];
    _secondsRemaining = (duration is num ? duration.toInt() : 45) * 60;
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
      } else if (_secondsRemaining <= 1) {
        timer.cancel();
        Navigator.pop(context, _answers);
      } else {
        setState(() => _secondsRemaining--);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final question = widget.questions[_currentIndex];
    final options = (question['options'] as List? ?? [])
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();
    final questionId = question['id'] as String? ?? 'question-$_currentIndex';
    final isLast = _currentIndex == widget.questions.length - 1;
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.exam['title'] as String? ?? 'Online exam'),
        actions: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Center(
              child: Text(
                '${(_secondsRemaining ~/ 60).toString().padLeft(2, '0')}:'
                '${(_secondsRemaining % 60).toString().padLeft(2, '0')}',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          LinearProgressIndicator(
            value: (_currentIndex + 1) / widget.questions.length,
          ),
          const SizedBox(height: 12),
          Text(
            'Question ${_currentIndex + 1} of ${widget.questions.length}',
            style: Theme.of(context).textTheme.labelLarge,
          ),
          const SizedBox(height: 14),
          Text(
            question['questionText'] as String? ?? 'Question',
            style: Theme.of(
              context,
            ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 18),
          RadioGroup<String>(
            groupValue: _answers[questionId],
            onChanged: (value) {
              if (value != null) {
                setState(() => _answers[questionId] = value);
              }
            },
            child: Column(
              children: options
                  .map(
                    (option) => Card(
                      child: RadioListTile<String>(
                        value: option['id'] as String? ?? '',
                        title: Text(option['optionText'] as String? ?? ''),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
          const SizedBox(height: 18),
          Row(
            children: [
              if (_currentIndex > 0)
                OutlinedButton(
                  onPressed: () => setState(() => _currentIndex--),
                  child: const Text('Previous'),
                ),
              const Spacer(),
              FilledButton(
                onPressed: () {
                  if (isLast) {
                    Navigator.pop(context, _answers);
                  } else {
                    setState(() => _currentIndex++);
                  }
                },
                child: Text(isLast ? 'Submit exam' : 'Next'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _AiTutorSheet extends StatefulWidget {
  const _AiTutorSheet({required this.studentName});

  final String studentName;

  @override
  State<_AiTutorSheet> createState() => _AiTutorSheetState();
}

class _AiTutorSheetState extends State<_AiTutorSheet> {
  final _controller = TextEditingController();
  final List<Map<String, String>> _messages = [];
  String _subject = 'Physics & Mathematics';
  bool _isSending = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _controller.text.trim();
    if (text.isEmpty || _isSending) return;
    setState(() {
      _messages.add({'sender': 'student', 'text': text});
      _controller.clear();
      _isSending = true;
    });
    try {
      final response = await HighStudyApiService.post('ai/ask', {
        'message': text,
        'subject': _subject,
        'studentName': widget.studentName,
      });
      if (response is! Map) {
        throw const HighStudyApiException(
          'The tutor returned an invalid response.',
        );
      }
      if (mounted) {
        setState(() {
          _messages.add({
            'sender': 'ai',
            'text': response['text'] as String? ?? 'No answer was returned.',
          });
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _messages.add({
            'sender': 'error',
            'text': 'Could not get an answer: $error',
          });
        });
      }
    } finally {
      if (mounted) setState(() => _isSending = false);
    }
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: SizedBox(
      height: MediaQuery.sizeOf(context).height * .84,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(
              children: [
                const Icon(Icons.auto_awesome_rounded),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'AI Tutor',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                ),
                DropdownButton<String>(
                  value: _subject,
                  items: const [
                    DropdownMenuItem(
                      value: 'Physics & Mathematics',
                      child: Text('Physics'),
                    ),
                    DropdownMenuItem(
                      value: 'Chemistry',
                      child: Text('Chemistry'),
                    ),
                    DropdownMenuItem(value: 'Biology', child: Text('Biology')),
                  ],
                  onChanged: (value) {
                    if (value != null) setState(() => _subject = value);
                  },
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _messages.isEmpty
                ? const Center(
                    child: Padding(
                      padding: EdgeInsets.all(28),
                      child: Text(
                        'Ask a question to get a step-by-step explanation and exam tip.',
                        textAlign: TextAlign.center,
                      ),
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(16),
                    itemCount: _messages.length,
                    itemBuilder: (context, index) {
                      final message = _messages[index];
                      final isStudent = message['sender'] == 'student';
                      return Align(
                        alignment: isStudent
                            ? Alignment.centerRight
                            : Alignment.centerLeft,
                        child: Container(
                          constraints: const BoxConstraints(maxWidth: 360),
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: message['sender'] == 'error'
                                ? Theme.of(context).colorScheme.errorContainer
                                : isStudent
                                ? Theme.of(context).colorScheme.primaryContainer
                                : Theme.of(
                                    context,
                                  ).colorScheme.surfaceContainerHighest,
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Text(message['text'] ?? ''),
                        ),
                      );
                    },
                  ),
          ),
          if (_isSending) const LinearProgressIndicator(),
          Padding(
            padding: EdgeInsets.fromLTRB(
              12,
              10,
              12,
              MediaQuery.viewInsetsOf(context).bottom + 12,
            ),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _controller,
                    minLines: 1,
                    maxLines: 4,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => _send(),
                    decoration: const InputDecoration(
                      hintText: 'Ask your question...',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filled(
                  onPressed: _isSending ? null : _send,
                  icon: const Icon(Icons.send_rounded),
                ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}
