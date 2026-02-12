"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SonioxClient } from "@soniox/speech-to-text-web";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TranscriptionState = "idle" | "starting" | "recording" | "stopping";

/** A finalized caption segment with its own expiration */
export type CaptionSegment = {
  text: string;
  timestamp: number;
  language?: string;
};

/** Per-speaker caption data */
export type SpeakerCaption = {
  segments: CaptionSegment[];
  pendingText: string;
  language?: string;
};

/** Per-speaker caption lookup keyed by speaker ID (stringified number) */
export type SpeakerCaptions = Record<string, SpeakerCaption>;

/** Caption state: speaker -> their caption data */
export type CaptionState = {
  original: SpeakerCaptions;
  translation: SpeakerCaptions;
};

/** A single caption entry ready for display */
export type CaptionDisplayEntry = {
  speaker: number;
  text: string;
  language?: string;
  hasPending: boolean;
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** How long to show each caption segment (in milliseconds) */
const SEGMENT_TIMEOUT_MS = 4000;

/** Maximum segments to show per speaker (prevents too much text) */
const MAX_SEGMENTS_PER_SPEAKER = 2;

export const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "zh", name: "Chinese" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "ar", name: "Arabic" },
  { code: "ru", name: "Russian" },
  { code: "hi", name: "Hindi" },
] as const;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** Convert speaker captions to a sorted display array */
function buildCaptionDisplay(
  captions: SpeakerCaptions,
  now: number,
): CaptionDisplayEntry[] {
  return Object.entries(captions)
    .filter(([, caption]) => {
      const hasValidSegments = caption.segments.some(
        (seg) => now - seg.timestamp < SEGMENT_TIMEOUT_MS,
      );
      return hasValidSegments || caption.pendingText.length > 0;
    })
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([speakerKey, caption]) => {
      const validSegments = caption.segments.filter(
        (seg) => now - seg.timestamp < SEGMENT_TIMEOUT_MS,
      );
      const segmentText = validSegments.map((s) => s.text).join("");
      const fullText = segmentText + caption.pendingText;

      return {
        speaker: Number(speakerKey),
        text: fullText,
        language: caption.language,
        hasPending: caption.pendingText.length > 0,
      };
    });
}

/** Find the earliest segment timestamp across all caption groups */
function getEarliestSegmentTimestamp(captions: CaptionState): number | null {
  let earliest: number | null = null;
  for (const group of [captions.original, captions.translation]) {
    for (const caption of Object.values(group)) {
      for (const seg of caption.segments) {
        if (earliest === null || seg.timestamp < earliest) {
          earliest = seg.timestamp;
        }
      }
    }
  }
  return earliest;
}

/** Remove expired segments from a SpeakerCaptions object (mutates in place) */
function cleanupExpiredSegments(
  obj: SpeakerCaptions,
  currentTime: number,
): boolean {
  let changed = false;
  for (const [speaker, caption] of Object.entries(obj)) {
    const validSegments = caption.segments.filter(
      (seg) => currentTime - seg.timestamp < SEGMENT_TIMEOUT_MS,
    );

    if (validSegments.length !== caption.segments.length) {
      changed = true;
      if (validSegments.length === 0 && !caption.pendingText) {
        delete obj[speaker];
      } else {
        obj[speaker] = { ...caption, segments: validSegments };
      }
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export type UseSpeechToTextReturn = {
  state: TranscriptionState;
  error: string | null;
  originalCaptions: CaptionDisplayEntry[];
  translationCaptions: CaptionDisplayEntry[];
  translationEnabled: boolean;
  setTranslationEnabled: (enabled: boolean) => void;
  targetLanguage: string;
  setTargetLanguage: (lang: string) => void;
  handleStart: () => void;
  handleStop: () => void;
  handleCancel: () => void;
};

export function useSpeechToText(): UseSpeechToTextReturn {
  const [state, setState] = useState<TranscriptionState>("idle");
  const [captions, setCaptions] = useState<CaptionState>({
    original: {},
    translation: {},
  });
  const [error, setError] = useState<string | null>(null);
  const [translationEnabled, setTranslationEnabled] = useState(false);
  const [targetLanguage, setTargetLanguage] = useState("en");
  const [now, setNow] = useState(() => Date.now());
  const clientRef = useRef<SonioxClient | null>(null);

  // ---- Actions ----

  const handleStart = useCallback(() => {
    setError(null);
    setCaptions({ original: {}, translation: {} });
    setState("starting");

    const client = new SonioxClient({
      apiKey: process.env.NEXT_PUBLIC_SONIOX_API_KEY || "",

      onStarted: () => {
        setState("recording");
      },

      onFinished: () => {
        setState("idle");
      },

      onPartialResult: (result) => {
        const timestamp = Date.now();

        // Group tokens by speaker and translation status
        const updates = new Map<
          string,
          {
            speaker: number;
            isTranslation: boolean;
            finalText: string;
            pendingText: string;
            language?: string;
          }
        >();

        for (const token of result.tokens) {
          const text = token.text.trim();
          if (text === "<end>" || text === "<eos>" || text.startsWith("<")) {
            continue;
          }

          const speaker = Number(token.speaker ?? 0);
          const isTranslation = token.translation_status === "translation";
          const key = `${speaker}-${isTranslation}`;

          let update = updates.get(key);
          if (!update) {
            update = {
              speaker,
              isTranslation,
              finalText: "",
              pendingText: "",
              language: undefined,
            };
            updates.set(key, update);
          }

          if (token.is_final) {
            update.finalText += token.text;
          } else {
            update.pendingText += token.text;
          }

          if (token.language) {
            update.language = token.language;
          }
        }

        setCaptions((prev) => {
          const newOriginal = { ...prev.original };
          const newTranslation = { ...prev.translation };

          for (const [, update] of updates) {
            const target = update.isTranslation ? newTranslation : newOriginal;
            const k = String(update.speaker);
            const existing = target[k];

            if (existing) {
              const newSegments = [...existing.segments];
              if (update.finalText) {
                newSegments.push({
                  text: update.finalText,
                  timestamp,
                  language: update.language,
                });
                while (newSegments.length > MAX_SEGMENTS_PER_SPEAKER) {
                  newSegments.shift();
                }
              }

              target[k] = {
                segments: newSegments,
                pendingText: update.pendingText,
                language: update.language || existing.language,
              };
            } else {
              const segments: CaptionSegment[] = [];
              if (update.finalText) {
                segments.push({
                  text: update.finalText,
                  timestamp,
                  language: update.language,
                });
              }
              target[k] = {
                segments,
                pendingText: update.pendingText,
                language: update.language,
              };
            }
          }

          return { original: newOriginal, translation: newTranslation };
        });
      },

      onError: (status, message) => {
        setError(`${status}: ${message}`);
        setState("idle");
      },
    });

    clientRef.current = client;

    client.start({
      model: "stt-rt-v3",
      languageHints: ["zh", "ja", "en"],
      enableSpeakerDiarization: true,
      enableLanguageIdentification: true,
      enableEndpointDetection: true,
      ...(translationEnabled && {
        translation: {
          type: "one_way" as const,
          target_language: targetLanguage,
        },
      }),
    });
  }, [translationEnabled, targetLanguage]);

  const handleStop = useCallback(() => {
    if (clientRef.current) {
      setState("stopping");
      clientRef.current.stop();
    }
  }, []);

  const handleCancel = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.cancel();
      setState("idle");
    }
  }, []);

  // ---- Effects ----

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (clientRef.current) {
        clientRef.current.cancel();
      }
    };
  }, []);

  // Schedule precise cleanup when the earliest segment expires
  useEffect(() => {
    const earliest = getEarliestSegmentTimestamp(captions);
    if (earliest === null) return;

    const expiresAt = earliest + SEGMENT_TIMEOUT_MS;
    const delay = Math.max(0, expiresAt - Date.now());

    const timer = setTimeout(() => {
      const currentTime = Date.now();
      setNow(currentTime);

      setCaptions((prev) => {
        const newOriginal = { ...prev.original };
        const newTranslation = { ...prev.translation };

        const a = cleanupExpiredSegments(newOriginal, currentTime);
        const b = cleanupExpiredSegments(newTranslation, currentTime);

        return a || b
          ? { original: newOriginal, translation: newTranslation }
          : prev;
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [captions]);

  // ---- Derived data ----

  const originalCaptions = useMemo(
    () => buildCaptionDisplay(captions.original, now),
    [captions.original, now],
  );
  const translationCaptions = useMemo(
    () => buildCaptionDisplay(captions.translation, now),
    [captions.translation, now],
  );

  return {
    state,
    error,
    originalCaptions,
    translationCaptions,
    translationEnabled,
    setTranslationEnabled,
    targetLanguage,
    setTargetLanguage,
    handleStart,
    handleStop,
    handleCancel,
  };
}
