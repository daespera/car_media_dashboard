import 'dart:async';
import 'package:audio_session/audio_session.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_tts/flutter_tts.dart';

class NavVoiceService {
  NavVoiceService({
    required this.onSpeakingChanged,
  });

  final ValueChanged<bool> onSpeakingChanged;

  final FlutterTts _tts = FlutterTts();
  AudioSession? _audioSession;
  bool _initialized = false;
  Timer? _safetyTimer;

  Future<void> _ensureInitialized() async {
    if (_initialized) return;
    _initialized = true;

    _audioSession = await AudioSession.instance;
    await _audioSession?.configure(
      const AudioSessionConfiguration(
        avAudioSessionCategory: AVAudioSessionCategory.playback,
        avAudioSessionCategoryOptions:
            AVAudioSessionCategoryOptions.interruptSpokenAudioAndMixWithOthers,
        avAudioSessionMode: AVAudioSessionMode.voicePrompt,
        androidAudioAttributes: AndroidAudioAttributes(
          contentType: AndroidAudioContentType.speech,
          usage: AndroidAudioUsage.assistanceNavigationGuidance,
        ),
        androidAudioFocusGainType: AndroidAudioFocusGainType.gainTransient,
        androidWillPauseWhenDucked: true,
      ),
    );

    await _tts.setLanguage('en-US');
    await _tts.setSpeechRate(0.5);
    await _tts.setPitch(1.0);
    await _tts.awaitSpeakCompletion(false);

    _tts.setCompletionHandler(_finishSpeaking);
    _tts.setCancelHandler(_finishSpeaking);
    _tts.setErrorHandler((_) => _finishSpeaking());
  }

  Future<void> speak(String instruction) async {
    final cleaned = instruction.trim();
    if (cleaned.isEmpty) return;

    await _ensureInitialized();
    _safetyTimer?.cancel();

    // Request transient audio focus so external apps (e.g. Spotify) pause while speaking,
    // and notify AppState so embedded VLC pauses and resumes afterward.
    await _audioSession?.setActive(true);
    onSpeakingChanged(true);

    // Ensure playback always resumes even if TTS completion callback is delayed
    _safetyTimer = Timer(const Duration(seconds: 7), _finishSpeaking);

    await _tts.stop();
    await _tts.speak(cleaned);
  }

  Future<void> stop() async {
    _safetyTimer?.cancel();
    if (_initialized) {
      await _tts.stop();
    }
    await _finishSpeaking();
  }

  Future<void> _finishSpeaking() async {
    _safetyTimer?.cancel();
    onSpeakingChanged(false);
    await _audioSession?.setActive(false);
  }

  Future<void> dispose() async {
    await stop();
  }
}
