import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../app_state.dart';
import '../services/api_key_manager.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key});

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  final TextEditingController _mapsKeyController = TextEditingController();
  final TextEditingController _vlcSourceController = TextEditingController();
  final TextEditingController _vlcDeepLinkController = TextEditingController();

  bool _obscureMapsKey = true;
  bool _isLoading = true;
  bool _isSaving = false;

  @override
  void initState() {
    super.initState();
    _loadExistingSettings();
  }

  Future<void> _loadExistingSettings() async {
    final savedMapsKey = await ApiKeyManager.getMapsKey();
    final savedVlcSource = await ApiKeyManager.getVlcUrl();
    final savedVlcDeepLink = await ApiKeyManager.getVlcDeepLink();

    if (!mounted) return;

    setState(() {
      _mapsKeyController.text = savedMapsKey ?? '';
      _vlcSourceController.text =
          (savedVlcSource != null && savedVlcSource.trim().isNotEmpty)
              ? savedVlcSource
              : ApiKeyManager.defaultSampleVlcMedia;
      _vlcDeepLinkController.text =
          (savedVlcDeepLink != null && savedVlcDeepLink.trim().isNotEmpty)
              ? savedVlcDeepLink
              : ApiKeyManager.defaultVlcDeepLink;
      _isLoading = false;
    });
  }

  Future<void> _saveSettings() async {
    setState(() => _isSaving = true);

    await ApiKeyManager.saveMapsKey(_mapsKeyController.text.trim());
    await ApiKeyManager.saveVlcUrl(
      _vlcSourceController.text.trim().isEmpty
          ? ApiKeyManager.defaultSampleVlcMedia
          : _vlcSourceController.text.trim(),
    );
    await ApiKeyManager.saveVlcDeepLink(
      _vlcDeepLinkController.text.trim().isEmpty
          ? ApiKeyManager.defaultVlcDeepLink
          : _vlcDeepLinkController.text.trim(),
    );

    if (!mounted) return;
    await context.read<AppState>().loadSettings();

    if (!mounted) return;
    setState(() => _isSaving = false);

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Settings saved securely'),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  Future<void> _clearAllSettings() async {
    await ApiKeyManager.clearWorkbenchSettings();
    if (!mounted) return;
    await context.read<AppState>().loadSettings();
    await _loadExistingSettings();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Stored Maps & VLC settings cleared'),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  Future<void> _showKeyGuideDialog({
    required String title,
    required List<String> steps,
    String? docsUrl,
    String? docsLabel,
  }) async {
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        backgroundColor: const Color(0xFF131923),
        title: Text(
          title,
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (int i = 0; i < steps.length; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  '${i + 1}. ${steps[i]}',
                  style: const TextStyle(
                    fontSize: 13,
                    color: Color(0xFFCBD5E1),
                    height: 1.4,
                  ),
                ),
              ),
          ],
        ),
        actions: [
          if (docsUrl != null && docsLabel != null)
            TextButton(
              onPressed: () async {
                Navigator.of(dialogContext).pop();
                await launchUrl(
                  Uri.parse(docsUrl),
                  mode: LaunchMode.externalApplication,
                );
              },
              child: Text(docsLabel),
            ),
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  void dispose() {
    _mapsKeyController.dispose();
    _vlcSourceController.dispose();
    _vlcDeepLinkController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Settings · Workbench'),
      ),
      body: _isLoading
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text(
                          'Google Maps Platform',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      IconButton(
                        icon: const Icon(
                          Icons.info_outline_rounded,
                          size: 20,
                          color: Color(0xFF94A3B8),
                        ),
                        tooltip:
                            '1. Open Google Cloud Console  2. Enable Maps SDK for Android  3. Create API Key',
                        onPressed: () => _showKeyGuideDialog(
                          title: 'How to get a Google Maps API Key',
                          steps: const [
                            'Open Google Cloud Console and select or create a billing-enabled project.',
                            'Enable "Maps SDK for Android" under APIs & Services > Library.',
                            'Go to APIs & Services > Credentials > Create Credentials > API Key, then paste it here and in AndroidManifest.xml.',
                          ],
                          docsUrl:
                              'https://console.cloud.google.com/google/maps-apis/credentials',
                          docsLabel: 'Open Cloud Console',
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Stored in Android Keystore via Flutter Secure Storage without rebuilding.',
                    style: TextStyle(fontSize: 13, color: Color(0xFF94A3B8)),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _mapsKeyController,
                    obscureText: _obscureMapsKey,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: InputDecoration(
                      labelText: 'Google Maps API Key',
                      hintText: 'AIza...',
                      border: const OutlineInputBorder(),
                      filled: true,
                      fillColor: const Color(0xFF131923),
                      suffixIcon: IconButton(
                        icon: Icon(
                          _obscureMapsKey
                              ? Icons.visibility_outlined
                              : Icons.visibility_off_outlined,
                        ),
                        tooltip: _obscureMapsKey ? 'Show key' : 'Hide key',
                        onPressed: () {
                          setState(() => _obscureMapsKey = !_obscureMapsKey);
                        },
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  const Divider(),
                  const SizedBox(height: 20),
                  Row(
                    children: [
                      const Expanded(
                        child: Text(
                          'VLC Media Player',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      IconButton(
                        icon: const Icon(
                          Icons.info_outline_rounded,
                          size: 20,
                          color: Color(0xFF94A3B8),
                        ),
                        tooltip:
                            'No API key needed — enter a local/external file path or use VLC Library',
                        onPressed: () => _showKeyGuideDialog(
                          title: 'VLC Media Player Setup',
                          steps: const [
                            'No API key is required for VLC.',
                            'Optionally enter a default local Android file path (e.g. /storage/emulated/0/Movies/sample.mp4), or browse internal storage and connected USB/SD drives in the VLC Library tab.',
                            'Keep vlc:// as the app launch scheme to open VLC for Android.',
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Default local media file path (e.g. /storage/emulated/0/Movies/clip.mp4) or URI, plus the VLC app launch scheme.',
                    style: TextStyle(fontSize: 13, color: Color(0xFF94A3B8)),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _vlcSourceController,
                    autocorrect: false,
                    decoration: const InputDecoration(
                      labelText: 'Default Media File Path or URI',
                      hintText: '/storage/emulated/0/Movies/sample.mp4',
                      border: OutlineInputBorder(),
                      filled: true,
                      fillColor: Color(0xFF131923),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _vlcDeepLinkController,
                    autocorrect: false,
                    decoration: const InputDecoration(
                      labelText: 'VLC App Launch URI',
                      hintText: ApiKeyManager.defaultVlcDeepLink,
                      border: OutlineInputBorder(),
                      filled: true,
                      fillColor: Color(0xFF131923),
                    ),
                  ),
                  const SizedBox(height: 24),
                  SizedBox(
                    height: 48,
                    child: ElevatedButton(
                      onPressed: _isSaving ? null : _saveSettings,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF38BDF8),
                        foregroundColor: const Color(0xFF0B0F17),
                        textStyle: const TextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 15,
                        ),
                      ),
                      child: _isSaving
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Text('Save Settings'),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextButton(
                    onPressed: _clearAllSettings,
                    child: const Text(
                      'Clear Stored Settings',
                      style: TextStyle(color: Color(0xFF94A3B8)),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
