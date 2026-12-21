FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
RUN apk add --no-cache --upgrade \
      'busybox>=1.38.0-r13' 'busybox-binsh>=1.38.0-r13' 'ssl_client>=1.38.0-r13' \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ARG SOURCE_COMMIT
LABEL org.opencontainers.image.source="https://github.com/Gi-Di-Zi/geo" org.opencontainers.image.revision=$SOURCE_COMMIT
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 MCP_LOCAL_PATHS=0
WORKDIR /app
COPY --chown=node:node .output/ ./.output/
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
