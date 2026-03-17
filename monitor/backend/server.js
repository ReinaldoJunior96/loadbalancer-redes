const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const DockerMonitorService = require('./services/dockerMonitorService');

const PORT = Number(process.env.PORT || 3008);
const DOCKER_SOCKET_PATH = process.env.DOCKER_SOCKET_PATH || '/var/run/docker.sock';
const MONITORED_CONTAINERS = (process.env.MONITORED_CONTAINERS || 'app-1,app-2,nginx-lb')
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean);
const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS || 2000);
const LOG_TAIL = Number(process.env.LOG_TAIL || 20);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
  },
});

const monitorService = new DockerMonitorService({
  dockerSocketPath: DOCKER_SOCKET_PATH,
  monitoredContainers: MONITORED_CONTAINERS,
  pollIntervalMs: POLL_INTERVAL_MS,
  logTail: LOG_TAIL,
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/containers', async (req, res) => {
  try {
    const snapshot = await monitorService.collectSnapshot();
    res.json(snapshot);
  } catch (error) {
    console.error('Falha ao buscar containers:', error.message);
    res.status(500).json({
      message: 'Nao foi possivel consultar os containers no momento.',
    });
  }
});

app.get('/api/containers/:name/logs', async (req, res) => {
  try {
    const logs = await monitorService.getContainerLogs(req.params.name);
    res.json({
      container: req.params.name,
      logs,
    });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    console.error(`Falha ao buscar logs de ${req.params.name}:`, error.message);
    res.status(statusCode).json({
      message: error.message || 'Nao foi possivel buscar os logs do container.',
    });
  }
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'monitor-backend',
    monitoredContainers: MONITORED_CONTAINERS,
    timestamp: new Date().toISOString(),
  });
});

io.on('connection', (socket) => {
  console.log(`Cliente conectado ao monitor: ${socket.id}`);

  const latestSnapshot = monitorService.getLatestSnapshot();
  if (latestSnapshot) {
    socket.emit('containers:update', latestSnapshot);
  }

  socket.on('disconnect', () => {
    console.log(`Cliente desconectado do monitor: ${socket.id}`);
  });
});

monitorService.onSnapshot((snapshot) => {
  io.emit('containers:update', snapshot);
});

monitorService.start().catch((error) => {
  console.error('Falha ao iniciar o monitoramento:', error.message);
});

server.listen(PORT, () => {
  console.log(
    `Monitor backend iniciado na porta ${PORT} | containers=${MONITORED_CONTAINERS.join(', ')}`
  );
});
