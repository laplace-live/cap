"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SonioxClient } from "@soniox/speech-to-text-web";

type TranscriptionState = "idle" | "starting" | "recording" | "stopping";

// Supported languages for translation
const LANGUAGES = [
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

// How long to show each caption segment (in milliseconds)
const SEGMENT_TIMEOUT_MS = 4000;

// Maximum segments to show per speaker (prevents too much text)
const MAX_SEGMENTS_PER_SPEAKER = 2;

// A finalized caption segment with its own expiration
type CaptionSegment = {
  text: string;
  timestamp: number;
  language?: string;
};

// Per-speaker caption data
type SpeakerCaption = {
  segments: CaptionSegment[]; // Finalized segments, each expires independently
  pendingText: string; // Current non-final text
  language?: string;
};

// Per-speaker caption lookup keyed by speaker ID (stringified number)
type SpeakerCaptions = Record<string, SpeakerCaption>;

// Caption state: speaker -> their caption data
type CaptionState = {
  original: SpeakerCaptions;
  translation: SpeakerCaptions;
};

// Convert speaker captions to sorted arrays for display
// Each speaker shows: valid segments + pending text
function buildCaptionDisplay(captions: SpeakerCaptions, now: number) {
  return Object.entries(captions)
    .filter(([, caption]) => {
      const hasValidSegments = caption.segments.some(
        (seg) => now - seg.timestamp < SEGMENT_TIMEOUT_MS
      );
      return hasValidSegments || caption.pendingText.length > 0;
    })
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([speakerKey, caption]) => {
      const validSegments = caption.segments.filter(
        (seg) => now - seg.timestamp < SEGMENT_TIMEOUT_MS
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

export default function SpeechToText() {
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
        // Build: finalText (to become segment) and pendingText (non-final)
        const updates = new Map<
          string,
          { speaker: number; isTranslation: boolean; finalText: string; pendingText: string; language?: string }
        >();

        for (const token of result.tokens) {
          // Skip special tokens
          const text = token.text.trim();
          if (text === "<end>" || text === "<eos>" || text.startsWith("<")) {
            continue;
          }

          const speaker = Number(token.speaker ?? 0);
          const isTranslation = token.translation_status === "translation";
          const key = `${speaker}-${isTranslation}`;

          let update = updates.get(key);
          if (!update) {
            update = { speaker, isTranslation, finalText: "", pendingText: "", language: undefined };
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

        // Update captions state
        setCaptions((prev) => {
          const newOriginal = { ...prev.original };
          const newTranslation = { ...prev.translation };

          for (const [, update] of updates) {
            const target = update.isTranslation ? newTranslation : newOriginal;
            const key = String(update.speaker);
            const existing = target[key];

            if (existing) {
              // If there's new finalized text, create a new segment
              const newSegments = [...existing.segments];
              if (update.finalText) {
                newSegments.push({
                  text: update.finalText,
                  timestamp,
                  language: update.language,
                });
                // Keep only the most recent segments
                while (newSegments.length > MAX_SEGMENTS_PER_SPEAKER) {
                  newSegments.shift();
                }
              }

              target[key] = {
                segments: newSegments,
                pendingText: update.pendingText, // Reset pending each time
                language: update.language || existing.language,
              };
            } else {
              // New speaker
              const segments: CaptionSegment[] = [];
              if (update.finalText) {
                segments.push({
                  text: update.finalText,
                  timestamp,
                  language: update.language,
                });
              }
              target[key] = {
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
    // Find the earliest segment timestamp across all captions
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
    if (earliest === null) return;

    const expiresAt = earliest + SEGMENT_TIMEOUT_MS;
    const delay = Math.max(0, expiresAt - Date.now());

    const timer = setTimeout(() => {
      const currentTime = Date.now();
      setNow(currentTime);

      // Clean up expired segments
      setCaptions((prev) => {
        let changed = false;
        const newOriginal = { ...prev.original };
        const newTranslation = { ...prev.translation };

        const cleanup = (obj: SpeakerCaptions) => {
          for (const [speaker, caption] of Object.entries(obj)) {
            const validSegments = caption.segments.filter(
              (seg) => currentTime - seg.timestamp < SEGMENT_TIMEOUT_MS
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
        };

        cleanup(newOriginal);
        cleanup(newTranslation);

        return changed ? { original: newOriginal, translation: newTranslation } : prev;
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [captions]);

  const originalCaptions = useMemo(() => buildCaptionDisplay(captions.original, now), [captions.original, now]);
  const translationCaptions = useMemo(() => buildCaptionDisplay(captions.translation, now), [captions.translation, now]);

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

  const targetLangName = LANGUAGES.find((l) => l.code === targetLanguage)?.name;

  return (
    <div className="flex w-full flex-col gap-6">
      {/* Translation Settings - only visible when idle */}
      {state === "idle" && (
        <div className="flex flex-wrap items-center gap-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={translationEnabled}
              onChange={(e) => setTranslationEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-blue-600 focus:ring-blue-500 dark:border-zinc-600"
            />
            <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Enable Translation
            </span>
          </label>

          {translationEnabled && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="target-lang"
                className="text-sm text-zinc-600 dark:text-zinc-400"
              >
                Translate to:
              </label>
              <select
                id="target-lang"
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value)}
                className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center gap-4">
        {state === "idle" ? (
          <button
            onClick={handleStart}
            className="flex items-center gap-2 rounded-full bg-red-500 px-6 py-3 font-medium text-white transition-colors hover:bg-red-600"
          >
            <MicIcon />
            Start Recording
          </button>
        ) : (
          <>
            <button
              onClick={handleStop}
              disabled={state === "stopping"}
              className="flex items-center gap-2 rounded-full bg-zinc-800 px-6 py-3 font-medium text-white transition-colors hover:bg-zinc-700 disabled:opacity-50"
            >
              <StopIcon />
              {state === "stopping" ? "Stopping..." : "Stop"}
            </button>
            <button
              onClick={handleCancel}
              className="flex items-center gap-2 rounded-full border border-zinc-300 px-6 py-3 font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Cancel
            </button>
          </>
        )}

        {/* Status indicator */}
        <div className="flex items-center gap-2">
          {state === "recording" && (
            <>
              <span className="relative flex h-3 w-3">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75"></span>
                <span className="relative inline-flex h-3 w-3 rounded-full bg-red-500"></span>
              </span>
              <span className="text-sm text-zinc-600 dark:text-zinc-400">
                Recording{translationEnabled ? ` (translating to ${targetLangName})` : ""}...
              </span>
            </>
          )}
          {state === "starting" && (
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Starting...</span>
          )}
          {state === "stopping" && (
            <span className="text-sm text-zinc-600 dark:text-zinc-400">
              Processing final results...
            </span>
          )}
        </div>
      </div>

      {/* Error display */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400">
          <p className="font-medium">Error</p>
          <p className="text-sm">{error}</p>
        </div>
      )}

      {/* Captions Display - Original on top, Translation on bottom */}
      <div className="flex flex-col gap-4">
        {/* Original Transcription */}
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
            {translationEnabled ? "Original" : "Transcription"}
          </h3>
          <div className="min-h-[120px] rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            {originalCaptions.length === 0 ? (
              <p className="text-zinc-400 dark:text-zinc-600">
                {state === "idle"
                  ? "Click 'Start Recording' and speak into your microphone..."
                  : "Listening..."}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {originalCaptions.map((caption) => (
                  <div key={caption.speaker} className="flex items-start gap-3">
                    <span className="shrink-0 rounded bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                      Speaker {caption.speaker + 1}
                      {caption.language && (
                        <span className="ml-1 text-zinc-400 dark:text-zinc-500">
                          {caption.language}
                        </span>
                      )}
                    </span>
                    <p
                      className={`flex-1 text-lg leading-relaxed ${
                        caption.hasPending
                          ? "text-zinc-500 dark:text-zinc-400"
                          : "text-zinc-900 dark:text-zinc-100"
                      }`}
                    >
                      {caption.text}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Translation - Below original */}
        {translationEnabled && (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-blue-600 dark:text-blue-400">
              Translation ({targetLangName})
            </h3>
            <div className="min-h-[120px] rounded-lg border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900 dark:bg-blue-950/30">
              {translationCaptions.length === 0 ? (
                <p className="text-blue-400 dark:text-blue-600">
                  {state === "idle"
                    ? "Translation will appear here..."
                    : "Translating..."}
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {translationCaptions.map((caption) => (
                    <div key={caption.speaker} className="flex items-start gap-3">
                      <span className="shrink-0 rounded bg-blue-100 px-2 py-1 text-xs font-medium text-blue-600 dark:bg-blue-900 dark:text-blue-400">
                        Speaker {caption.speaker + 1}
                        {caption.language && (
                          <span className="ml-1 text-blue-400 dark:text-blue-500">
                            {caption.language}
                          </span>
                        )}
                      </span>
                      <p
                        className={`flex-1 text-lg leading-relaxed ${
                          caption.hasPending
                            ? "text-blue-500 dark:text-blue-400"
                            : "text-blue-900 dark:text-blue-100"
                        }`}
                      >
                        {caption.text}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Caption stats */}
      {(originalCaptions.length > 0 || translationCaptions.length > 0) && (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {originalCaptions.length} speaker{originalCaptions.length !== 1 ? "s" : ""} active
          {translationEnabled && ` • ${translationCaptions.length} translation${translationCaptions.length !== 1 ? "s" : ""}`}
        </p>
      )}
    </div>
  );
}

function MicIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}
