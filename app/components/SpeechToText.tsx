"use client";

import { useSpeechToText, LANGUAGES } from "@/app/hooks/useSpeechToText";
import CaptionPanel from "./CaptionPanel";

export default function SpeechToText() {
  const {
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
  } = useSpeechToText();

  const targetLangName = LANGUAGES.find(
    (l) => l.code === targetLanguage,
  )?.name;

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
                Recording
                {translationEnabled
                  ? ` (translating to ${targetLangName})`
                  : ""}
                …
              </span>
            </>
          )}
          {state === "starting" && (
            <span className="text-sm text-zinc-600 dark:text-zinc-400">
              Starting…
            </span>
          )}
          {state === "stopping" && (
            <span className="text-sm text-zinc-600 dark:text-zinc-400">
              Processing final results…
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

      {/* Captions Display */}
      <div className="flex flex-col gap-4">
        <CaptionPanel
          title={translationEnabled ? "Original" : "Transcription"}
          captions={originalCaptions}
          emptyText={
            state === "idle"
              ? "Click 'Start Recording' and speak into your microphone…"
              : "Listening…"
          }
        />

        {translationEnabled && (
          <CaptionPanel
            title={`Translation (${targetLangName})`}
            captions={translationCaptions}
            emptyText={
              state === "idle"
                ? "Translation will appear here…"
                : "Translating…"
            }
            variant="blue"
          />
        )}
      </div>

      {/* Caption stats */}
      {(originalCaptions.length > 0 || translationCaptions.length > 0) && (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {originalCaptions.length} speaker
          {originalCaptions.length !== 1 ? "s" : ""} active
          {translationEnabled &&
            ` • ${translationCaptions.length} translation${translationCaptions.length !== 1 ? "s" : ""}`}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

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
