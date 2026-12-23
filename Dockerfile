FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg zip ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --chown=node:node package.json server.mjs server-utils.mjs hosting.mjs media-upload.mjs ai-analysis.mjs clip-bundle.mjs ./
COPY --chown=node:node public ./public
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 TRUST_PROXY=1 MAX_UPLOAD_MB=250 MAX_STORAGE_MB=512 DISABLE_LOCAL_DETECTOR=1
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
