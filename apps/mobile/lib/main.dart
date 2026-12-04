import 'package:flutter/material.dart';
import 'screens/mobile_root_screen.dart';
import 'services/api_service.dart';
import 'theme/learning_space_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  await HighStudyApiService.initialize();

  runApp(const HighStudyMobileApp());
}
class HighStudyMobileApp extends StatefulWidget {
  const HighStudyMobileApp({super.key});

  @override
  State<HighStudyMobileApp> createState() => _HighStudyMobileAppState();
}

class _HighStudyMobileAppState extends State<HighStudyMobileApp> {
  ThemeMode _themeMode = ThemeMode.system;

  void _toggleTheme() {
    setState(() {
      _themeMode = _themeMode == ThemeMode.dark
          ? ThemeMode.light
          : ThemeMode.dark;
    });
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Learning Space',
      debugShowCheckedModeBanner: false,
      themeMode: _themeMode,
      theme: LearningSpaceTheme.light,
      darkTheme: LearningSpaceTheme.dark,
      home: MobileRootScreen(onToggleTheme: _toggleTheme),
    );
  }
}
