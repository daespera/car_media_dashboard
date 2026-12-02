import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../app_state.dart';
import '../widgets/map_widget.dart';
import '../widgets/media_slot.dart';
import '../widgets/nav_bar.dart';

class DefaultView extends StatelessWidget {
  const DefaultView({super.key});

  @override
  Widget build(BuildContext context) {
    final currentMediaApp = context.select<AppState, MediaApp>(
      (state) => state.currentMediaApp,
    );

    return Scaffold(
      appBar: AppBar(
        title: const Text(
          'Nav+Media',
          style: TextStyle(
            fontWeight: FontWeight.w600,
            letterSpacing: -0.2,
          ),
        ),
      ),
      body: SafeArea(
        child: OrientationBuilder(
          builder: (context, orientation) {
            if (orientation == Orientation.portrait) {
              return Column(
                children: [
                  const Expanded(
                    flex: 42,
                    child: MapWidget(isFullscreen: false),
                  ),
                  const Divider(height: 2),
                  Expanded(
                    flex: 58,
                    child: MediaSlot(mediaApp: currentMediaApp),
                  ),
                  const Divider(height: 2),
                  const SizedBox(
                    height: 70,
                    child: NavBar(),
                  ),
                ],
              );
            }

            return Row(
              children: [
                const Expanded(
                  flex: 35,
                  child: MapWidget(isFullscreen: false),
                ),
                const VerticalDivider(width: 2, thickness: 2),
                Expanded(
                  flex: 65,
                  child: Column(
                    children: [
                      Expanded(
                        child: MediaSlot(mediaApp: currentMediaApp),
                      ),
                      const Divider(height: 2),
                      const SizedBox(
                        height: 70,
                        child: NavBar(),
                      ),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
