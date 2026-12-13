FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY index.js LICENSE NOTICE.md README.md ./
COPY src ./src
ENV NODE_ENV=production
CMD ["node", "--max-old-space-size=160", "index.js"]
