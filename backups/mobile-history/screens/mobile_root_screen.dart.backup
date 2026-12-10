import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../widgets/learning_space_components.dart';
import 'mobile_workspace_screen.dart';

class MobileRootScreen extends StatefulWidget {
  const MobileRootScreen({required this.onToggleTheme, super.key});

  final VoidCallback onToggleTheme;

  @override
  State<MobileRootScreen> createState() => _MobileRootScreenState();
}

class _MobileRootScreenState extends State<MobileRootScreen> {
  Map<String, dynamic>? _account;
  Object? _restoreError;
  bool _isRestoring = true;

  @override
  void initState() {
    super.initState();
    _restoreSession();
  }

  Future<void> _restoreSession() async {
    setState(() {
      _isRestoring = true;
      _restoreError = null;
    });
    try {
      await HighStudyApiService.initialize();
      final account = await HighStudyApiService.restoreSession();
      if (!mounted) return;
      setState(() {
        _account = account;
        _isRestoring = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _restoreError = error;
        _isRestoring = false;
      });
    }
  }

  Future<void> _signOut() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Sign out?'),
        content: const Text(
          'You will need your account credentials to sign in again.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Stay signed in'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Sign out'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await HighStudyApiService.logout();
      if (mounted) setState(() => _account = null);
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('Could not sign out: $error')));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_isRestoring) {
      return const LearningSpaceLoadingView();
    }
    if (_restoreError != null) {
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.cloud_off_outlined, size: 44),
                const SizedBox(height: 12),
                const Text(
                  'Could not restore your sign-in',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 8),
                Text('Check your connection and API address.\n$_restoreError'),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: _restoreSession,
                  child: const Text('Try again'),
                ),
                TextButton(
                  onPressed: () => setState(() => _restoreError = null),
                  child: const Text('Continue to sign in'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    final account = _account;
    if (account == null) {
      return MobileLoginScreen(
        onSignedIn: (value) => setState(() => _account = value),
      );
    }
    final user = account['user'];
    final role = user is Map ? user['role'] : null;
    if (role == 'INSTITUTE_ADMIN' || role == 'BRANCH_ADMIN') {
      return _UnavailableAdminWorkspace(onSignOut: _signOut);
    }
    return MobileWorkspaceScreen(
      account: account,
      onSignOut: _signOut,
      onToggleTheme: widget.onToggleTheme,
    );
  }
}

class _UnavailableAdminWorkspace extends StatelessWidget {
  const _UnavailableAdminWorkspace({required this.onSignOut});

  final Future<void> Function() onSignOut;

  @override
  Widget build(BuildContext context) => Scaffold(
    body: Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.mobile_off_rounded, size: 44),
            const SizedBox(height: 12),
            Text(
              'This admin workspace is not available in the mobile app.',
              textAlign: TextAlign.center,
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: onSignOut,
              icon: const Icon(Icons.logout_rounded),
              label: const Text('Sign out'),
            ),
          ],
        ),
      ),
    ),
  );
}

class MobileLoginScreen extends StatefulWidget {
  const MobileLoginScreen({required this.onSignedIn, super.key});

  final ValueChanged<Map<String, dynamic>> onSignedIn;

  @override
  State<MobileLoginScreen> createState() => _MobileLoginScreenState();
}

class _MobileLoginScreenState extends State<MobileLoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _loginIdController = TextEditingController();
  final _passwordController = TextEditingController();
  String _role = 'STUDENT';
  String _roleLabel = 'Student';
  int? _selectedRoleIndex;
  int _screen = 0;
  String? _errorMessage;
  bool _isSigningIn = false;
  bool _obscurePassword = true;

  static const _roles = <_LoginRoleOption>[
    _LoginRoleOption(
      'Super Admin',
      'Manage the whole Learning Space platform',
      'SUPER_ADMIN',
      Icons.admin_panel_settings_outlined,
    ),
    _LoginRoleOption(
      'Teacher',
      'Teach classes and support your learners',
      'TEACHER',
      Icons.co_present_outlined,
    ),
    _LoginRoleOption(
      'Student',
      'Continue courses, lessons, and assessments',
      'STUDENT',
      Icons.school_outlined,
    ),
    _LoginRoleOption(
      'Parent',
      'Follow your child’s learning progress',
      'PARENT',
      Icons.family_restroom_outlined,
    ),
  ];

  @override
  void dispose() {
    _loginIdController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _isSigningIn = true;
      _errorMessage = null;
    });
    try {
      final account = await HighStudyApiService.login(
        _role,
        _loginIdController.text.trim(),
        _passwordController.text,
      );
      if (mounted) widget.onSignedIn(account);
    } catch (error) {
      if (mounted) setState(() => _errorMessage = error.toString());
    } finally {
      if (mounted) setState(() => _isSigningIn = false);
    }
  }

  Widget _buildWelcome(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                children: [
                  Image.asset(
                    'assets/images/biology-by-amit-kumar.png',
                    width: 260,
                    height: 82,
                    fit: BoxFit.contain,
                    semanticLabel: 'BIOLOGY by Amit Kumar logo',
                  ),
                  const SizedBox(height: 32),
                  Container(
                    width: 88,
                    height: 88,
                    decoration: BoxDecoration(
                      color: colors.primaryContainer,
                      borderRadius: BorderRadius.circular(28),
                    ),
                    child: Icon(
                      Icons.auto_stories_rounded,
                      size: 44,
                      color: colors.primary,
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text(
                    'Learning Space',
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Learn Smarter. Grow Further.',
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      color: colors.primary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    'Your classes, study resources, assessments, and progress — all in one place.',
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      color: colors.onSurfaceVariant,
                      height: 1.5,
                    ),
                  ),
                  const SizedBox(height: 32),
                  FilledButton.icon(
                    onPressed: () => setState(() => _screen = 1),
                    icon: const Icon(Icons.arrow_forward_rounded),
                    label: const Text('Get started'),
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(56),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildRoleSelection(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          tooltip: 'Back',
          onPressed: () => setState(() => _screen = 0),
          icon: const Icon(Icons.arrow_back_rounded),
        ),
        title: const Text('Choose your role'),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          children: [
            Text(
              'How will you use Learning Space?',
              style: Theme.of(
                context,
              ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            Text(
              'Select the account type assigned to your account.',
              style: Theme.of(
                context,
              ).textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 20),
            for (var index = 0; index < _roles.length; index++) ...[
              Card(
                clipBehavior: Clip.antiAlias,
                child: ListTile(
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 8,
                  ),
                  leading: CircleAvatar(
                    backgroundColor: colors.primaryContainer,
                    foregroundColor: colors.primary,
                    child: Icon(_roles[index].icon),
                  ),
                  title: Text(
                    _roles[index].label,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  subtitle: Text(_roles[index].description),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: () {
                    setState(() {
                      _selectedRoleIndex = index;
                      _role = _roles[index].apiRole;
                      _roleLabel = _roles[index].label;
                      _screen = 2;
                    });
                  },
                ),
              ),
              const SizedBox(height: 8),
            ],
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_screen == 0) return _buildWelcome(context);
    if (_screen == 1) return _buildRoleSelection(context);

    final colors = Theme.of(context).colorScheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 448),
              child: Card(
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(28),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Align(
                          child: Image.asset(
                            'assets/images/biology-by-amit-kumar.png',
                            width: 240,
                            height: 56,
                            fit: BoxFit.contain,
                            semanticLabel: 'BIOLOGY by Amit Kumar logo',
                          ),
                        ),
                        const SizedBox(height: 20),
                        Text(
                          'Welcome back',
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.titleLarge
                              ?.copyWith(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Learn Smarter. Grow Further.',
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(
                                color: colors.primary,
                                fontWeight: FontWeight.w700,
                              ),
                        ),
                        const SizedBox(height: 22),
                        Card(
                          color: colors.primaryContainer.withValues(alpha: .45),
                          child: ListTile(
                            leading: Icon(
                              _roles[_selectedRoleIndex ?? 2].icon,
                              color: colors.primary,
                            ),
                            title: Text(
                              _roleLabel,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            subtitle: const Text('Sign in with your account'),
                            trailing: const Icon(Icons.expand_more_rounded),
                            onTap: () => setState(() => _screen = 1),
                          ),
                        ),
                        const SizedBox(height: 16),
                        TextFormField(
                          controller: _loginIdController,
                          enabled: !_isSigningIn,
                          textInputAction: TextInputAction.next,
                          decoration: const InputDecoration(
                            labelText: 'Login ID',
                            prefixIcon: Icon(Icons.person_outline),
                          ),
                          validator: (value) =>
                              value == null || value.trim().isEmpty
                              ? 'Enter your login ID'
                              : null,
                        ),
                        const SizedBox(height: 14),
                        TextFormField(
                          controller: _passwordController,
                          enabled: !_isSigningIn,
                          obscureText: _obscurePassword,
                          textInputAction: TextInputAction.done,
                          onFieldSubmitted: (_) => _submit(),
                          decoration: InputDecoration(
                            labelText: 'Password',
                            prefixIcon: const Icon(Icons.lock_outline),
                            suffixIcon: IconButton(
                              onPressed: () => setState(
                                () => _obscurePassword = !_obscurePassword,
                              ),
                              icon: Icon(
                                _obscurePassword
                                    ? Icons.visibility_outlined
                                    : Icons.visibility_off_outlined,
                              ),
                            ),
                          ),
                          validator: (value) => value == null || value.isEmpty
                              ? 'Enter your password'
                              : null,
                        ),
                        Align(
                          alignment: Alignment.centerRight,
                          child: TextButton(
                            onPressed: _isSigningIn
                                ? null
                                : () => Navigator.of(context).push(
                                    MaterialPageRoute<void>(
                                      builder: (_) =>
                                          const _RecoveryPreviewScreen(),
                                    ),
                                  ),
                            child: const Text('Forgot password?'),
                          ),
                        ),
                        if (_errorMessage != null) ...[
                          const SizedBox(height: 14),
                          Text(
                            _errorMessage!,
                            style: TextStyle(color: colors.error),
                            textAlign: TextAlign.center,
                          ),
                        ],
                        const SizedBox(height: 22),
                        FilledButton(
                          onPressed: _isSigningIn ? null : _submit,
                          style: FilledButton.styleFrom(
                            minimumSize: const Size.fromHeight(52),
                          ),
                          child: _isSigningIn
                              ? const SizedBox.square(
                                  dimension: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Text('Sign in'),
                        ),
                        const SizedBox(height: 8),
                        TextButton.icon(
                          onPressed: _isSigningIn ? null : _configureApi,
                          icon: const Icon(Icons.settings_ethernet_outlined),
                          label: const Text('Connection settings'),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Use the login ID and password provided by your administrator.',
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: colors.onSurfaceVariant),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _configureApi() async {
    final controller = TextEditingController(text: HighStudyApiService.baseUrl);
    final url = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Server address'),
        content: TextField(
          controller: controller,
          keyboardType: TextInputType.url,
          decoration: const InputDecoration(
            labelText: 'API base URL',
            hintText: 'http://192.168.1.20:3000/api',
            helperText: 'Use /api at the end. Emulator default: 10.0.2.2:3000',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, controller.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (url == null) {
      controller.dispose();
      return;
    }

    try {
      await HighStudyApiService.setBaseUrl(url);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('API server set to ${HighStudyApiService.baseUrl}'),
          ),
        );
      }
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(error.toString())));
      }
    } finally {
      controller.dispose();
    }
  }
}

class _LoginRoleOption {
  const _LoginRoleOption(this.label, this.description, this.apiRole, this.icon);

  final String label;
  final String description;
  final String apiRole;
  final IconData icon;
}

class _RecoveryPreviewScreen extends StatefulWidget {
  const _RecoveryPreviewScreen();

  @override
  State<_RecoveryPreviewScreen> createState() => _RecoveryPreviewScreenState();
}

class _RecoveryPreviewScreenState extends State<_RecoveryPreviewScreen> {
  final _identityController = TextEditingController();
  final _otpController = TextEditingController();
  final _passwordController = TextEditingController();
  int _step = 0;

  @override
  void dispose() {
    _identityController.dispose();
    _otpController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final titles = ['Recover account', 'Verify code', 'Set a new password'];
    return Scaffold(
      appBar: AppBar(title: Text(titles[_step])),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            const LearningSpacePrototypeNotice(
              message:
                  'Preview only: account recovery is not connected to the sign-in server. No OTP will be sent and no password will be changed.',
            ),
            const SizedBox(height: 24),
            Icon(
              _step == 0
                  ? Icons.lock_reset_rounded
                  : _step == 1
                  ? Icons.verified_user_outlined
                  : Icons.password_rounded,
              size: 44,
              color: colors.primary,
            ),
            const SizedBox(height: 16),
            Text(
              _step == 0
                  ? 'Enter the email or phone number linked to your account.'
                  : _step == 1
                  ? 'Enter the one-time code sent to your registered contact.'
                  : 'Choose a new password for your account.',
              style: Theme.of(context).textTheme.bodyLarge,
            ),
            const SizedBox(height: 20),
            if (_step == 0)
              TextField(
                controller: _identityController,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Account email or phone',
                  prefixIcon: Icon(Icons.alternate_email_rounded),
                ),
              ),
            if (_step == 1)
              TextField(
                controller: _otpController,
                keyboardType: TextInputType.number,
                maxLength: 6,
                decoration: const InputDecoration(
                  labelText: '6-digit verification code',
                  prefixIcon: Icon(Icons.pin_outlined),
                ),
              ),
            if (_step == 2)
              TextField(
                controller: _passwordController,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'New password',
                  prefixIcon: Icon(Icons.lock_outline_rounded),
                ),
              ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _step < 2
                  ? () => setState(() => _step++)
                  : () => showDialog<void>(
                      context: context,
                      builder: (context) => AlertDialog(
                        title: const Text('Recovery is not connected'),
                        content: const Text(
                          'Please contact the system administrator to reset your password.',
                        ),
                        actions: [
                          TextButton(
                            onPressed: () => Navigator.pop(context),
                            child: const Text('OK'),
                          ),
                        ],
                      ),
                    ),
              child: Text(_step < 2 ? 'Continue preview' : 'Preview reset'),
            ),
          ],
        ),
      ),
    );
  }
}
