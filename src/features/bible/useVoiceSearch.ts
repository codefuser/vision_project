import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechCtor = new () => SpeechRecognitionInstance;

export function useVoiceSearch({
  lang,
  onTranscript,
}: {
  lang: "en" | "ta";
  onTranscript: (text: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);

  const toggle = useCallback(() => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }

    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      toast.error("Voice search isn't supported in this browser (try Chrome / Edge).");
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = lang === "ta" ? "ta-IN" : "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          onTranscript(transcript);
          toast.success(`Heard: "${transcript}"`);
        }
      };
      rec.onerror = (e) => {
        if (e.error !== "aborted") {
          toast.error(`Voice search error: ${e.error}`);
        }
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
        recRef.current = null;
      };
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      toast.error("Could not start voice recognition.");
    }
  }, [lang, listening, onTranscript]);

  return { listening, toggle };
}
