import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../app_state.dart';

class SideDock extends StatelessWidget {
  const SideDock({
    super.key,
    this.isHorizontal = false,
  });

  final bool isHorizontal;

  @override
  Widget build(BuildContext context) {
    final appState = context.watch<AppState>();
    final activeApp = appState.activeApp;

    final items = <Widget>[
      _DockButton(
        icon: Icons.map_rounded,
        tooltip: 'Maps',
        isActive: activeApp == ActiveApp.map,
        onPressed: () => appState.maximize(ActiveApp.map),
      ),
      _DockButton(
        icon: Icons.music_note_rounded,
        tooltip: 'Spotify',
        isActive: activeApp == ActiveApp.spotify,
        onPressed: () => appState.maximize(ActiveApp.spotify),
      ),
      _DockButton(
        icon: Icons.smart_display_rounded,
        tooltip: 'YouTube',
        isActive: activeApp == ActiveApp.youtube,
        onPressed: () => appState.maximize(ActiveApp.youtube),
      ),
      _DockButton(
        icon: Icons.play_arrow_rounded,
        tooltip: 'VLC',
        isActive: activeApp == ActiveApp.vlc,
        onPressed: () => appState.maximize(ActiveApp.vlc),
      ),
    ];

    final minimizeButton = IconButton(
      icon: const Icon(Icons.fullscreen_exit_rounded),
      iconSize: 28,
      color: Colors.white,
      tooltip: 'Minimize',
      onPressed: () => appState.minimize(),
    );

    if (isHorizontal) {
      return Container(
        height: 64,
        width: double.infinity,
        color: Colors.black87,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
          children: [
            ...items,
            const VerticalDivider(
              color: Color(0xFF334155),
              width: 1,
              indent: 14,
              endIndent: 14,
            ),
            minimizeButton,
          ],
        ),
      );
    }

    return Container(
      width: 64,
      color: Colors.black87,
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            mainAxisSize: MainAxisSize.min,
            children: [
              for (int i = 0; i < items.length; i++) ...[
                if (i > 0) const SizedBox(height: 12),
                items[i],
              ],
              const SizedBox(height: 18),
              const Divider(
                color: Color(0xFF334155),
                height: 1,
                indent: 14,
                endIndent: 14,
              ),
              const SizedBox(height: 18),
              minimizeButton,
            ],
          ),
        ),
      ),
    );
  }
}

class _DockButton extends StatelessWidget {
  const _DockButton({
    required this.icon,
    required this.tooltip,
    required this.isActive,
    required this.onPressed,
  });

  final IconData icon;
  final String tooltip;
  final bool isActive;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: isActive ? const Color(0x26FFFFFF) : Colors.transparent,
        borderRadius: BorderRadius.circular(12),
      ),
      child: IconButton(
        icon: Icon(icon),
        iconSize: 28,
        color: isActive ? Colors.white : Colors.grey,
        tooltip: tooltip,
        onPressed: onPressed,
      ),
    );
  }
}
