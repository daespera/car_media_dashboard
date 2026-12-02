import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../app_state.dart';
import '../widgets/map_widget.dart';
import '../widgets/side_dock.dart';
import '../widgets/spotify_widget.dart';
import '../widgets/vlc_widget.dart';
import '../widgets/youtube_widget.dart';

class FullscreenView extends StatelessWidget {
  const FullscreenView({super.key});

  @override
  Widget build(BuildContext context) {
    final activeApp = context.select<AppState, ActiveApp>(
      (state) => state.activeApp,
    );

    final Widget activeWidget;
    switch (activeApp) {
      case ActiveApp.map:
        activeWidget = const MapWidget(isFullscreen: true);
        break;
      case ActiveApp.spotify:
        activeWidget = const SpotifyWidget(mini: false);
        break;
      case ActiveApp.youtube:
        activeWidget = const YoutubeWidget(mini: false);
        break;
      case ActiveApp.vlc:
        activeWidget = const VlcWidget(mini: false);
        break;
      case ActiveApp.defaultView:
        activeWidget = const SizedBox.shrink();
        break;
    }

    return Scaffold(
      body: SafeArea(
        child: OrientationBuilder(
          builder: (context, orientation) {
            if (orientation == Orientation.portrait) {
              return Column(
                children: [
                  Expanded(child: activeWidget),
                  const SideDock(isHorizontal: true),
                ],
              );
            }

            return Row(
              children: [
                Expanded(child: activeWidget),
                const SideDock(isHorizontal: false),
              ],
            );
          },
        ),
      ),
    );
  }
}
