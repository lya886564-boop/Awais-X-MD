'use strict';

/**
 * Sound Stickers (ملصقات صوتية) for Baileys 7.x — implemented in this repo.
 *
 * Wire format (protocol facts, documented by WABetaInfo / wa-sound-sticker, MIT):
 *   Message { audioStickerMessage (134): FutureProofMessage {
 *     message (1): Message { stickerMessage (26): StickerMessage {
 *       ...normal sticker fields..., premium (24) = 0, emojis (25) = "🔊",
 *       audioMessage (26): AudioMessage { mimetype = "audio/ogg; codecs=opus", ... } } } } }
 *   Sticker: animated WebP 512x512 (<= 950 KB) with a big-endian TIFF EXIF chunk
 *   under tag 0x5741 ("WA") whose JSON includes "sound-sha256" (base64 SHA-256
 *   of the unencrypted Ogg/Opus file).
 *   Audio: mono 48 kHz Ogg/Opus (<= 950 KB), uploaded via the audio media path.
 * Stock Baileys 7.x stops at proto field 114 and drops 134, so this file hooks
 * proto.Message.encode/decode in memory at runtime (no node_modules edits).
 *
 * Needs ffmpeg + ffprobe on PATH (or ffmpeg-static, like lib/converter.js).
 * No new npm dependency.
 */

const fs = require('fs');
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

let ffmpeg = null;
try { ffmpeg = require('fluent-ffmpeg'); } catch (e) {}
(function pickFfmpeg() {
    if (!ffmpeg) return;
    if (process.env.FFMPEG_PATH) return ffmpeg.setFfmpegPath(process.env.FFMPEG_PATH);
    try {
        require('child_process').execSync('ffmpeg -version', { stdio: 'ignore' });
        return; // system ffmpeg is in PATH
    } catch (e) {}
    try { ffmpeg.setFfmpegPath(require('ffmpeg-static')); } catch (e) {}
})();

const MAX_STICKER_AUDIO_BYTES = 950000;
const MAX_SOUND_STICKER_WEBP_BYTES = 950000;
const DEFAULT_MAX_DURATION_SEC = 10;
const { parseClipRange, resolveClip, DEFAULT_STICKER_SECONDS, MAX_STICKER_SECONDS } = require('./converter');

// ── Protobuf wire helpers ──────────────────────────────────────
const INSTALLED_SYMBOL = Symbol.for('wa_sound_sticker.wire_installed');
const ATTACHMENT_SYMBOL = Symbol.for('wa_sound_sticker.attachment');
const MAX_PENDING_ENTRIES = 256;
const PENDING_TTL_MS = 10 * 60 * 1000;
const pendingWeak = new WeakMap();
const pendingByEncHash = new Map();

function encodeVarint(value) {
    const parts = [];
    let n = value >>> 0;
    while (n > 0x7f) { parts.push((n & 0x7f) | 0x80); n >>>= 7; }
    parts.push(n);
    return Buffer.from(parts);
}

function decodeVarint(buf, offset) {
    let value = 0, shift = 0, bytes = 0;
    while (offset + bytes < buf.length) {
        const b = buf[offset + bytes];
        value |= (b & 0x7f) << shift;
        bytes += 1;
        if ((b & 0x80) === 0) return { value: value >>> 0, bytes, ok: true };
        shift += 7;
        if (shift > 35) return { value: 0, bytes: 0, ok: false };
    }
    return { value: 0, bytes: 0, ok: false };
}

function scanWireFields(buf) {
    const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    const fields = [];
    let i = 0;
    while (i < data.length) {
        const start = i;
        const tag = decodeVarint(data, i);
        if (!tag.ok) break;
        i += tag.bytes;
        const fieldNum = tag.value >>> 3;
        const wireType = tag.value & 0x07;
        if (wireType === 0) {
            const v = decodeVarint(data, i);
            if (!v.ok) break;
            i += v.bytes;
            fields.push({ fieldNum, wireType, start, end: i, varintVal: v.value, val: data.subarray(start + tag.bytes, i) });
        } else if (wireType === 1) {
            if (i + 8 > data.length) break;
            const val = data.subarray(i, i + 8);
            i += 8;
            fields.push({ fieldNum, wireType, start, end: i, val });
        } else if (wireType === 2) {
            const len = decodeVarint(data, i);
            if (!len.ok) break;
            const valStart = i + len.bytes;
            const valEnd = valStart + len.value;
            if (valEnd > data.length) break;
            i = valEnd;
            fields.push({ fieldNum, wireType, start, end: i, val: data.subarray(valStart, valEnd) });
        } else if (wireType === 5) {
            if (i + 4 > data.length) break;
            const val = data.subarray(i, i + 4);
            i += 4;
            fields.push({ fieldNum, wireType, start, end: i, val });
        } else break;
    }
    return fields;
}

function prunePendingCache() {
    const now = Date.now();
    for (const [k, entry] of pendingByEncHash) {
        if (now - entry.createdAt > PENDING_TTL_MS) pendingByEncHash.delete(k);
    }
    while (pendingByEncHash.size > MAX_PENDING_ENTRIES) {
        pendingByEncHash.delete(pendingByEncHash.keys().next().value);
    }
}

function registerPendingSoundSticker(stickerMessage, attachment) {
    if (!stickerMessage || typeof stickerMessage !== 'object') throw new Error('stickerMessage object is required');
    if (!attachment?.audioBytes || !attachment.audioBytes.length) throw new Error('attachment.audioBytes is required');
    const entry = {
        audioBytes: Buffer.isBuffer(attachment.audioBytes) ? attachment.audioBytes : Buffer.from(attachment.audioBytes),
        premium: attachment.premium ?? 0,
        emojis: attachment.emojis ? String(attachment.emojis) : '',
        createdAt: Date.now(),
    };
    pendingWeak.set(stickerMessage, entry);
    try {
        Object.defineProperty(stickerMessage, ATTACHMENT_SYMBOL, { value: entry, enumerable: false, configurable: true });
    } catch (e) {}
    if (stickerMessage.fileEncSha256) {
        prunePendingCache();
        pendingByEncHash.set(Buffer.from(stickerMessage.fileEncSha256).toString('hex'), entry);
    }
    return entry;
}

function lookupPendingAttachment(stickerMessage) {
    if (!stickerMessage || typeof stickerMessage !== 'object') return null;
    if (stickerMessage[ATTACHMENT_SYMBOL]) return stickerMessage[ATTACHMENT_SYMBOL];
    if (pendingWeak.has(stickerMessage)) return pendingWeak.get(stickerMessage);
    if (stickerMessage.fileEncSha256) {
        const hex = Buffer.from(stickerMessage.fileEncSha256).toString('hex');
        const entry = pendingByEncHash.get(hex);
        if (entry) {
            if (Date.now() - entry.createdAt <= PENDING_TTL_MS) return entry;
            pendingByEncHash.delete(hex);
        }
    }
    return null;
}

function cloneMessageOmitting(m, omittedKeys) {
    const rest = Object.create(Object.getPrototypeOf(m) || Object.prototype);
    for (const key of Object.keys(m)) {
        if (!omittedKeys.has(key)) rest[key] = m[key];
    }
    return rest;
}

// Hooks proto.Message.encode/decode so field 134 (audioStickerMessage) survives.
// Safe for normal messages: without a registered attachment it calls the original encode.
function installSoundStickerCodec(proto) {
    if (!proto?.Message) throw new Error('Valid Baileys proto.Message is required');
    if (proto.Message[INSTALLED_SYMBOL]) return proto;

    const origEncode = proto.Message.encode;
    const origDecode = proto.Message.decode;
    const hasNativeField134 = Object.prototype.hasOwnProperty.call(proto.Message.prototype || {}, 'audioStickerMessage');
    const hasNativeStickerAudio = Object.prototype.hasOwnProperty.call(proto.Message.StickerMessage?.prototype || {}, 'audioMessage');

    function writeStickerNodeWithAudio(w, stk, attachment) {
        w.uint32((26 << 3) | 2).fork();
        if (hasNativeStickerAudio) {
            const cleanStk = cloneMessageOmitting(stk, new Set(['premium', 'emojis', 'audioMessage']));
            proto.Message.StickerMessage.encode(cleanStk, w);
        } else {
            proto.Message.StickerMessage.encode(stk, w);
        }
        const premium = attachment?.premium ?? stk.premium ?? 0;
        const emojis = attachment?.emojis ?? stk.emojis ?? '';
        const audioBytes = attachment?.audioBytes
            || (stk.audioMessage ? proto.Message.AudioMessage.encode(stk.audioMessage).finish() : null);
        w.uint32((24 << 3) | 0).uint32(premium >>> 0);
        if (emojis) w.uint32((25 << 3) | 2).string(String(emojis));
        if (audioBytes && audioBytes.length > 0) w.uint32((26 << 3) | 2).bytes(audioBytes);
        w.ldelim();
    }

    proto.Message.encode = function encodeWithSoundStickers(m, w) {
        if (m && typeof m === 'object') {
            const attachment = m.stickerMessage ? lookupPendingAttachment(m.stickerMessage) : null;
            if (attachment) {
                const rest = cloneMessageOmitting(m, new Set(['stickerMessage', 'audioStickerMessage']));
                const writer = origEncode.call(this, rest, w);
                writer.uint32((134 << 3) | 2).fork();
                writer.uint32((1 << 3) | 2).fork();
                writeStickerNodeWithAudio(writer, m.stickerMessage, attachment);
                writer.ldelim();
                writer.ldelim();
                return writer;
            }
            if (!hasNativeField134 && m.audioStickerMessage?.message?.stickerMessage) {
                const innerMsg = m.audioStickerMessage.message;
                const innerStk = innerMsg.stickerMessage;
                const rest = cloneMessageOmitting(m, new Set(['audioStickerMessage']));
                const writer = origEncode.call(this, rest, w);
                writer.uint32((134 << 3) | 2).fork();
                writer.uint32((1 << 3) | 2).fork();
                const innerRest = cloneMessageOmitting(innerMsg, new Set(['stickerMessage']));
                origEncode.call(this, innerRest, writer);
                writeStickerNodeWithAudio(writer, innerStk, null);
                writer.ldelim();
                writer.ldelim();
                return writer;
            }
        }
        return origEncode.call(this, m, w);
    };

    proto.Message.decode = function decodeWithSoundStickers(r, l, e) {
        let rawBuf = null, startPos = 0, endPos = 0;
        if (r instanceof Uint8Array) {
            rawBuf = r; startPos = 0; endPos = l === undefined ? r.length : l;
        } else if (r && r.buf instanceof Uint8Array) {
            rawBuf = r.buf; startPos = r.pos; endPos = l === undefined ? r.len : r.pos + l;
        }
        const msg = origDecode.call(this, r, l, e);
        if (rawBuf && endPos <= rawBuf.length && endPos > startPos) {
            const topFields = scanWireFields(rawBuf.subarray(startPos, endPos));
            const f134 = topFields.find(f => f.fieldNum === 134 && f.wireType === 2);
            if (f134) {
                const fpFields = scanWireFields(f134.val);
                const f1 = fpFields.find(f => f.fieldNum === 1 && f.wireType === 2);
                if (f1) {
                    const innerMsg = proto.Message.decode(f1.val);
                    const innerFields = scanWireFields(f1.val);
                    const f26 = innerFields.find(f => f.fieldNum === 26 && f.wireType === 2);
                    if (f26 && innerMsg.stickerMessage) {
                        const stkFields = scanWireFields(f26.val);
                        for (const sf of stkFields) {
                            if (sf.fieldNum === 24 && sf.wireType === 0) innerMsg.stickerMessage.premium = sf.varintVal;
                            else if (sf.fieldNum === 25 && sf.wireType === 2) innerMsg.stickerMessage.emojis = Buffer.from(sf.val).toString('utf8');
                            else if (sf.fieldNum === 26 && sf.wireType === 2 && proto.Message.AudioMessage) innerMsg.stickerMessage.audioMessage = proto.Message.AudioMessage.decode(sf.val);
                        }
                    }
                    msg.audioStickerMessage = proto.Message.FutureProofMessage
                        ? proto.Message.FutureProofMessage.create({ message: innerMsg })
                        : { message: innerMsg };
                }
            }
        }
        return msg;
    };

    Object.defineProperty(proto.Message, INSTALLED_SYMBOL, { value: true, enumerable: false });
    return proto;
}

// ── WebP EXIF (tag 0x5741 "WA") ──────────────────────────────────
function makeWebpChunk(fourcc, data) {
    if (typeof fourcc !== 'string' || fourcc.length !== 4) throw new Error(`Invalid WebP chunk fourcc: ${fourcc}`);
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const pad = payload.length & 1;
    const out = Buffer.alloc(8 + payload.length + pad);
    out.write(fourcc, 0, 4, 'ascii');
    out.writeUInt32LE(payload.length, 4);
    payload.copy(out, 8);
    return out;
}

function readWebpChunks(webpBuffer) {
    const buf = Buffer.isBuffer(webpBuffer) ? webpBuffer : Buffer.from(webpBuffer);
    if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
        throw new Error('Invalid WebP RIFF container');
    }
    const chunks = [];
    let offset = 12;
    while (offset + 8 <= buf.length) {
        const fourcc = buf.toString('ascii', offset, offset + 4);
        const size = buf.readUInt32LE(offset + 4);
        const dataEnd = offset + 8 + size;
        if (dataEnd > buf.length) throw new Error(`Truncated WebP chunk ${fourcc} at offset ${offset}`);
        chunks.push({ fourcc, data: buf.subarray(offset + 8, dataEnd) });
        offset = dataEnd + (size & 1);
    }
    return chunks;
}

function writeUInt24LE(buf, offset, value) {
    buf[offset] = value & 0xff;
    buf[offset + 1] = (value >> 8) & 0xff;
    buf[offset + 2] = (value >> 16) & 0xff;
}

function readUInt24LE(buf, offset) {
    return buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16);
}

function packIdFor(packName = '', publisher = '') {
    const h = crypto.createHash('sha256').update(`itachi|${packName}|${publisher}`).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function buildWhatsAppStickerMeta({ packName = 'Itachi Stickers', publisher = 'Itachi', emojis = ['🔊'], soundSha256 = null } = {}) {
    const meta = { 'sticker-pack-id': packIdFor(packName, publisher) };
    if (packName) meta['sticker-pack-name'] = String(packName).slice(0, 128);
    if (publisher) meta['sticker-pack-publisher'] = String(publisher).slice(0, 128);
    meta.emojis = Array.isArray(emojis) && emojis.length ? emojis : ['🔊'];
    if (soundSha256) meta['sound-sha256'] = soundSha256;
    return meta;
}

function buildWhatsAppExif(meta) {
    const jsonBytes = Buffer.from(JSON.stringify(meta), 'utf8');
    const header = Buffer.alloc(26);
    header[0] = 0x4d; header[1] = 0x4d; header[2] = 0x00; header[3] = 0x2a; // "MM\0*" big-endian TIFF
    header.writeUInt32BE(8, 4);
    header.writeUInt16BE(1, 8);
    header.writeUInt16BE(0x5741, 10); // tag "WA"
    header.writeUInt16BE(7, 12);      // type UNDEFINED
    header.writeUInt32BE(jsonBytes.length, 14);
    header.writeUInt32BE(26, 18);     // value offset
    header.writeUInt32BE(0, 22);
    return Buffer.concat([header, jsonBytes]);
}

function inferImageDimensionsFromChunks(chunks) {
    const vp8x = chunks.find(c => c.fourcc === 'VP8X');
    if (vp8x && vp8x.data.length >= 10) {
        return { width: readUInt24LE(vp8x.data, 4) + 1, height: readUInt24LE(vp8x.data, 7) + 1 };
    }
    const vp8l = chunks.find(c => c.fourcc === 'VP8L');
    if (vp8l && vp8l.data.length >= 5 && vp8l.data[0] === 0x2f) {
        const bits = vp8l.data.readUInt32LE(1);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    const vp8 = chunks.find(c => c.fourcc === 'VP8 ');
    if (vp8 && vp8.data.length >= 10 && vp8.data[3] === 0x9d && vp8.data[4] === 0x01 && vp8.data[5] === 0x2a) {
        return { width: vp8.data.readUInt16LE(6) & 0x3fff, height: vp8.data.readUInt16LE(8) & 0x3fff };
    }
    return { width: 512, height: 512 };
}

// Inject the WhatsApp EXIF chunk (with sound-sha256) into a WebP, keeping animation.
// forceAnimatedDurationMs > 0 wraps a static WebP as a 1-frame animated one
// (needed when a still image is paired with audio).
function injectWhatsAppExif(webpBuffer, meta, { forceAnimatedDurationMs = 0 } = {}) {
    const chunks = readWebpChunks(webpBuffer);
    const exifBytes = buildWhatsAppExif(meta);
    const { width, height } = inferImageDimensionsFromChunks(chunks);
    const hasAnimChunks = chunks.some(c => c.fourcc === 'ANIM') && chunks.some(c => c.fourcc === 'ANMF');
    const vp8xChunk = chunks.find(c => c.fourcc === 'VP8X');
    const hasAlpha = Boolean(
        (vp8xChunk && (vp8xChunk.data[0] & 0x10))
        || chunks.some(c => c.fourcc === 'ALPH' || c.fourcc === 'VP8L')
    );
    let outChunks;
    if (hasAnimChunks) {
        const xmpChunks = chunks.filter(c => c.fourcc === 'XMP ');
        const filtered = chunks.filter(c => c.fourcc !== 'EXIF' && c.fourcc !== 'VP8X' && c.fourcc !== 'XMP ');
        const vp8x = Buffer.alloc(10);
        const oldFlags = vp8xChunk ? vp8xChunk.data[0] : 0;
        vp8x[0] = oldFlags | 0x02 | 0x08 | (hasAlpha ? 0x10 : 0);
        writeUInt24LE(vp8x, 4, width - 1);
        writeUInt24LE(vp8x, 7, height - 1);
        outChunks = [
            makeWebpChunk('VP8X', vp8x),
            ...filtered.map(c => makeWebpChunk(c.fourcc, c.data)),
            makeWebpChunk('EXIF', exifBytes),
            ...xmpChunks.map(c => makeWebpChunk(c.fourcc, c.data)),
        ];
    } else {
        const frameChunks = chunks.filter(c => c.fourcc === 'ALPH' || c.fourcc === 'VP8 ' || c.fourcc === 'VP8L');
        if (!frameChunks.some(c => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L')) {
            throw new Error('WebP contains no image bitstream (VP8/VP8L)');
        }
        const framePayload = Buffer.concat(frameChunks.map(c => makeWebpChunk(c.fourcc, c.data)));
        if (forceAnimatedDurationMs > 0) {
            const vp8x = Buffer.alloc(10);
            vp8x[0] = 0x02 | 0x08 | (hasAlpha ? 0x10 : 0);
            writeUInt24LE(vp8x, 4, width - 1);
            writeUInt24LE(vp8x, 7, height - 1);
            const anim = Buffer.alloc(6);
            const anmfHdr = Buffer.alloc(16);
            writeUInt24LE(anmfHdr, 0, 0);
            writeUInt24LE(anmfHdr, 3, 0);
            writeUInt24LE(anmfHdr, 6, width - 1);
            writeUInt24LE(anmfHdr, 9, height - 1);
            writeUInt24LE(anmfHdr, 12, Math.max(100, Math.min(0xffffff, Math.round(forceAnimatedDurationMs))));
            anmfHdr[15] = 0x02;
            outChunks = [
                makeWebpChunk('VP8X', vp8x),
                makeWebpChunk('ANIM', anim),
                makeWebpChunk('ANMF', Buffer.concat([anmfHdr, framePayload])),
                makeWebpChunk('EXIF', exifBytes),
            ];
        } else {
            const vp8x = Buffer.alloc(10);
            vp8x[0] = 0x08 | (hasAlpha ? 0x10 : 0);
            writeUInt24LE(vp8x, 4, width - 1);
            writeUInt24LE(vp8x, 7, height - 1);
            outChunks = [makeWebpChunk('VP8X', vp8x), framePayload, makeWebpChunk('EXIF', exifBytes)];
        }
    }
    const body = Buffer.concat(outChunks);
    const riff = Buffer.alloc(12);
    riff.write('RIFF', 0, 4, 'ascii');
    riff.writeUInt32LE(4 + body.length, 4);
    riff.write('WEBP', 8, 4, 'ascii');
    return Buffer.concat([riff, body]);
}

function parseWebpInfo(webpBuffer) {
    const chunks = readWebpChunks(webpBuffer);
    const { width, height } = inferImageDimensionsFromChunks(chunks);
    return {
        width, height,
        isAnimated: chunks.some(c => c.fourcc === 'ANIM') && chunks.some(c => c.fourcc === 'ANMF'),
        byteLength: webpBuffer.length,
    };
}

// ── Audio: video's audio track -> mono 48 kHz Ogg/Opus ─────────
function ffprobeDurationSec(filePath) {
    return new Promise((resolve) => {
        if (!ffmpeg) return resolve(null);
        ffmpeg.ffprobe(filePath, (err, data) => {
            if (err) return resolve(null);
            const d = data?.format?.duration;
            resolve(typeof d === 'number' && d > 0 ? d : null);
        });
    });
}

// Returns { oggBuffer, durationSec, seconds } or null when the video has no audio.
// opts.clip: {start,duration} selected segment (7.12 = 7s..12s). End past the media is clamped;
// throws START_BEYOND_DURATION:<dur> if the start is at/past the end.
async function extractOpusAudio(videoBuffer, opts = {}) {
    if (!ffmpeg) throw new Error('ffmpeg nahi hai');
    const id = crypto.randomBytes(8).toString('hex');
    const inputPath = path.join(os.tmpdir(), `itachi_${id}_in.mp4`);
    const outPath = path.join(os.tmpdir(), `itachi_${id}_out.ogg`);
    try {
        fs.writeFileSync(inputPath, videoBuffer);
        const dur = await ffprobeDurationSec(inputPath);
        const clip = resolveClip(opts.clip || (opts.startAt ? { start: opts.startAt, duration: DEFAULT_STICKER_SECONDS, explicit: true } : null), dur);
        const startAt = clip.start;
        const targetDur = clip.duration;
        for (const bitrate of ['32k', '24k', '16k', '12k']) {
            await new Promise((resolve, reject) => {
                ffmpeg(inputPath)
                    .inputOptions(startAt ? ['-ss', String(startAt)] : [])
                    .outputOptions(['-vn', '-map', '0:a:0', '-t', String(targetDur), '-ar', '48000', '-ac', '1', '-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'on'])
                    .toFormat('ogg')
                    .on('end', resolve).on('error', reject).save(outPath);
            });
            if (!fsSync.existsSync(outPath)) continue;
            const oggBuffer = fs.readFileSync(outPath);
            if (!oggBuffer.length) continue;
            if (oggBuffer.length <= MAX_STICKER_AUDIO_BYTES || bitrate === '12k') {
                if (oggBuffer.length > MAX_STICKER_AUDIO_BYTES) throw new Error('audio too big');
                const actualDur = (await ffprobeDurationSec(outPath)) || targetDur;
                const seconds = Math.max(1, Math.round(actualDur));
                const soundSha256 = crypto.createHash('sha256').update(oggBuffer).digest('base64');
                return { oggBuffer, durationSec: actualDur, seconds, soundSha256 };
            }
        }
        return null;
    } catch (e) {
        if (String(e.message || '').startsWith('START_BEYOND_DURATION')) throw e;
        // No audio stream in the video (or another ffmpeg failure) -> no sound sticker.
        console.log('[sound-sticker] audio extract fail:', e.message);
        return null;
    } finally {
        [inputPath, outPath].forEach(p => { try { fs.unlinkSync(p); } catch (e) {} });
    }
}

// Convert any audio buffer (e.g. a voice note) to mono 48 kHz Ogg/Opus, <= 950 KB.
// Returns { oggBuffer, durationSec, seconds, soundSha256 } or null on failure.
// opts.clip: {start,duration} selected segment. Throws START_BEYOND_DURATION:<dur> if start is at/past the end.
async function audioBufferToOpus(audioBuffer, opts = {}) {
    if (!ffmpeg) throw new Error('ffmpeg nahi hai');
    const id = crypto.randomBytes(8).toString('hex');
    const isOgg = audioBuffer.length > 4 && audioBuffer.toString('ascii', 0, 4) === 'OggS';
    const inputPath = path.join(os.tmpdir(), `itachi_${id}_in.${isOgg ? 'ogg' : 'm4a'}`);
    const outPath = path.join(os.tmpdir(), `itachi_${id}_out.ogg`);
    try {
        fs.writeFileSync(inputPath, audioBuffer);
        const dur = await ffprobeDurationSec(inputPath);
        const clip = resolveClip(opts.clip || (opts.startAt ? { start: opts.startAt, duration: DEFAULT_STICKER_SECONDS, explicit: true } : null), dur);
        const startAt = clip.start;
        const targetDur = clip.duration;
        for (const bitrate of ['32k', '24k', '16k', '12k']) {
            await new Promise((resolve, reject) => {
                ffmpeg(inputPath)
                    .inputOptions(startAt ? ['-ss', String(startAt)] : [])
                    .outputOptions(['-vn', '-map', '0:a:0', '-t', String(targetDur), '-ar', '48000', '-ac', '1', '-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'on'])
                    .toFormat('ogg')
                    .on('end', resolve).on('error', reject).save(outPath);
            });
            if (!fsSync.existsSync(outPath)) continue;
            const oggBuffer = fs.readFileSync(outPath);
            if (!oggBuffer.length) continue;
            if (oggBuffer.length <= MAX_STICKER_AUDIO_BYTES || bitrate === '12k') {
                if (oggBuffer.length > MAX_STICKER_AUDIO_BYTES) throw new Error('audio too big');
                const actualDur = (await ffprobeDurationSec(outPath)) || targetDur;
                const seconds = Math.max(1, Math.round(actualDur));
                const soundSha256 = crypto.createHash('sha256').update(oggBuffer).digest('base64');
                return { oggBuffer, durationSec: actualDur, seconds, soundSha256 };
            }
        }
        return null;
    } catch (e) {
        if (String(e.message || '').startsWith('START_BEYOND_DURATION')) throw e;
        console.log('[sound-sticker] voice convert fail:', e.message);
        return null;
    } finally {
        [inputPath, outPath].forEach(p => { try { fs.unlinkSync(p); } catch (e) {} });
    }
}

// Build a sound sticker from a video or image buffer.
// opts.clip is the selected segment: 7.12 means second 7 to second 12, and
// BOTH the animated video and its own audio are cut to that exact segment.
// opts.externalAudio: { ogg, seconds, durationSec } -- a saved voice note. A
// range on the video cuts only the video there; the voice always plays from
// its own beginning for the same duration (never seeked to the video start).
// With no range, a video matches the saved voice length (max 10s).
// Returns { webp, ogg, seconds, clip } or null when there is no usable audio.
async function buildSoundSticker(sourceBuffer, opts = {}) {
    const { toSticker } = require('./converter');
    const isVideo = opts.isVideo !== false;
    let requested = opts.clip && !opts.clip.error ? opts.clip
        : opts.startAt ? { start: opts.startAt, duration: DEFAULT_STICKER_SECONDS, explicit: true }
        : parseClipRange('');
    if (!isVideo && !opts.externalAudio?.ogg) return null;
    if (isVideo && opts.externalAudio?.ogg && !requested.explicit) {
        const voiceDur = Number(opts.externalAudio.durationSec) || Number(opts.externalAudio.seconds) || DEFAULT_STICKER_SECONDS;
        requested = { start: 0, duration: Math.min(MAX_STICKER_SECONDS, voiceDur), explicit: false };
    }
    let resolved = null;
    const webpRaw = isVideo
        ? await toSticker(sourceBuffer, true, { clip: requested, onClip: c => { resolved = c; } })
        : await toSticker(sourceBuffer, false);
    let audio = null;
    if (opts.externalAudio?.ogg) {
        if (isVideo || requested.explicit) {
            audio = await audioBufferToOpus(opts.externalAudio.ogg, {
                clip: { start: 0, duration: (resolved || requested).duration, explicit: true }
            });
        } else {
            audio = {
                oggBuffer: opts.externalAudio.ogg,
                seconds: opts.externalAudio.seconds || 1,
                soundSha256: crypto.createHash('sha256').update(opts.externalAudio.ogg).digest('base64'),
            };
        }
    } else {
        audio = await extractOpusAudio(sourceBuffer, { clip: resolved || requested });
    }
    if (!audio) return null;
    const meta = buildWhatsAppStickerMeta({ soundSha256: audio.soundSha256 });
    const webp = injectWhatsAppExif(webpRaw, meta, { forceAnimatedDurationMs: isVideo ? 0 : 500 });
    if (webp.length > MAX_SOUND_STICKER_WEBP_BYTES) throw new Error('sticker webp too big');
    const info = parseWebpInfo(webp);
    return { webp, ogg: audio.oggBuffer, seconds: audio.seconds, durationSec: audio.durationSec, clip: resolved, width: info.width, height: info.height, isAnimated: info.isAnimated };
}

// Send a prepared sound sticker through a connected Baileys socket.
// The proto hook wraps the message in field 134 (audioStickerMessage) on encode.
async function sendSoundSticker(sock, jid, media, quoted) {
    const baileys = require('@whiskeysockets/baileys');
    const { proto, generateWAMessage, prepareWAMessageMedia } = baileys;
    installSoundStickerCodec(proto);
    if (!sock || typeof sock.relayMessage !== 'function' || typeof sock.waUploadToServer !== 'function') {
        throw new Error('Baileys socket with relayMessage/waUploadToServer is required');
    }
    const userJid = sock.authState?.creds?.me?.id || sock.user?.id;
    if (!userJid) throw new Error('socket is missing authenticated userJid');

    let audioBytes = null;
    if (media.ogg) {
        const audioPrepared = await prepareWAMessageMedia({
            audio: media.ogg,
            mimetype: 'audio/ogg; codecs=opus',
            ptt: false,
            seconds: media.seconds,
        }, { upload: sock.waUploadToServer, logger: sock.logger, jid });
        audioBytes = proto.Message.AudioMessage.encode(audioPrepared.audioMessage).finish();
    }

    const fullMsg = await generateWAMessage(jid, {
        sticker: media.webp,
        width: media.width || 512,
        height: media.height || 512,
        isAnimated: media.isAnimated !== false,
        mimetype: 'image/webp',
    }, { userJid, upload: sock.waUploadToServer, logger: sock.logger, quoted });

    if (fullMsg.message?.stickerMessage) {
        fullMsg.message.stickerMessage.stickerSentTs = Date.now();
        if (audioBytes) {
            registerPendingSoundSticker(fullMsg.message.stickerMessage, { audioBytes, premium: 0, emojis: '🔊' });
        }
    }
    await sock.relayMessage(jid, fullMsg.message, { messageId: fullMsg.key.id });
    return { messageId: fullMsg.key.id, hasAudio: Boolean(audioBytes), seconds: media.seconds || 0 };
}

module.exports = {
    installSoundStickerCodec,
    registerPendingSoundSticker,
    buildSoundSticker,
    audioBufferToOpus,
    extractOpusAudio,
    sendSoundSticker,
    injectWhatsAppExif,
    buildWhatsAppStickerMeta,
    parseWebpInfo,
    scanWireFields,
};
