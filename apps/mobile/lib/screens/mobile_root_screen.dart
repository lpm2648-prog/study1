import 'package:flutter/material.dart';

import '../services/api_service.dart';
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
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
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
    return MobileWorkspaceScreen(
      account: account,
      onSignOut: _signOut,
      onToggleTheme: widget.onToggleTheme,
    );
  }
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
  String? _errorMessage;
  bool _isSigningIn = false;
  bool _obscurePassword = true;

  static const _roles = <DropdownMenuItem<String>>[
    DropdownMenuItem(value: 'SUPER_ADMIN', child: Text('Super Admin')),
    DropdownMenuItem(value: 'ADMIN', child: Text('Institute / Branch Admin')),
    DropdownMenuItem(value: 'TEACHER', child: Text('Teacher')),
    DropdownMenuItem(value: 'STUDENT', child: Text('Student')),
    DropdownMenuItem(value: 'PARENT', child: Text('Parent')),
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

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Scaffold(
      backgroundColor: Theme.of(context).brightness == Brightness.dark
          ? const Color(0xFF020617)
          : const Color(0xFFF1F5F9),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 448),
              child: Card(
                elevation: 16,
                color: colors.surface,
                shadowColor: Colors.black.withValues(alpha: 0.12),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                  side: BorderSide(color: colors.outlineVariant),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(32),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Align(
                          child: Container(
                            width: 52,
                            height: 52,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: colors.primaryContainer,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Icon(
                              Icons.school_rounded,
                              color: colors.onPrimaryContainer,
                              size: 28,
                            ),
                          ),
                        ),
                        const SizedBox(height: 20),
                        Text(
                          'Mission Carrier',
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.titleLarge
                              ?.copyWith(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Use the login ID and password provided by your institute.',
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(color: colors.onSurfaceVariant),
                        ),
                        const SizedBox(height: 28),
                        DropdownButtonFormField<String>(
                          initialValue: _role,
                          decoration: const InputDecoration(
                            labelText: 'Login as',
                            prefixIcon: Icon(Icons.badge_outlined),
                          ),
                          items: _roles,
                          onChanged: _isSigningIn
                              ? null
                              : (value) {
                                  if (value != null) {
                                    setState(() => _role = value);
                                  }
                                },
                        ),
                        const SizedBox(height: 14),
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
