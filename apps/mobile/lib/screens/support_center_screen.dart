import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../services/api_service.dart';

class MobileSupportCenterScreen extends StatefulWidget {
  const MobileSupportCenterScreen({
    required this.user,
    this.embedded = false,
    super.key,
  });

  final Map<String, dynamic> user;
  final bool embedded;

  @override
  State<MobileSupportCenterScreen> createState() =>
      _MobileSupportCenterScreenState();
}

class _MobileSupportCenterScreenState extends State<MobileSupportCenterScreen> {
  static const _supportEmail = 'missioncarrier8@gmail.com';
  final _searchController = TextEditingController();
  String _searchQuery = '';
  bool _isSending = false;
  String? _lastRequestId;

  String get _role => widget.user['role'] as String? ?? 'STUDENT';

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _openRequestForm() async {
    final request = await showModalBottomSheet<Map<String, String>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (context) => const _SupportRequestSheet(),
    );
    if (request == null || !mounted) return;

    setState(() => _isSending = true);
    try {
      final response = await HighStudyApiService.post(
        'support/requests',
        request,
      );
      final requestId = response is Map && response['requestId'] is String
          ? response['requestId'] as String
          : null;
      if (!mounted) return;
      setState(() => _lastRequestId = requestId);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            requestId == null
                ? 'Your request was sent to support.'
                : 'Request sent. Reference: $requestId',
          ),
        ),
      );
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not send your request: $error')),
      );
    } finally {
      if (mounted) setState(() => _isSending = false);
    }
  }

  Future<void> _emailSupport() async {
    final emailUri = Uri(
      scheme: 'mailto',
      path: _supportEmail,
      queryParameters: {'subject': 'Learning Space support'},
    );
    try {
      if (!await launchUrl(emailUri, mode: LaunchMode.externalApplication) &&
          mounted) {
        _showMessage('No email app is available. Email $_supportEmail.');
      }
    } catch (error) {
      if (mounted) _showMessage('Could not open your email app: $error');
    }
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final query = _searchQuery.trim().toLowerCase();
    final faqs = _faqsForRole(_role).where((faq) {
      return query.isEmpty ||
          faq.question.toLowerCase().contains(query) ||
          faq.answer.toLowerCase().contains(query);
    }).toList();

    return Scaffold(
      appBar: widget.embedded
          ? null
          : AppBar(title: const Text('Help & Support')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(22),
              gradient: LinearGradient(
                colors: [colors.primary, const Color(0xFF6D5CE8)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(
                  Icons.support_agent_rounded,
                  color: Colors.white,
                  size: 34,
                ),
                const SizedBox(height: 12),
                Text(
                  'How can we help, ${_firstName(widget.user['name'])}?',
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    color: Colors.white,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Find quick answers or send a detailed request to our support team.',
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: Colors.white.withValues(alpha: 0.9),
                    height: 1.4,
                  ),
                ),
                const SizedBox(height: 16),
                OutlinedButton.icon(
                  onPressed: _emailSupport,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: Colors.white,
                    side: const BorderSide(color: Colors.white70),
                  ),
                  icon: const Icon(Icons.email_outlined),
                  label: const Text('Email support'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Create a support request',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Include the affected course, class, or payment reference when relevant. Your account details are added automatically.',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: 14),
                  FilledButton.icon(
                    onPressed: _isSending ? null : _openRequestForm,
                    icon: _isSending
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.edit_note_rounded),
                    label: Text(
                      _isSending ? 'Sending request…' : 'Contact support',
                    ),
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(48),
                    ),
                  ),
                  if (_lastRequestId != null) ...[
                    const SizedBox(height: 10),
                    Text(
                      'Last request reference: $_lastRequestId',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: colors.primary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          Text(
            'Quick answers',
            style: Theme.of(
              context,
            ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _searchController,
            onChanged: (value) => setState(() => _searchQuery = value),
            decoration: InputDecoration(
              hintText: 'Search help articles',
              prefixIcon: const Icon(Icons.search_rounded),
              suffixIcon: _searchQuery.isEmpty
                  ? null
                  : IconButton(
                      tooltip: 'Clear search',
                      onPressed: () {
                        _searchController.clear();
                        setState(() => _searchQuery = '');
                      },
                      icon: const Icon(Icons.close_rounded),
                    ),
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 10),
          if (faqs.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text(
                  'No help articles match that search. Send us a support request and we will help you.',
                ),
              ),
            )
          else
            ...faqs.map(
              (faq) => Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ExpansionTile(
                  leading: Icon(faq.icon, color: colors.primary),
                  title: Text(
                    faq.question,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  expandedCrossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      faq.answer,
                      style: Theme.of(
                        context,
                      ).textTheme.bodyMedium?.copyWith(height: 1.5),
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 8),
          Center(
            child: Text(
              'Support email: $_supportEmail',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
            ),
          ),
        ],
      ),
    );
  }
}

class _SupportRequestSheet extends StatefulWidget {
  const _SupportRequestSheet();

  @override
  State<_SupportRequestSheet> createState() => _SupportRequestSheetState();
}

class _SupportRequestSheetState extends State<_SupportRequestSheet> {
  final _formKey = GlobalKey<FormState>();
  final _subjectController = TextEditingController();
  final _messageController = TextEditingController();
  final _referenceController = TextEditingController();
  String _category = 'TECHNICAL';
  String _priority = 'NORMAL';

  @override
  void dispose() {
    _subjectController.dispose();
    _messageController.dispose();
    _referenceController.dispose();
    super.dispose();
  }

  void _submit() {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    Navigator.of(context).pop({
      'category': _category,
      'priority': _priority,
      'subject': _subjectController.text.trim(),
      'message': _messageController.text.trim(),
      'reference': _referenceController.text.trim(),
    });
  }

  @override
  Widget build(BuildContext context) {
    return FractionallySizedBox(
      heightFactor: 0.92,
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          20,
          8,
          20,
          MediaQuery.viewInsetsOf(context).bottom + 16,
        ),
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Contact support',
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'Tell us what happened so we can route your request to the right team.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 16),
              Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    children: [
                      DropdownButtonFormField<String>(
                        initialValue: _category,
                        decoration: const InputDecoration(
                          labelText: 'Request category',
                          prefixIcon: Icon(Icons.topic_outlined),
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: 'ACCOUNT',
                            child: Text('Account access'),
                          ),
                          DropdownMenuItem(
                            value: 'COURSE',
                            child: Text('Course or learning'),
                          ),
                          DropdownMenuItem(
                            value: 'PAYMENT',
                            child: Text('Fees or payments'),
                          ),
                          DropdownMenuItem(
                            value: 'TECHNICAL',
                            child: Text('Technical issue'),
                          ),
                          DropdownMenuItem(
                            value: 'OTHER',
                            child: Text('Other'),
                          ),
                        ],
                        onChanged: (value) {
                          if (value != null) setState(() => _category = value);
                        },
                      ),
                      const SizedBox(height: 14),
                      DropdownButtonFormField<String>(
                        initialValue: _priority,
                        decoration: const InputDecoration(
                          labelText: 'Priority',
                          prefixIcon: Icon(Icons.flag_outlined),
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: 'NORMAL',
                            child: Text('Normal'),
                          ),
                          DropdownMenuItem(value: 'HIGH', child: Text('High')),
                          DropdownMenuItem(
                            value: 'URGENT',
                            child: Text('Urgent'),
                          ),
                        ],
                        onChanged: (value) {
                          if (value != null) setState(() => _priority = value);
                        },
                      ),
                      const SizedBox(height: 14),
                      TextFormField(
                        controller: _subjectController,
                        textCapitalization: TextCapitalization.sentences,
                        maxLength: 120,
                        decoration: const InputDecoration(
                          labelText: 'Subject',
                          hintText: 'A short summary of the issue',
                          prefixIcon: Icon(Icons.short_text_rounded),
                          border: OutlineInputBorder(),
                        ),
                        validator: (value) {
                          final subject = value?.trim() ?? '';
                          if (subject.length < 3) {
                            return 'Enter at least 3 characters.';
                          }
                          if (subject.contains('\n') ||
                              subject.contains('\r')) {
                            return 'Enter the subject on one line.';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 8),
                      TextFormField(
                        controller: _referenceController,
                        maxLength: 150,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: const InputDecoration(
                          labelText: 'Related reference (optional)',
                          hintText: 'Course, class, assignment, or payment ID',
                          prefixIcon: Icon(Icons.tag_outlined),
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 8),
                      TextFormField(
                        controller: _messageController,
                        minLines: 5,
                        maxLines: 8,
                        maxLength: 5000,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: const InputDecoration(
                          labelText: 'What do you need help with?',
                          hintText:
                              'Include what you were doing and any error message you saw.',
                          alignLabelWithHint: true,
                          border: OutlineInputBorder(),
                        ),
                        validator: (value) {
                          if ((value?.trim().length ?? 0) < 10) {
                            return 'Describe the issue in at least 10 characters.';
                          }
                          return null;
                        },
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _submit,
                icon: const Icon(Icons.send_rounded),
                label: const Text('Send support request'),
                style: FilledButton.styleFrom(
                  minimumSize: const Size.fromHeight(50),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SupportFaq {
  const _SupportFaq(this.question, this.answer, this.icon);

  final String question;
  final String answer;
  final IconData icon;
}

List<_SupportFaq> _faqsForRole(String role) => switch (role) {
  'STUDENT' => const [
    _SupportFaq(
      'Where can I find my course materials?',
      'Open Materials from the workspace. Shared files and folders are available from the Files area when your teacher or institute has shared them with your class.',
      Icons.folder_open_outlined,
    ),
    _SupportFaq(
      'How do I submit an assignment?',
      'Open Assignments, select the assignment, and use its submission action before the due date. If an upload or submission fails, include the assignment title and a screenshot description in your support request.',
      Icons.assignment_outlined,
    ),
    _SupportFaq(
      'Where can I check exam results?',
      'Open Exams for assessments and Results for completed attempts. If a result appears incorrect or is missing, include the exam title and attempt date in your request.',
      Icons.quiz_outlined,
    ),
    _SupportFaq(
      'Why can’t I see a class or course?',
      'Course and class access is assigned by your institute. Confirm that you are signed in to the correct account, then contact support with the course or class name if it is still missing.',
      Icons.menu_book_outlined,
    ),
  ],
  'PARENT' => const [
    _SupportFaq(
      'How do I view my student’s progress?',
      'Use the Attendance, Performance, and Fees areas in your workspace. If information is missing, include the student’s name and the section you were viewing in your request.',
      Icons.insights_outlined,
    ),
    _SupportFaq(
      'Why can’t I see a student or course?',
      'Your parent account is linked by the institute. Confirm you are using the correct account and contact support with the student’s name and course if the link appears incorrect.',
      Icons.person_search_outlined,
    ),
    _SupportFaq(
      'How do I check fees or a payment?',
      'Open Fees to view the available fee information. For a payment question, include the student’s name, payment date, and transaction reference. Do not include passwords or card PINs.',
      Icons.payments_outlined,
    ),
    _SupportFaq(
      'How do I report incorrect attendance?',
      'Send a request with the student’s name, class date, and the attendance entry you believe needs review. The institute team will verify the record.',
      Icons.event_available_outlined,
    ),
  ],
  'TEACHER' => const [
    _SupportFaq(
      'How do I share learning materials?',
      'Open Materials and publish a new item for the relevant class or batch. If a class is missing from the selector, include its name in your support request.',
      Icons.folder_open_outlined,
    ),
    _SupportFaq(
      'How do I manage attendance?',
      'Open Attendance, select the class and date, then save the attendance record. For an incorrect or locked record, include the class and date.',
      Icons.event_available_outlined,
    ),
    _SupportFaq(
      'Where do I review student submissions?',
      'Open Assignments and select the relevant assignment to view submissions and evaluation actions. Include the assignment title if a submission is missing.',
      Icons.assignment_outlined,
    ),
    _SupportFaq(
      'How do I report a class or account access issue?',
      'Check that you are signed in with your teacher account. Send support the class name, the screen you were using, and any error message shown.',
      Icons.school_outlined,
    ),
  ],
  _ => const [
    _SupportFaq(
      'How do I contact support?',
      'Use Contact support to send a request, or email missioncarrier8@gmail.com. Do not include your password or other login secrets.',
      Icons.support_agent_outlined,
    ),
  ],
};

String _firstName(Object? name) {
  final value = name?.toString().trim() ?? '';
  if (value.isEmpty) return 'there';
  return value.split(RegExp(r'\s+')).first;
}
