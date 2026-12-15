import crypto from 'node:crypto';
import path from 'node:path';
import type { DocumentFormat } from '@workbench/shared';

export interface ValidationSuccess {
  ok: true;
  sanitizedName: string;
  format: DocumentFormat;
  mimeType: string;
  sha256: string;
}

export interface ValidationFailure {
  ok: false;
  sanitizedName: string;
  format: DocumentFormat;
  mimeType: string;
  sha256: string;
  errorCode: string;
  errorMessage: string;
  status: 'unsupported' | 'failed';
}

export type FileValidationResult = ValidationSuccess | ValidationFailure;

const EXTENSION_TO_FORMAT: Record<string, DocumentFormat> = {
  '.pdf': 'pdf',
  '.csv': 'csv',
  '.txt': 'txt',
  '.md': 'txt',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
};

const MIME_TO_FORMAT: Record<string, DocumentFormat> = {
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'application/csv': 'csv',
  'application/vnd.ms-excel': 'csv',
  'text/plain': 'txt',
  'text/markdown': 'txt',
  'image/png': 'image',
  'image/jpeg': 'image',
};

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.basename(rawName || 'untitled');
  const cleaned = base
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[^a-zA-Z0-9._\- ()]/g, '_')
    .trim();
  return cleaned.length > 0 ? cleaned.slice(0, 180) : 'untitled';
}

function isLikelyTextBuffer(buffer: Buffer): boolean {
  const sampleLen = Math.min(buffer.length, 4096);
  let controlCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    const byte = buffer[i]!;
    if (byte === 0) return false; // NUL byte strongly indicates binary
    if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) {
      controlCount++;
    }
  }
  return controlCount / Math.max(1, sampleLen) < 0.05;
}

function hasPdfMagic(buffer: Buffer): boolean {
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

function hasPngMagic(buffer: Buffer): boolean {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buffer.length < sig.length) return false;
  return sig.every((byte, idx) => buffer[idx] === byte);
}

function hasJpegMagic(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

export function validateUploadedFile(
  originalName: string,
  mimeType: string,
  buffer: Buffer,
  maxSizeBytes: number,
): FileValidationResult {
  const sanitizedName = sanitizeOriginalFilename(originalName);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const ext = path.extname(sanitizedName).toLowerCase();

  const extFormat = EXTENSION_TO_FORMAT[ext];
  const mimeFormat = MIME_TO_FORMAT[mimeType.toLowerCase()];
  const format: DocumentFormat = extFormat ?? mimeFormat ?? 'unknown';

  if (buffer.length === 0) {
    return {
      ok: false,
      sanitizedName,
      format,
      mimeType,
      sha256,
      errorCode: 'EMPTY_FILE',
      errorMessage: 'The uploaded file is empty (0 bytes).',
      status: 'failed',
    };
  }

  if (buffer.length > maxSizeBytes) {
    const maxMb = (maxSizeBytes / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      sanitizedName,
      format,
      mimeType,
      sha256,
      errorCode: 'FILE_TOO_LARGE',
      errorMessage: `File exceeds the maximum allowed size of ${maxMb} MB.`,
      status: 'failed',
    };
  }

  if (format === 'unknown') {
    return {
      ok: false,
      sanitizedName,
      format: 'unknown',
      mimeType,
      sha256,
      errorCode: 'UNSUPPORTED_FORMAT',
      errorMessage: `Unsupported file type "${ext || mimeType}". Supported formats: PDF, CSV, TXT, MD, PNG, JPG.`,
      status: 'unsupported',
    };
  }

  if (format === 'pdf' && !hasPdfMagic(buffer)) {
    return {
      ok: false,
      sanitizedName,
      format: 'pdf',
      mimeType,
      sha256,
      errorCode: 'INVALID_PDF_SIGNATURE',
      errorMessage: 'File has a .pdf extension/MIME type but lacks a valid %PDF- header.',
      status: 'failed',
    };
  }

  if (format === 'image' && !hasPngMagic(buffer) && !hasJpegMagic(buffer)) {
    return {
      ok: false,
      sanitizedName,
      format: 'image',
      mimeType,
      sha256,
      errorCode: 'INVALID_IMAGE_SIGNATURE',
      errorMessage: 'Image file does not match a valid PNG or JPEG binary header.',
      status: 'failed',
    };
  }

  if ((format === 'csv' || format === 'txt') && !isLikelyTextBuffer(buffer)) {
    return {
      ok: false,
      sanitizedName,
      format,
      mimeType,
      sha256,
      errorCode: 'BINARY_CONTENT_IN_TEXT_FILE',
      errorMessage: `File "${sanitizedName}" appears to contain binary data rather than readable UTF-8 text.`,
      status: 'failed',
    };
  }

  return {
    ok: true,
    sanitizedName,
    format,
    mimeType,
    sha256,
  };
}
