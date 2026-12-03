export class NavVoiceService {
  private onSpeakingChanged: (speaking: boolean) => void;
  private safetyTimer: number | null = null;

  constructor(onSpeakingChanged: (speaking: boolean) => void) {
    this.onSpeakingChanged = onSpeakingChanged;
  }

  private clearSafetyTimer(): void {
    if (this.safetyTimer !== null) {
      window.clearTimeout(this.safetyTimer);
      this.safetyTimer = null;
    }
  }

  private finishSpeaking = (): void => {
    this.clearSafetyTimer();
    this.onSpeakingChanged(false);
  };

  speak(instruction: string): void {
    const cleaned = instruction.trim();
    if (!cleaned) return;

    this.clearSafetyTimer();
    this.onSpeakingChanged(true);

    // Ensure playback always resumes even if speechSynthesis callback is delayed
    this.safetyTimer = window.setTimeout(this.finishSpeaking, 7000);

    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    ) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(cleaned);
        utterance.lang = 'en-US';
        utterance.rate = 0.95;
        utterance.pitch = 1.0;
        utterance.onend = this.finishSpeaking;
        utterance.onerror = this.finishSpeaking;
        window.speechSynthesis.speak(utterance);
        return;
      } catch {
        // Fallback relies on safety timer below
      }
    }
  }

  stop(): void {
    this.clearSafetyTimer();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.onSpeakingChanged(false);
  }

  dispose(): void {
    this.stop();
  }
}
