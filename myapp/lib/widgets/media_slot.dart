import 'package:flutter/material.dart';
import '../app_state.dart';
import 'spotify_widget.dart';
import 'vlc_widget.dart';
import 'youtube_widget.dart';

class MediaSlot extends StatelessWidget {
  const MediaSlot({
    super.key,
    required this.mediaApp,
  });

  final MediaApp mediaApp;

  @override
  Widget build(BuildContext context) {
    switch (mediaApp) {
      case MediaApp.vlc:
        return const VlcWidget(mini: true);
      case MediaApp.spotify:
        return const SpotifyWidget(mini: true);
      case MediaApp.youtube:
        return const YoutubeWidget(mini: true);
    }
  }
}
