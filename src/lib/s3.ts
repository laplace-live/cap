import { S3Client } from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'

export type S3Settings = {
  s3Endpoint: string
  s3AccessKeyId: string
  s3SecretAccessKey: string
  s3BucketName: string
  s3PublicUrl: string
}

export async function uploadToS3(file: File, settings: S3Settings, signal?: AbortSignal): Promise<string> {
  const client = new S3Client({
    endpoint: settings.s3Endpoint,
    region: 'auto',
    credentials: {
      accessKeyId: settings.s3AccessKeyId,
      secretAccessKey: settings.s3SecretAccessKey,
    },
    forcePathStyle: true,
  })

  // Soniox uses ^https?://[^\\s]+$ for audio_url, so we need to sanitize the filename
  const safeName = file.name.replace(/\s+/g, '_')
  const key = `audio/${crypto.randomUUID()}/${safeName}`

  const upload = new Upload({
    client,
    params: {
      Bucket: settings.s3BucketName,
      Key: key,
      Body: file,
      ContentType: file.type || 'application/octet-stream',
    },
  })

  if (signal) {
    signal.addEventListener('abort', () => upload.abort(), { once: true })
  }

  await upload.done()

  const publicBase = settings.s3PublicUrl.replace(/\/+$/, '')
  return `${publicBase}/${key}`
}
