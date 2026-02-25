---
name: S3 Audio Storage Integration
overview: Add S3-compatible object storage as an optional audio storage layer. When configured, files are uploaded to the user's bucket first, then the public URL is passed to Soniox via `audio_url` (instead of `file_id`). This enables audio playback in the transcript viewer. Works with any S3-compatible provider (Cloudflare R2, AWS S3, MinIO, Backblaze B2, DigitalOcean Spaces, etc.).
todos:
  - id: settings-store
    content: Add 5 S3 fields (s3Endpoint, s3AccessKeyId, s3SecretAccessKey, s3BucketName, s3PublicUrl) to useSettings.ts
    status: completed
  - id: settings-ui
    content: Add S3-compatible Storage section to GeneralSettings.tsx with inputs for the 5 fields
    status: completed
  - id: install-sdk
    content: Install @aws-sdk/client-s3 and @aws-sdk/lib-storage
    status: completed
  - id: s3-upload-lib
    content: Create lib/s3.ts with uploadToS3() using S3Client + multipart Upload
    status: completed
  - id: transcription-flow
    content: "Modify useAsyncTranscription.ts start() to branch: S3 configured -> upload to S3 + use audio_url; otherwise keep current file_id flow"
    status: completed
  - id: audio-playback
    content: Add audio player and click-to-seek to TranscriptViewer.tsx when audioUrl is provided
    status: completed
  - id: pass-audio-url
    content: Pass audio_url from Transcription data through TranscriptionList and GenerateSubtitles to TranscriptViewer
    status: completed
isProject: false
---

# S3-Compatible Audio Storage and Playback Integration

## Architecture

```mermaid
flowchart LR
    subgraph current [Current Flow]
        A1[User selects file] --> B1["Upload to Soniox /files"]
        B1 --> C1["Create transcription with file_id"]
    end
    subgraph proposed [Proposed Flow - S3 Configured]
        A2[User selects file] --> B2["Upload to S3 via @aws-sdk/client-s3"]
        B2 --> C2["Public URL: publicPrefix/key"]
        C2 --> D2["Create transcription with audio_url"]
        C2 --> E2["Audio playback in viewer"]
    end
```

When S3 storage is **not** configured, the current Soniox Files API flow is preserved as-is (backward compatible).

Compatible with any S3-compatible provider: Cloudflare R2, AWS S3, MinIO, Backblaze B2, DigitalOcean Spaces, etc.

---

## 1. Add S3 settings to Zustand store

**File:** [app/hooks/useSettings.ts](app/hooks/useSettings.ts)

Add 5 new fields to `CaptionSettingsState`:

- `s3Endpoint: string` -- S3-compatible endpoint URL (e.g. `https://<account>.r2.cloudflarestorage.com`, `https://s3.amazonaws.com`, `https://s3.us-east-005.backblazeb2.com`)
- `s3AccessKeyId: string` -- Access Key ID
- `s3SecretAccessKey: string` -- Secret Access Key
- `s3BucketName: string` -- Bucket name
- `s3PublicUrl: string` -- Public URL prefix for the bucket (e.g. `https://media.example.com`, `https://pub-xxx.r2.dev`, `https://my-bucket.s3.amazonaws.com`)

All default to `''`. A helper `isS3Configured` can be derived: all 5 fields non-empty.

---

## 2. Add S3 settings UI to GeneralSettings

**File:** [components/GeneralSettings.tsx](components/GeneralSettings.tsx)

Add a new **"S3-Compatible Storage"** section below the existing "Soniox Settings" section with inputs for the 5 fields. The Access Key ID and Secret Access Key should use password-style inputs (matching the existing `sonioxApiKey` pattern). Include a note that this is optional and enables audio playback in the transcript viewer.

---

## 3. Install `@aws-sdk/client-s3` and `@aws-sdk/lib-storage`

```
bun add @aws-sdk/client-s3 @aws-sdk/lib-storage
```

---

## 4. Create S3 upload utility

**New file:** `lib/s3.ts`

- Create an `uploadToS3(file: File, settings: S3Settings)` function
- Uses `S3Client` configured with the user-provided endpoint
- Uses `Upload` from `@aws-sdk/lib-storage` for multipart upload
- Generates a unique object key: `audio/<uuid>/<filename>`
- Returns the public URL: `${publicUrl}/${key}`

---

## 5. Modify the async transcription flow

**File:** [app/hooks/useAsyncTranscription.ts](app/hooks/useAsyncTranscription.ts)

In the `start()` function, branch based on whether S3 is configured:

- **S3 configured:**
  1. Upload file to S3 bucket (new step, progress: "Uploading to external storage…")
  2. Create Soniox transcription with `audio_url` (skip Soniox file upload entirely)
  3. Poll and fetch transcript as before
  4. Cleanup: no Soniox file to delete (only transcription)
- **S3 not configured:**
  1. Current flow unchanged (upload to Soniox Files API, use `file_id`)

The `start()` function needs S3 settings passed in (or read from useSettings). The existing `Transcription` type from Soniox already carries `audio_url` in its response, so no data model changes needed.

---

## 6. Add audio playback to TranscriptViewer

**File:** [components/TranscriptViewer.tsx](components/TranscriptViewer.tsx)

- Add an `audioUrl` prop (optional `string | null`)
- When provided, render an `<audio>` element with controls in the toolbar area (between download buttons and settings dropdown)
- Add click-to-seek: clicking a segment timestamp seeks the audio player to that `startMs` position
- The audio element uses native browser `<audio>` with the public URL as `src`

---

## 7. Pass `audio_url` through TranscriptionList

**File:** [components/TranscriptionList.tsx](components/TranscriptionList.tsx)

The `Transcription` object from Soniox already contains `audio_url`. When opening the viewer for a past transcription, pass `audio_url` through to `TranscriptViewer`.

**File:** [components/GenerateSubtitles.tsx](components/GenerateSubtitles.tsx)

Similarly, when viewing the just-completed transcription, pass the `audio_url` (from the transcription job metadata) to `TranscriptViewer`.
