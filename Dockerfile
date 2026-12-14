FROM node:22-slim AS base
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm install --legacy-peer-deps

COPY . .
RUN npx prisma generate
ENV NEXT_TELEMETRY_DISABLED=1
ENV LOW_MEM_BUILD=true
ENV SKIP_TYPECHECK=true
ENV RAYON_NUM_THREADS=1
ENV UV_THREADPOOL_SIZE=2
ENV NODE_OPTIONS="--max-old-space-size=1024"
RUN npm run build

EXPOSE 3000
CMD ["sh", "-c", "npx prisma db push --skip-generate && npm run start"]
