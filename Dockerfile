FROM node:20-slim
# ffmpeg (فيهو ffprobe) للوسائط. حزم yt-dlp وfonts-noto-core في apt تقيلة
# شديد (البناء وقف 35 دقيقة في apt)، فاتشالوا من هنا وبقوا ملفين خفيفين
# مثبتين بالبصمة تحت. الباقي زي ما كان قبل Max بالضبط.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git python3 make g++ ffmpeg ca-certificates \
 && rm -rf /var/lib/apt/lists/*
# yt-dlp: zipapp صغير (3MB، بيشتغل بـ python3 الموجود، shebang
# "#!/usr/bin/env python3"، محتاج Python 3.11+) من إصدارات GitHub الرسمية،
# إصدار مثبت ما latest، والبصمة من ملف SHA2-256SUMS بتاع نفس الإصدار.
# الخط: Noto Naskh Arabic Bold واحد (184KB) من notofonts/noto-fonts
# بـ commit مثبت، في مسار نظام بيلقاهو lib/max-media.js (برا /app، فـ
# COPY . . ما بيكتب فوقو). التنزيل بـ python3 urllib (ما في curl/wget في
# الصورة، وca-certificates مثبّتة فوق)، وsha256sum -c بيوقّف البناء لو أي
# بصمة اختلفت. yt-dlp --version في الآخر بيأكد إنو بيشتغل بـ python3 الصورة.
RUN set -eu; \
 download() { \
  for i in 1 2 3; do \
   python3 -c 'import socket,sys,urllib.request; socket.setdefaulttimeout(120); urllib.request.urlretrieve(sys.argv[1], sys.argv[2])' "$1" "$2" && return 0; \
   sleep 5; \
  done; \
  return 1; \
 }; \
 mkdir -p /usr/share/fonts/truetype/noto; \
 download "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/yt-dlp" /usr/local/bin/yt-dlp; \
 download "https://raw.githubusercontent.com/notofonts/noto-fonts/ffebf8c1ee449e544955a7e813c54f9b73848eac/hinted/ttf/NotoNaskhArabic/NotoNaskhArabic-Bold.ttf" /usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf; \
 echo "72dc239eb5d7706361f166198753981d5353ef2d44672d0a5034a57ce595b26d  /usr/local/bin/yt-dlp" | sha256sum -c -; \
 echo "7432f2350487d9f784b47a24526d9fc48f2712bb6c2ff602898b104b0c26ee80  /usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf" | sha256sum -c -; \
 chmod 0755 /usr/local/bin/yt-dlp; \
 chmod 0644 /usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf; \
 test "$(yt-dlp --version)" = "2026.12.06"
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
