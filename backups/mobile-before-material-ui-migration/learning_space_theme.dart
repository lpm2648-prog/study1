import 'package:material_ui/material_ui.dart';
import 'package:google_fonts/google_fonts.dart';

class LearningSpaceColors {
  const LearningSpaceColors._();

  static const primary = Color(0xFF5146E5);
  static const background = Color(0xFFF7F8FC);
  static const surface = Color(0xFFFFFFFF);
  static const text = Color(0xFF20243A);
  static const secondaryText = Color(0xFF85899B);
  static const border = Color(0xFFE7E9F1);
}

class LearningSpaceTheme {
  const LearningSpaceTheme._();

  static ThemeData get light {
    final base = ThemeData.light();
    final scheme = ColorScheme.fromSeed(
      seedColor: LearningSpaceColors.primary,
      brightness: Brightness.light,
    ).copyWith(
      primary: LearningSpaceColors.primary,
      onPrimary: Colors.white,
      secondary: const Color(0xFF8278F2),
      surface: LearningSpaceColors.surface,
      onSurface: LearningSpaceColors.text,
      outline: LearningSpaceColors.border,
    );

    return ThemeData(
      brightness: Brightness.light,
      scaffoldBackgroundColor: LearningSpaceColors.background,
      colorScheme: scheme,
      textTheme: GoogleFonts.plusJakartaSansTextTheme(base.textTheme).apply(
        bodyColor: LearningSpaceColors.text,
        displayColor: LearningSpaceColors.text,
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: LearningSpaceColors.background,
        foregroundColor: LearningSpaceColors.text,
        elevation: 0,
        scrolledUnderElevation: 0,
        surfaceTintColor: Colors.transparent,
      ),
      cardTheme: CardThemeData(
        color: LearningSpaceColors.surface,
        elevation: 1,
        shadowColor: const Color(0x1420243A),
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: const BorderSide(color: LearningSpaceColors.border),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: LearningSpaceColors.background,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: const BorderSide(color: LearningSpaceColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: const BorderSide(color: LearningSpaceColors.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: const BorderSide(
            color: LearningSpaceColors.primary,
            width: 1.5,
          ),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(48, 52),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          textStyle: const TextStyle(fontWeight: FontWeight.w700),
        ),
      ),
      navigationBarTheme: const NavigationBarThemeData(
        height: 72,
        backgroundColor: Colors.white,
        indicatorColor: Color(0xFFEDEBFF),
        elevation: 2,
      ),
      useMaterial3: true,
    );
  }

  static ThemeData get dark {
    final base = ThemeData.dark();
    final scheme = ColorScheme.fromSeed(
      seedColor: LearningSpaceColors.primary,
      brightness: Brightness.dark,
    ).copyWith(
      primary: const Color(0xFF9A93FF),
      secondary: const Color(0xFFB8B3FF),
      surface: const Color(0xFF17192B),
      onSurface: const Color(0xFFF1F1FA),
      outline: const Color(0xFF30334A),
    );

    return ThemeData(
      brightness: Brightness.dark,
      scaffoldBackgroundColor: const Color(0xFF101222),
      colorScheme: scheme,
      textTheme: GoogleFonts.plusJakartaSansTextTheme(base.textTheme).apply(
        bodyColor: const Color(0xFFF1F1FA),
        displayColor: const Color(0xFFF1F1FA),
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: Color(0xFF101222),
        foregroundColor: Color(0xFFF1F1FA),
        elevation: 0,
        scrolledUnderElevation: 0,
        surfaceTintColor: Colors.transparent,
      ),
      cardTheme: CardThemeData(
        color: const Color(0xFF17192B),
        elevation: 1,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: const BorderSide(color: Color(0xFF30334A)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: const Color(0xFF101222),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: const BorderSide(color: Color(0xFF30334A)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: const BorderSide(color: Color(0xFF30334A)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: const BorderSide(
            color: Color(0xFF9A93FF),
            width: 1.5,
          ),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(48, 52),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          textStyle: const TextStyle(fontWeight: FontWeight.w700),
        ),
      ),
      navigationBarTheme: const NavigationBarThemeData(
        height: 72,
        backgroundColor: Color(0xFF17192B),
        indicatorColor: Color(0xFF302D58),
        elevation: 2,
      ),
      useMaterial3: true,
    );
  }
}
