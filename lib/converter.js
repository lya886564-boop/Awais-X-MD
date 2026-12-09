const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const crypto = require('crypto');

// Use system ffmpeg first (needed on Termux/Android), else bundled ffmpeg-static
(function pickFfmpeg() {
    if (process.env.FFMPEG_PATH) return ffmpeg.setFfmpegPath(process.env.FFMPEG_PATH);
    try {
        require('child_process').execSync('ffmpeg -version', { stdio: 'ignore' });
        return; // system ffmpeg is in PATH
    } catch {}
    try { ffmpeg.setFfmpegPath(require('ffmpeg-static')); } catch {}
})();

/**
 * Convert audio buffer to MP3
 * @param {Buffer} buffer 
 * @param {string} ext 
 * @returns {Promise<Buffer>}
 */
async function toAudio(buffer, ext) {
    const tmpDir = path.join(__dirname, '../temp');
    if (!fsSync.existsSync(tmpDir)) await fs.mkdir(tmpDir, { recursive: true });
    
    const id = crypto.randomBytes(8).toString('hex');
    const inputPath = path.join(tmpDir, `${id}_in.${ext}`);
    const outputPath = path.join(tmpDir, `${id}_out.mp3`);
    
    try {
        await fs.writeFile(inputPath, buffer);
        
        await new Promise((resolve, reject) => {
            ffmpeg(inputPath)
                .toFormat('mp3')
                .on('end', resolve)
                .on('error', reject)
                .save(outputPath);
        });
        
        const outputBuffer = await fs.readFile(outputPath);
        return outputBuffer;
    } finally {
        // Cleanup
        try {
            if (fsSync.existsSync(inputPath)) await fs.unlink(inputPath);
            if (fsSync.existsSync(outputPath)) await fs.unlink(outputPath);
        } catch (e) {
            console.error('Cleanup error:', e);
        }
    }
}

module.exports = {
    toAudio,
    toSticker
};

/**
 * Convert an image or video buffer to a WhatsApp sticker (WebP, max 512x512).
 * Video -> animated WebP, first 6 seconds, looping. Image -> static WebP.
 * NOTE: WebP stickers carry NO audio — WhatsApp's own video stickers are silent too.
 * @param {Buffer} buffer
 * @param {boolean} isVideo
 * @returns {Promise<Buffer>} webp buffer (<= 500KB when possible)
 */
async function toSticker(buffer, isVideo) {
    const tmpDir = path.join(__dirname, '../temp');
    if (!fsSync.existsSync(tmpDir)) await fs.mkdir(tmpDir, { recursive: true });

    const id = crypto.randomBytes(8).toString('hex');
    const inputPath = path.join(tmpDir, `${id}_in.${isVideo ? 'mp4' : 'jpg'}`);
    const outputPath = path.join(tmpDir, `${id}_out.webp`);

    try {
        await fs.writeFile(inputPath, buffer);

        if (isVideo) {
            // Animated sticker: trim to 6s, 512px, looping. Retry smaller if > 500KB.
            const tries = [
                { fps: 15, q: 70 },
                { fps: 10, q: 50 },
                { fps: 8, q: 35 }
            ];
            for (const t of tries) {
                await new Promise((resolve, reject) => {
                    ffmpeg(inputPath)
                        .outputOptions(['-t 6'])
                        .videoFilters([`scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=${t.fps},format=rgba`])
                        .outputOptions(['-c:v libwebp', '-loop 0', '-an', '-lossless 0', '-compression_level 6', `-q:v ${t.q}`, '-preset default'])
                        .toFormat('webp')
                        .on('end', resolve).on('error', reject).save(outputPath);
                });
                const out = await fs.readFile(outputPath);
                if (out.length <= 500 * 1024) return out;
            }
            return await fs.readFile(outputPath);
        }

        await new Promise((resolve, reject) => {
            ffmpeg(inputPath)
                .videoFilters(['scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2'])
                .outputOptions(['-c:v libwebp', '-lossless 0', '-q:v 80'])
                .toFormat('webp')
                .on('end', resolve).on('error', reject).save(outputPath);
        });
        return await fs.readFile(outputPath);
    } finally {
        // Cleanup
        try {
            if (fsSync.existsSync(inputPath)) await fs.unlink(inputPath);
            if (fsSync.existsSync(outputPath)) await fs.unlink(outputPath);
        } catch (e) {
            console.error('Cleanup error:', e);
        }
    }
}
