# Root Dockerfile for Render / Docker builds when Root Directory is repository root (.).
# Builds the BMSCE LMS application located in ./lms-main.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 openjdk-17-jdk-headless gcc g++ libc6-dev ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY lms-main/ ./
# Keep tests, answers, and source unreadable by the unprivileged judge user (nobody: 65534)
RUN chmod -R go-rwx /app/server && mkdir -p /data && chmod 700 /data
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data JUDGE_DROP=1 TRUST_PROXY=1
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","--no-warnings","server/server.js"]
