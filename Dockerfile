FROM node:20-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends git python3 make g++ ffmpeg ca-certificates \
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
