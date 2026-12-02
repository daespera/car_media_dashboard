import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'app_state.dart';
import 'screens/default_view.dart';
import 'screens/fullscreen_view.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(
    ChangeNotifierProvider(
      create: (_) => AppState()..loadSettings(),
      child: const NavMediaApp(),
    ),
  );
}

class NavMediaApp extends StatelessWidget {
  const NavMediaApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Nav+Media',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        brightness: Brightness.dark,
        scaffoldBackgroundColor: const Color(0xFF0B0F17),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFF38BDF8),
          secondary: Color(0xFF10B981),
          surface: Color(0xFF131923),
          onSurface: Color(0xFFF8FAFC),
        ),
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xFF131923),
          foregroundColor: Color(0xFFF8FAFC),
          elevation: 0,
          centerTitle: false,
        ),
        dividerTheme: const DividerThemeData(
          color: Color(0xFF232C3B),
          thickness: 2,
          space: 2,
        ),
      ),
      home: const _RootShell(),
    );
  }
}

class _RootShell extends StatelessWidget {
  const _RootShell();

  @override
  Widget build(BuildContext context) {
    final activeApp = context.select<AppState, ActiveApp>(
      (state) => state.activeApp,
    );

    if (activeApp == ActiveApp.defaultView) {
      return const DefaultView();
    }
    return const FullscreenView();
  }
}
