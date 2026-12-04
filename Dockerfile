FROM node:20-slim
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
ENV BOT_MODE=web
EXPOSE 3000
CMD ["node", "index.js", "--web"]
