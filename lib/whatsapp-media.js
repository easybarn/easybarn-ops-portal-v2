import "server-only";
import { downloadMedia } from "@/lib/whatsapp-api";

// WhatsApp only keeps media for a limited time, so we copy every file into
// Supabase Storage (private bucket) the moment the message arrives.
// Files are served to signed-in staff through /api/enquiries/media/[id].

export const BUCKET = "whatsapp-media";
const MAX_BYTES = 25 * 1024 * 1024; // skip anything bigger than 25 MB

const EXT = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/3gpp": "3gp",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr",
  "application/pdf": "pdf",
};
const extFor = (mime, filename) => {
  const fromName = /\.([a-z0-9]{1,5})$/i.exec(filename || "")?.[1];
  return (fromName || EXT[String(mime).split(";")[0]] || "bin").toLowerCase();
};

let bucketReady = false;
async function ensureBucket(admin) {
  if (bucketReady) return;
  const { error } = await admin.storage.createBucket(BUCKET, { public: false });
  if (error && !/exist/i.test(error.message)) throw error;
  bucketReady = true;
}

// Download from WhatsApp and store. Returns the meta.media object to save on the message.
export async function saveMedia(admin, { messageId, clientId, mediaId, filename }) {
  const file = await downloadMedia(mediaId);
  if (file.size > MAX_BYTES) throw new Error(`File too large to keep (${Math.round(file.size / 1048576)} MB)`);
  await ensureBucket(admin);
  const path = `${clientId || "unsorted"}/${messageId}.${extFor(file.mimeType, filename)}`;
  const { error } = await admin.storage.from(BUCKET).upload(path, file.buffer, {
    contentType: file.mimeType, upsert: true,
  });
  if (error) throw error;
  return { path, mime: file.mimeType, size: file.size, ...(filename ? { filename } : {}) };
}

export async function readMedia(admin, path) {
  const { data, error } = await admin.storage.from(BUCKET).download(path);
  if (error) throw error;
  return Buffer.from(await data.arrayBuffer());
}
