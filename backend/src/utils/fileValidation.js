import path from 'node:path';
import { ALLOWED_FILE_TYPES } from '../config.js';

function matchesSignature(ext, buffer) {
  if (!buffer || buffer.length < 4) return false;

  if (ext === 'pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (ext === 'png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (ext === 'jpg' || ext === 'jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === 'docx') {
    // DOCX files are ZIP archives starting with PK\x03\x04
    return buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  }

  return false;
}

export function sanitizeFileName(rawName) {
  const base = path.basename(String(rawName || '').replace(/\\/g, '/')).trim();
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 180);
}

export function validateUploadedFile(file) {
  if (!file || !file.buffer || file.size === 0) {
    return { ok: false, error: 'Please choose a non-empty file to upload.' };
  }

  const cleanName = sanitizeFileName(file.originalname);
  if (!cleanName) {
    return { ok: false, error: 'Invalid file name.' };
  }

  const ext = path.extname(cleanName).slice(1).toLowerCase();
  const rule = ALLOWED_FILE_TYPES[ext];
  if (!rule) {
    return {
      ok: false,
      error: 'Unsupported file type. Allowed formats: PDF, PNG, JPG, DOCX.',
    };
  }

  const declaredMime = String(file.mimetype || '').toLowerCase();
  if (declaredMime && !rule.mimes.includes(declaredMime)) {
    return {
      ok: false,
      error: `MIME type "${declaredMime}" does not match .${ext} files.`,
    };
  }

  if (!matchesSignature(ext, file.buffer)) {
    return {
      ok: false,
      error: `File contents do not look like a valid ${rule.label} file.`,
    };
  }

  return {
    ok: true,
    cleanName,
    mimeType: rule.canonicalMime,
    ext,
    label: rule.label,
  };
}
