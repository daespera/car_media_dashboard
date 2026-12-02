import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../app_state.dart';
import '../screens/settings_page.dart';

class NavBar extends StatelessWidget {
  const NavBar({super.key});

  @override
  Widget build(BuildContext context) {
    final appState = context.read<AppState>();

    return Container(
      height: 70,
      color: const Color(0xFF131923),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceEvenly,
        children: [
          _NavItem(
            icon: Icons.map_rounded,
            label: 'Maps',
            onPressed: () => appState.maximize(ActiveApp.map),
          ),
          _NavItem(
            icon: Icons.music_note_rounded,
            label: 'Spotify',
            onPressed: () => appState.maximize(ActiveApp.spotify),
          ),
          _NavItem(
            icon: Icons.smart_display_rounded,
            label: 'YouTube',
            onPressed: () => appState.maximize(ActiveApp.youtube),
          ),
          _NavItem(
            icon: Icons.play_arrow_rounded,
            label: 'VLC',
            onPressed: () => appState.maximize(ActiveApp.vlc),
          ),
          _NavItem(
            icon: Icons.settings_outlined,
            label: 'Settings',
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => const SettingsPage(),
                ),
              );
            },
          ),
        ],
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.icon,
    required this.label,
    required this.onPressed,
  });

  final IconData icon;
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onPressed,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          mainAxisSize: MainAxisSize.min,
          children: [
            IconButton(
              icon: Icon(icon, size: 22),
              color: const Color(0xFFF8FAFC),
              padding: EdgeInsets.zero,
              constraints: const BoxConstraints(
                minWidth: 32,
                minHeight: 32,
              ),
              visualDensity: VisualDensity.compact,
              tooltip: label,
              onPressed: onPressed,
            ),
            const SizedBox(height: 2),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w500,
                color: Color(0xFFCBD5E1),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
