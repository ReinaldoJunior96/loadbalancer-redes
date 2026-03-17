const express = require('express');
const os = require('os');

const app = express();
const port = process.env.PORT || 3000;
const instanceName = process.env.INSTANCE_NAME || 'app';

app.get('/', (req, res) => {
  res.json({
    message: 'Servidor ativo',
    instance: instanceName,
    hostname: os.hostname(),
    timestamp: new Date().toISOString(),
  });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    instance: instanceName,
    timestamp: new Date().toISOString(),
  });
});

app.listen(port, () => {
  console.log(
    `Servidor Express iniciado na porta ${port} | instance=${instanceName} | hostname=${os.hostname()}`
  );
});
