# MiniLoad: Load Balancer + Monitor em Tempo Real

Projeto didatico com duas partes:

- ambiente de balanceamento de carga com `Node.js`, `Express`, `Nginx` e `Docker Compose`
- modulo proprio de monitoramento em tempo real usando `Express`, `Socket.IO` e `Dockerode`

## Arquitetura

O ambiente possui 4 containers:

- `app-1`: primeira instancia do backend Node.js/Express
- `app-2`: segunda instancia do mesmo backend Node.js/Express
- `nginx-lb`: load balancer distribuindo as requisicoes entre `app-1` e `app-2`
- `monitor-backend`: backend do monitor que le o Docker socket e serve o dashboard web

Nesta fase, a stack foi reorganizada para simular segmentacao de rede parecida com VPC/subnets:

- `public-net`: rede de entrada, usada pelo `nginx-lb`
- `private-net`: rede interna, usada pelos backends e pelo monitor

Desenho atual:

```text
Cliente/Host
   |
   v
[ public-net ]
   |
   v
nginx-lb
   |
   v
[ private-net ]
  |        |         |
  v        v         v
app-1    app-2   monitor-backend
```

Fluxos principais:

- `cliente -> nginx -> app-1 / app-2`
- `navegador -> monitor-backend -> Docker socket`
- `dashboard -> WebSocket -> atualizacoes em tempo real`

## Estrutura dos arquivos

```text
.
├── app
│   ├── Dockerfile
│   ├── package.json
│   └── server.js
├── monitor
│   └── backend
│       ├── Dockerfile
│       ├── package.json
│       ├── public
│       │   ├── app.js
│       │   ├── index.html
│       │   └── styles.css
│       ├── server.js
│       ├── services
│       │   └── dockerMonitorService.js
│       └── utils
│           └── formatters.js
├── nginx
│   └── nginx.conf
├── .dockerignore
├── docker-compose.yml
└── README.md
```

## Como funciona o monitor

O `monitor-backend`:

- acessa o Docker host via `/var/run/docker.sock`
- monitora por padrao `app-1`, `app-2` e `nginx-lb`
- consulta `inspect` e `stats` do Docker a cada 2 segundos
- calcula CPU corretamente com base em `cpu_stats` e `precpu_stats`
- formata memoria, rede, disco e timestamps para a UI
- emite snapshots via `Socket.IO`
- serve o dashboard estatico na mesma aplicacao para manter a stack simples
- permanece funcional mesmo com a segmentacao de rede, porque a coleta depende do Docker socket

## O que mudou nesta fase

- criadas duas redes Docker explicitas: `public-net` e `private-net`
- `app-1` e `app-2` agora pertencem somente a `private-net`
- `nginx-lb` agora pertence a `public-net` e `private-net`
- `nginx-lb` continua sendo o gateway entre a camada publica e a camada privada
- `monitor-backend` permanece acessivel e continua monitorando `app-1`, `app-2` e `nginx-lb`
- o `nginx-lb` segue como unico ponto de entrada da aplicacao; o `monitor-backend` continua publicado separadamente apenas para acesso ao dashboard de observabilidade

## Conceito de public-net e private-net

### `public-net`

Representa a camada de entrada.

- o `nginx-lb` fica nela
- o host acessa o ambiente por meio da porta publicada do `nginx-lb`
- isso simula uma camada publica onde chega o trafego externo

### `private-net`

Representa a camada interna.

- `app-1` e `app-2` ficam somente nela
- `nginx-lb` entra nela para encaminhar trafego aos backends
- `monitor-backend` tambem fica nela
- isso simula uma subnet privada ou camada de aplicacao interna

## Por que o nginx fica nas duas redes

O `nginx-lb` e o ponto de passagem entre as camadas.

- na `public-net`, ele recebe o trafego vindo do host
- na `private-net`, ele conversa com `app-1` e `app-2`

Na pratica, ele funciona como um gateway simples entre a camada publica e a privada.

## Por que app-1 e app-2 nao ficam acessiveis diretamente

Os backends nao publicam portas para o host e ficam apenas na `private-net`.

Isso significa que:

- o host nao enxerga portas publicadas de `app-1` e `app-2`
- o acesso externo entra somente pelo `nginx-lb`
- o trafego entre `nginx-lb` e os apps ocorre via comunicacao interna da `private-net`

Isso e a forma simples e correta de demonstrar isolamento no Docker Compose, sem precisar implementar firewall manual dentro dos containers.

## Limites de recursos dos apps

Para deixar a simulacao mais realista, os containers `app-1` e `app-2` agora sobem com limites simples de recursos:

- `cpus: "0.50"`
- `mem_limit: "64m"`
- `mem_reservation: "32m"`

Isso ajuda o dashboard a mostrar percentuais de CPU e memoria mais proximos de um ambiente pequeno e controlado, em vez de comparar tudo contra recursos praticamente ilimitados do host.

## Dados exibidos no dashboard

Por container:

- nome
- status atual
- badge `ONLINE` ou `OFFLINE`
- `startedAt` e uptime legivel
- ID resumido
- imagem em uso
- CPU em porcentagem
- memoria usada, limite e porcentagem
- rede RX/TX
- disco leitura/escrita, com fallback elegante quando indisponivel
- historico curto das ultimas 20 amostras de CPU e memoria
- botao para buscar os 20 logs mais recentes

Na visao geral:

- total de containers monitorados
- quantos estao online
- quantos estao offline
- CPU agregada
- memoria agregada
- horario da ultima atualizacao
- estado da conexao WebSocket

## URLs

Load balancer:

- `http://localhost:8080/`
- `http://localhost:8080/health`

Dashboard do monitor:

- `http://localhost:3008`

Health do monitor:

- `http://localhost:3008/health`

## Como validar a arquitetura de rede

Listar os containers:

```bash
docker ps
```

Listar as redes:

```bash
docker network ls
```

Inspecionar a rede publica:

```bash
docker network inspect public-net
```

Inspecionar a rede privada:

```bash
docker network inspect private-net
```

O esperado:

- `public-net` deve conter o `nginx-lb`
- `private-net` deve conter `nginx-lb`, `app-1`, `app-2` e `monitor-backend`
- `app-1` e `app-2` nao devem aparecer com portas publicadas no `docker ps`

## Como testar o acesso via nginx

```bash
curl http://localhost:8080/
curl http://localhost:8080/
curl http://localhost:8080/health
```

Ao repetir a rota `/`, a resposta deve alternar entre `app-1` e `app-2`.

## Como provar que os apps nao estao expostos diretamente

Verifique no `docker ps` que `app-1` e `app-2` nao possuem mapeamento de portas.

Tambem tente acessar diretamente pelo host:

```bash
curl http://localhost:3000/
```

O esperado e falhar, porque nenhum backend publica a porta `3000` para fora do Docker.

## Como validar o balanceamento

Teste varias requisicoes seguidas:

```bash
for i in {1..10}; do curl -s http://localhost:8080/; echo; done
```

Ou filtre apenas a instancia:

```bash
for i in {1..10}; do curl -s http://localhost:8080/ | grep -o '"instance":"[^"]*"'; done
```

## Como testar o monitor

Snapshot completo via API:

```bash
curl http://localhost:3008/api/containers
```

Logs recentes de um container:

```bash
curl http://localhost:3008/api/containers/app-1/logs
curl http://localhost:3008/api/containers/app-2/logs
curl http://localhost:3008/api/containers/nginx-lb/logs
```

## Exemplo resumido da API do monitor

```json
{
  "summary": {
    "totalContainers": 3,
    "onlineContainers": 3,
    "offlineContainers": 0,
    "totalCpuPercent": 1.72,
    "totalMemoryUsageFormatted": "94.5 MB",
    "totalMemoryLimitFormatted": "23.3 GB",
    "updatedAt": "2026-03-17T14:00:00.000Z"
  },
  "containers": [
    {
      "name": "app-1",
      "status": "running",
      "badgeLabel": "ONLINE",
      "cpuPercent": 0.42,
      "memoryUsageFormatted": "33.2 MB",
      "networkRxFormatted": "4.1 KB",
      "networkTxFormatted": "2.8 KB"
    }
  ]
}
```

## Atualizacao em tempo real

Ao abrir `http://localhost:3008`, o frontend:

- faz uma carga inicial via `GET /api/containers`
- abre automaticamente uma conexao WebSocket com `Socket.IO`
- recebe eventos `containers:update` enviados pelo backend
- atualiza os cards sem recarregar a pagina

Se um container cair, o card muda sozinho para estado offline, com destaque visual e mensagem correspondente.

## Containers monitorados

A lista monitorada fica configurada no `docker-compose.yml` pela variavel:

```text
MONITORED_CONTAINERS=app-1,app-2,nginx-lb
```

## Relacao com cloud, VPC e subnets

Este projeto nao implementa uma VPC real, mas simula o conceito de segmentacao:

- `public-net` representa uma subnet publica
- `private-net` representa uma subnet privada
- `nginx-lb` funciona como o ponto de entrada entre as camadas
- `app-1` e `app-2` ficam isolados da exposicao direta ao host

Isso torna o estudo mais proximo de uma arquitetura comum em cloud, sem sair do escopo simples do Docker Compose.

## Limitacoes atuais

- os logs sao buscados sob demanda via API, nao em streaming continuo
- metricas de disco dependem da disponibilidade dos dados de `blkio_stats` no Docker host
- o historico curto fica apenas em memoria enquanto o container `monitor-backend` estiver rodando

## Como esta funcionando

1. O cliente acessa o `nginx-lb` pela porta publicada no host.
2. O `nginx-lb` pertence a `public-net` e a `private-net`.
3. O `nginx-lb` recebe a requisicao e encaminha para `app-1` ou `app-2` pela `private-net`.
4. `app-1` e `app-2` nao expoem portas para fora do Docker.
5. Por isso, o trafego externo entra apenas pelo `nginx-lb`.
6. Isso simula segmentacao entre camada publica e camada privada de forma simples e didatica.
