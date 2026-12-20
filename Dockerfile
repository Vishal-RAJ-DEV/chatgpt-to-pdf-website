FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG SITE_PUBLIC_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build && node -e "const fs=require('fs');fs.writeFileSync('next.config.mjs',require('node:module').stripTypeScriptTypes(fs.readFileSync('next.config.ts','utf8')))"  && npm prune --omit=dev --no-audit --no-fund && rm -rf .next/cache

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_BROWSERS_PATH=/opt/browsers PORT=3000
COPY --from=build /app/node_modules ./node_modules
RUN ./node_modules/.bin/playwright-core install --with-deps chromium --only-shell && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/package.json /app/next.config.mjs ./
COPY --from=build /app/public ./public
COPY --from=build --chown=node:node /app/.next ./.next
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG SITE_PUBLIC_URL
ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL} NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY} SITE_PUBLIC_URL=${SITE_PUBLIC_URL}
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node","node_modules/next/dist/bin/next","start","-H","0.0.0.0"]
