# Motor de Reuniões. Não usa nenhuma biblioteca de fora. Construa a partir da raiz do projeto.
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY server ./server
RUN mkdir -p /dados && chown node /dados
USER node
ENV NODE_ENV=production MOTOR_ESCUTA=0.0.0.0 MOTOR_PORTA=8790 MOTOR_DADOS=/dados
VOLUME ["/dados"]
EXPOSE 8790
CMD ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "server/motor/index.ts"]
