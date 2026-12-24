FROM node:24-slim
WORKDIR /app
COPY package.json seed.config.json ./
COPY server ./server
COPY public ./public
COPY scripts ./scripts
# مواعيد الدروس تُحسب بتوقيت السيرفر
ENV HOST=0.0.0.0 PORT=4310 DATA_DIR=/data BACKUP_DIR=/data/backups TZ=Africa/Cairo
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4310
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/index.js"]
