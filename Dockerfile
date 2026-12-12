FROM node:20-slim
# ffmpeg (فيهو ffprobe) للوسائط، yt-dlp حزمة نظام Debian للتحميل (ما في تنزيل
# تنفيذي وقت التشغيل)، وfonts-noto-core عشان ملصق النص العربي يلقى خطاً.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git python3 make g++ ffmpeg yt-dlp fonts-noto-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
RUN mkdir -p /tmp/awais-data/sessions /tmp/awais-data/temp /tmp/awais-data/tmp \
 && rm -rf /app/sessions /app/temp /app/tmp \
 && ln -s /tmp/awais-data/sessions /app/sessions \
 && ln -s /tmp/awais-data/temp /app/temp \
 && ln -s /tmp/awais-data/tmp /app/tmp
ENV BOT_MODE=web
EXPOSE 3000
CMD ["node", "index.js", "--web"]
