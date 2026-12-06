// Media storage. Works with AWS S3 or Cloudflare R2 (both speak the S3 API).
//
// Railway variables:
//   STORAGE_BUCKET             e.g. mzansibeats-media
//   STORAGE_REGION             AWS: af-south-1   |  R2: auto
//   STORAGE_ACCESS_KEY_ID
//   STORAGE_SECRET_ACCESS_KEY
//   STORAGE_ENDPOINT           AWS: leave empty  |  R2: https://<ACCOUNT_ID>.r2.cloudflarestorage.com
//
// The bucket stays PRIVATE. Nobody gets a file without a short-lived signed link,
// and the backend only hands out a play link after checking the listener's Pass.

const crypto = require('crypto');
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const MB = 1024 * 1024;

// What artists may upload
const KINDS = {
  audio: { folder: 'audio', maxBytes: 100 * MB, types: { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav' } },
  video: { folder: 'video', maxBytes: 1024 * MB, types: { 'video/mp4': 'mp4', 'video/quicktime': 'mov' } },
  cover: { folder: 'covers', maxBytes: 5 * MB, types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } },
};

const UPLOAD_LINK_SECONDS = 15 * 60;   // artist has 15 min to start the upload
const PLAY_LINK_SECONDS = 3 * 60 * 60; // a play link works for 3 hours
const COVER_LINK_SECONDS = 24 * 60 * 60;

let client = null;
function s3() {
  if (!process.env.STORAGE_BUCKET || !process.env.STORAGE_ACCESS_KEY_ID || !process.env.STORAGE_SECRET_ACCESS_KEY) {
    const err = new Error('Storage is not configured');
    err.code = 'STORAGE_NOT_CONFIGURED';
    throw err;
  }
  if (!client) {
    client = new S3Client({
      region: process.env.STORAGE_REGION || 'auto',
      endpoint: process.env.STORAGE_ENDPOINT || undefined,
      // Don't bake an automatic checksum into signed links: the browser uploads the real
      // file later, so a checksum computed now (of nothing) would make R2 reject it.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: process.env.STORAGE_ACCESS_KEY_ID,
        secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY,
      },
    });
  }
  return client;
}
const bucket = () => process.env.STORAGE_BUCKET;
const isConfigured = () => !!(process.env.STORAGE_BUCKET && process.env.STORAGE_ACCESS_KEY_ID && process.env.STORAGE_SECRET_ACCESS_KEY);

// Check an upload request; returns an error message or null
function validateUpload(kind, contentType, sizeBytes) {
  const k = KINDS[kind];
  if (!k) return 'kind must be audio, video or cover';
  if (!k.types[contentType]) return `File type not allowed for ${kind}. Allowed: ${Object.keys(k.types).join(', ')}`;
  const size = Number(sizeBytes);
  if (!(size > 0)) return 'sizeBytes required';
  if (size > k.maxBytes) return `File too big. Max ${Math.round(k.maxBytes / MB)} MB for ${kind}`;
  return null;
}

// Signed link the artist's browser uses to PUT the file straight into storage
async function createUploadLink({ artistId, kind, contentType, sizeBytes }) {
  const k = KINDS[kind];
  const key = `${k.folder}/${artistId}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${k.types[contentType]}`;
  const cmd = new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType, ContentLength: Number(sizeBytes) });
  const uploadUrl = await getSignedUrl(s3(), cmd, { expiresIn: UPLOAD_LINK_SECONDS });
  return { key, uploadUrl, method: 'PUT', headers: { 'Content-Type': contentType }, expiresInSeconds: UPLOAD_LINK_SECONDS };
}

// Short-lived link to read a private file
async function signedReadUrl(key, seconds = PLAY_LINK_SECONDS) {
  if (!key) return null;
  return getSignedUrl(s3(), new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn: seconds });
}

// Confirms the file really arrived; returns { sizeBytes, etag, contentType } or null
async function headFile(key) {
  try {
    const r = await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
    return { sizeBytes: r.ContentLength, etag: String(r.ETag || '').replace(/"/g, ''), contentType: r.ContentType };
  } catch (err) {
    if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

async function deleteFile(key) {
  if (!key) return;
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}

// Signed cover link, or a legacy public URL
async function coverUrlFor(track) {
  if (track.coverKey && isConfigured()) {
    try { return await signedReadUrl(track.coverKey, COVER_LINK_SECONDS); } catch { return ''; }
  }
  return track.coverArtUrl || '';
}

module.exports = {
  KINDS, PLAY_LINK_SECONDS, isConfigured, validateUpload, createUploadLink,
  signedReadUrl, headFile, deleteFile, coverUrlFor,
};
