import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:provider/provider.dart';
import '../app_state.dart';
import '../screens/settings_page.dart';
import '../services/nav_voice_service.dart';

class MapWidget extends StatefulWidget {
  const MapWidget({
    super.key,
    this.isFullscreen = false,
  });

  final bool isFullscreen;

  @override
  State<MapWidget> createState() => _MapWidgetState();
}

class _MapWidgetState extends State<MapWidget> {
  static const LatLng _sfStart = LatLng(37.7749, -122.4194);

  static const List<LatLng> _sampleDrivePath = <LatLng>[
    LatLng(37.7749, -122.4194),
    LatLng(37.7775, -122.4170),
    LatLng(37.7812, -122.4135),
    LatLng(37.7854, -122.4092),
    LatLng(37.7897, -122.4048),
    LatLng(37.7938, -122.4009),
  ];

  static const List<String> _sampleDriveInstructions = <String>[
    'Head northeast on Market Street toward 7th Street',
    'Continue straight on Market Street for 0.4 miles',
    'Stay right on Market Street past Powell Street',
    'Continue on Market Street toward Montgomery Street',
    'In 0.2 miles, arrive at Embarcadero',
    'You have arrived at your destination on Embarcadero',
  ];

  static const String _darkAutomotiveMapStyle = '''
[
  {"elementType":"geometry","stylers":[{"color":"#121824"}]},
  {"elementType":"labels.text.fill","stylers":[{"color":"#94A3B8"}]},
  {"elementType":"labels.text.stroke","stylers":[{"color":"#0B0F17"}]},
  {"featureType":"road","elementType":"geometry","stylers":[{"color":"#1E293B"}]},
  {"featureType":"road.highway","elementType":"geometry","stylers":[{"color":"#334155"}]},
  {"featureType":"water","elementType":"geometry","stylers":[{"color":"#09111E"}]},
  {"featureType":"poi.park","elementType":"geometry","stylers":[{"color":"#10231C"}]}
]
''';

  final Completer<GoogleMapController> _controllerCompleter =
      Completer<GoogleMapController>();

  bool _trafficEnabled = true;
  bool _voiceEnabled = true;
  bool _isNavigating = false;
  int _driveStep = 0;
  LatLng _vehiclePosition = _sfStart;
  double _vehicleBearing = 38.0;
  Timer? _driveTimer;
  late final NavVoiceService _voiceService;
  AppState? _appStateRef;

  @override
  void initState() {
    super.initState();
    _voiceService = NavVoiceService(
      onSpeakingChanged: (speaking) {
        _appStateRef?.setNavigationSpeaking(speaking);
      },
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _appStateRef = context.read<AppState>();
  }

  @override
  void dispose() {
    _driveTimer?.cancel();
    _voiceService.dispose();
    super.dispose();
  }

  void _announceStep(int stepIndex) {
    if (!_voiceEnabled) return;
    final safeIdx = stepIndex.clamp(0, _sampleDriveInstructions.length - 1);
    _voiceService.speak(_sampleDriveInstructions[safeIdx]);
  }

  double _computeBearing(LatLng from, LatLng to) {
    final lat1 = from.latitude * math.pi / 180.0;
    final lat2 = to.latitude * math.pi / 180.0;
    final dLng = (to.longitude - from.longitude) * math.pi / 180.0;
    final y = math.sin(dLng) * math.cos(lat2);
    final x = math.cos(lat1) * math.sin(lat2) -
        math.sin(lat1) * math.cos(lat2) * math.cos(dLng);
    return (math.atan2(y, x) * 180.0 / math.pi + 360.0) % 360.0;
  }

  Future<void> _recenterDriveCamera() async {
    if (!_controllerCompleter.isCompleted) return;
    final controller = await _controllerCompleter.future;
    await controller.animateCamera(
      CameraUpdate.newCameraPosition(
        CameraPosition(
          target: _vehiclePosition,
          zoom: 16.5,
          tilt: 45.0,
          bearing: _vehicleBearing,
        ),
      ),
    );
  }

  void _toggleNavigation() {
    if (_isNavigating) {
      _driveTimer?.cancel();
      _voiceService.stop();
      setState(() {
        _isNavigating = false;
        _driveStep = 0;
        _vehiclePosition = _sfStart;
        _vehicleBearing = 38.0;
      });
      _recenterDriveCamera();
      return;
    }

    setState(() {
      _isNavigating = true;
      _driveStep = 0;
      _vehiclePosition = _sampleDrivePath.first;
      _vehicleBearing = _computeBearing(
        _sampleDrivePath[0],
        _sampleDrivePath[1],
      );
    });
    _recenterDriveCamera();
    _announceStep(0);

    _driveTimer?.cancel();
    _driveTimer = Timer.periodic(const Duration(seconds: 4), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      final next = _driveStep + 1;
      if (next >= _sampleDrivePath.length) {
        timer.cancel();
        return;
      }
      final from = _sampleDrivePath[_driveStep];
      final to = _sampleDrivePath[next];
      setState(() {
        _driveStep = next;
        _vehiclePosition = to;
        _vehicleBearing = _computeBearing(from, to);
      });
      _recenterDriveCamera();
      if (next == 1 || next == 4 || next == _sampleDrivePath.length - 1) {
        _announceStep(next);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final appState = context.watch<AppState>();

    if (!appState.settingsLoaded) {
      return Container(
        color: const Color(0xFF0F172A),
        child: const Center(
          child: CircularProgressIndicator(strokeWidth: 2),
        ),
      );
    }

    if (!appState.hasMapsApiKey) {
      return Container(
        color: const Color(0xFF0F172A),
        padding: const EdgeInsets.all(16),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.map_outlined,
                size: 36,
                color: Color(0xFF94A3B8),
              ),
              const SizedBox(height: 12),
              const Text(
                'Add Google Maps API key in Settings',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                  color: Color(0xFFE2E8F0),
                ),
              ),
              const SizedBox(height: 12),
              OutlinedButton(
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const SettingsPage(),
                    ),
                  );
                },
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF38BDF8),
                  side: const BorderSide(color: Color(0xFF334155)),
                ),
                child: const Text(
                  'Open Settings',
                  style: TextStyle(fontSize: 12),
                ),
              ),
            ],
          ),
        ),
      );
    }

    final Set<Marker> markers = <Marker>{
      Marker(
        markerId: const MarkerId('vehicle_puck'),
        position: _vehiclePosition,
        rotation: _vehicleBearing,
        flat: true,
        anchor: const Offset(0.5, 0.5),
        icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueAzure),
      ),
      if (_isNavigating)
        Marker(
          markerId: const MarkerId('destination_pin'),
          position: _sampleDrivePath.last,
          icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueGreen),
        ),
    };

    final Set<Polyline> polylines = _isNavigating
        ? <Polyline>{
            const Polyline(
              polylineId: PolylineId('active_drive_route'),
              color: Color(0xFF38BDF8),
              width: 6,
              points: _sampleDrivePath,
            ),
          }
        : <Polyline>{};

    return Stack(
      children: [
        GoogleMap(
          initialCameraPosition: CameraPosition(
            target: _vehiclePosition,
            zoom: 16.5,
            tilt: 45.0,
            bearing: _vehicleBearing,
          ),
          mapType: MapType.normal,
          trafficEnabled: _trafficEnabled,
          buildingsEnabled: true,
          compassEnabled: widget.isFullscreen,
          zoomControlsEnabled: false,
          mapToolbarEnabled: false,
          myLocationButtonEnabled: false,
          markers: markers,
          polylines: polylines,
          gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
            Factory<OneSequenceGestureRecognizer>(
              () => EagerGestureRecognizer(),
            ),
          },
          onMapCreated: (GoogleMapController controller) {
            controller.setMapStyle(_darkAutomotiveMapStyle);
            if (!_controllerCompleter.isCompleted) {
              _controllerCompleter.complete(controller);
            }
          },
        ),
        Positioned(
          top: 10,
          left: 10,
          right: 10,
          child: _isNavigating
              ? Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFF0F5132),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.turn_slight_right_rounded,
                        color: Colors.white,
                        size: 22,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              '${((_sampleDrivePath.length - 1 - _driveStep) * 0.4).toStringAsFixed(1)} mi',
                              style: const TextStyle(
                                fontSize: 11,
                                color: Color(0xFFA7F3D0),
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              _sampleDriveInstructions[
                                  _driveStep.clamp(0, _sampleDriveInstructions.length - 1)],
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 12,
                                color: Colors.white,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        icon: const Icon(
                          Icons.record_voice_over_rounded,
                          color: Colors.white,
                          size: 18,
                        ),
                        tooltip: 'Speak current direction',
                        constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                        padding: EdgeInsets.zero,
                        onPressed: () => _announceStep(_driveStep),
                      ),
                    ],
                  ),
                )
              : Align(
                  alignment: Alignment.centerLeft,
                  child: Material(
                    color: const Color(0xEB131923),
                    borderRadius: BorderRadius.circular(12),
                    child: InkWell(
                      onTap: _toggleNavigation,
                      borderRadius: BorderRadius.circular(12),
                      child: const Padding(
                        padding: EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 9,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.navigation_rounded,
                              size: 16,
                              color: Color(0xFF38BDF8),
                            ),
                            SizedBox(width: 6),
                            Text(
                              'Start Drive',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFFF8FAFC),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
        ),
        Positioned(
          right: 10,
          bottom: _isNavigating ? 58 : 12,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _MapHudIconButton(
                icon: _voiceEnabled
                    ? Icons.volume_up_rounded
                    : Icons.volume_off_rounded,
                active: _voiceEnabled,
                tooltip: _voiceEnabled
                    ? 'Mute voice directions'
                    : 'Unmute voice directions',
                onPressed: () {
                  final next = !_voiceEnabled;
                  setState(() => _voiceEnabled = next);
                  if (!next) {
                    _voiceService.stop();
                  }
                },
              ),
              const SizedBox(height: 8),
              _MapHudIconButton(
                icon: Icons.traffic_rounded,
                active: _trafficEnabled,
                tooltip: 'Toggle Traffic',
                onPressed: () {
                  setState(() => _trafficEnabled = !_trafficEnabled);
                },
              ),
              const SizedBox(height: 8),
              _MapHudIconButton(
                icon: Icons.my_location_rounded,
                active: false,
                tooltip: 'Recenter',
                onPressed: _recenterDriveCamera,
              ),
            ],
          ),
        ),
        if (_isNavigating)
          Positioned(
            left: 10,
            right: 10,
            bottom: 10,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: const Color(0xEB131923),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    '${(_sampleDrivePath.length - _driveStep) * 2} min · Market St',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF10B981),
                    ),
                  ),
                  TextButton(
                    onPressed: _toggleNavigation,
                    style: TextButton.styleFrom(
                      foregroundColor: const Color(0xFFFDA4AF),
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      minimumSize: const Size(44, 32),
                    ),
                    child: const Text('End'),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _MapHudIconButton extends StatelessWidget {
  const _MapHudIconButton({
    required this.icon,
    required this.active,
    required this.tooltip,
    required this.onPressed,
  });

  final IconData icon;
  final bool active;
  final String tooltip;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: const Color(0xEB131923),
      borderRadius: BorderRadius.circular(10),
      child: IconButton(
        icon: Icon(
          icon,
          size: 18,
          color: active ? const Color(0xFF38BDF8) : const Color(0xFFCBD5E1),
        ),
        tooltip: tooltip,
        constraints: const BoxConstraints(minWidth: 38, minHeight: 38),
        padding: EdgeInsets.zero,
        onPressed: onPressed,
      ),
    );
  }
}
