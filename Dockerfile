FROM node:22-alpine
WORKDIR /app
COPY server/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server/server.js ./
COPY index.html style.css logic.js app.js sw.js manifest.webmanifest ./public/
COPY icons ./public/icons
USER node
EXPOSE 8080
CMD ["node", "server.js"]
