FROM node:20-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends git python3 make g++ ffmpeg ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
RUN mkdir -p /app/sessions /app/temp /app/tmp
ENV BOT_MODE=web
EXPOSE 3000
CMD ["node", "index.js", "--web"]
