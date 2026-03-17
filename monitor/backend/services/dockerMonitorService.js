const Docker = require('dockerode');
const { formatBytes, formatDuration, formatTimestamp } = require('../utils/formatters');

class DockerMonitorService {
  constructor({ dockerSocketPath, monitoredContainers, pollIntervalMs, logTail }) {
    this.docker = new Docker({ socketPath: dockerSocketPath });
    this.monitoredContainers = monitoredContainers;
    this.pollIntervalMs = pollIntervalMs;
    this.logTail = logTail;
    this.listeners = [];
    this.timer = null;
    this.latestSnapshot = null;
    this.history = new Map();
  }

  onSnapshot(listener) {
    this.listeners.push(listener);
  }

  getLatestSnapshot() {
    return this.latestSnapshot;
  }

  async start() {
    await this.emitSnapshot();
    this.timer = setInterval(() => {
      this.emitSnapshot().catch((error) => {
        console.error('Falha ao atualizar snapshot:', error.message);
      });
    }, this.pollIntervalMs);
  }

  async emitSnapshot() {
    const snapshot = await this.collectSnapshot();
    this.latestSnapshot = snapshot;
    this.listeners.forEach((listener) => listener(snapshot));
  }

  async collectSnapshot() {
    const containers = await Promise.all(
      this.monitoredContainers.map((name) => this.collectContainerData(name))
    );

    const onlineCount = containers.filter((container) => container.isOnline).length;
    const totalCpuPercent = containers.reduce((sum, container) => sum + container.cpuPercent, 0);
    const totalMemoryUsage = containers.reduce((sum, container) => sum + container.memoryUsage, 0);
    const totalMemoryLimit = containers.reduce((sum, container) => sum + container.memoryLimit, 0);
    const offlineCount = containers.length - onlineCount;

    return {
      summary: {
        totalContainers: containers.length,
        onlineContainers: onlineCount,
        offlineContainers: offlineCount,
        totalCpuPercent: Number(totalCpuPercent.toFixed(2)),
        totalMemoryUsage,
        totalMemoryUsageFormatted: formatBytes(totalMemoryUsage),
        totalMemoryLimit,
        totalMemoryLimitFormatted: formatBytes(totalMemoryLimit),
        totalMemoryPercent:
          totalMemoryLimit > 0 ? Number(((totalMemoryUsage / totalMemoryLimit) * 100).toFixed(2)) : 0,
        updatedAt: new Date().toISOString(),
        updatedAtFormatted: formatTimestamp(new Date().toISOString()),
      },
      containers,
    };
  }

  async collectContainerData(name) {
    try {
      const container = this.docker.getContainer(name);
      const [inspectData, statsData] = await Promise.all([
        container.inspect(),
        container.stats({ stream: false }),
      ]);

      const normalized = this.normalizeContainerData(name, inspectData, statsData);
      this.pushHistory(name, normalized.cpuPercent, normalized.memoryPercent);
      normalized.history = this.history.get(name) || [];
      return normalized;
    } catch (error) {
      console.error(`Falha ao coletar dados do container ${name}:`, error.message);
      this.pushHistory(name, 0, 0);

      return {
        name,
        id: null,
        shortId: '-',
        image: '-',
        status: 'offline',
        statusLabel: 'Offline',
        isOnline: false,
        badgeLabel: 'OFFLINE',
        startedAt: null,
        startedAtFormatted: '-',
        uptime: '-',
        offlineSince: formatTimestamp(new Date().toISOString()),
        offlineMessage: 'Container offline',
        cpuPercent: 0,
        memoryUsage: 0,
        memoryUsageFormatted: '0 B',
        memoryLimit: 0,
        memoryLimitFormatted: '0 B',
        memoryPercent: 0,
        networkRx: 0,
        networkRxFormatted: '0 B',
        networkTx: 0,
        networkTxFormatted: '0 B',
        diskRead: 0,
        diskReadFormatted: 'Nao disponivel',
        diskWrite: 0,
        diskWriteFormatted: 'Nao disponivel',
        lastUpdated: new Date().toISOString(),
        history: this.history.get(name) || [],
      };
    }
  }

  normalizeContainerData(name, inspectData, statsData) {
    const state = inspectData.State || {};
    const cpuPercent = this.calculateCpuPercent(statsData);
    const memory = this.calculateMemory(statsData);
    const network = this.calculateNetwork(statsData);
    const disk = this.calculateDisk(statsData);
    const startedAt = state.StartedAt && !state.StartedAt.startsWith('0001-01-01') ? state.StartedAt : null;
    const finishedAt =
      state.FinishedAt && !state.FinishedAt.startsWith('0001-01-01') ? state.FinishedAt : null;
    const isOnline = state.Running === true;

    return {
      name,
      id: inspectData.Id || null,
      shortId: inspectData.Id ? inspectData.Id.slice(0, 12) : '-',
      image: inspectData.Config?.Image || inspectData.Image || '-',
      status: state.Status || 'unknown',
      statusLabel: this.getStatusLabel(state.Status || 'unknown'),
      isOnline,
      badgeLabel: isOnline ? 'ONLINE' : 'OFFLINE',
      startedAt,
      startedAtFormatted: startedAt ? formatTimestamp(startedAt) : '-',
      uptime: startedAt ? formatDuration(startedAt) : '-',
      offlineSince: !isOnline && finishedAt ? formatTimestamp(finishedAt) : null,
      offlineMessage: !isOnline ? 'Container offline' : null,
      cpuPercent,
      memoryUsage: memory.usage,
      memoryUsageFormatted: formatBytes(memory.usage),
      memoryLimit: memory.limit,
      memoryLimitFormatted: formatBytes(memory.limit),
      memoryPercent: memory.percent,
      networkRx: network.rx,
      networkRxFormatted: formatBytes(network.rx),
      networkTx: network.tx,
      networkTxFormatted: formatBytes(network.tx),
      diskRead: disk.read,
      diskReadFormatted: disk.readAvailable ? formatBytes(disk.read) : 'Nao disponivel',
      diskWrite: disk.write,
      diskWriteFormatted: disk.writeAvailable ? formatBytes(disk.write) : 'Nao disponivel',
      lastUpdated: new Date().toISOString(),
    };
  }

  calculateCpuPercent(stats) {
    const currentCpu = stats.cpu_stats || {};
    const previousCpu = stats.precpu_stats || {};
    const currentUsage = currentCpu.cpu_usage?.total_usage || 0;
    const previousUsage = previousCpu.cpu_usage?.total_usage || 0;
    const currentSystem = currentCpu.system_cpu_usage || 0;
    const previousSystem = previousCpu.system_cpu_usage || 0;
    const cpuDelta = currentUsage - previousUsage;
    const systemDelta = currentSystem - previousSystem;
    const onlineCpus =
      currentCpu.online_cpus || currentCpu.cpu_usage?.percpu_usage?.length || 1;

    if (cpuDelta <= 0 || systemDelta <= 0) {
      return 0;
    }

    return Number(((cpuDelta / systemDelta) * onlineCpus * 100).toFixed(2));
  }

  calculateMemory(stats) {
    const memoryStats = stats.memory_stats || {};
    const usage = memoryStats.usage || 0;
    const inactiveFile = memoryStats.stats?.inactive_file || 0;
    const cache = memoryStats.stats?.cache || 0;
    const adjustedUsage = Math.max(usage - inactiveFile - cache, 0);
    const limit = memoryStats.limit || 0;
    const percent = limit > 0 ? Number(((adjustedUsage / limit) * 100).toFixed(2)) : 0;

    return {
      usage: adjustedUsage,
      limit,
      percent,
    };
  }

  calculateNetwork(stats) {
    const networks = stats.networks || {};

    return Object.values(networks).reduce(
      (accumulator, entry) => {
        accumulator.rx += entry.rx_bytes || 0;
        accumulator.tx += entry.tx_bytes || 0;
        return accumulator;
      },
      { rx: 0, tx: 0 }
    );
  }

  calculateDisk(stats) {
    const entries = stats.blkio_stats?.io_service_bytes_recursive || [];
    let read = 0;
    let write = 0;
    let readAvailable = false;
    let writeAvailable = false;

    entries.forEach((entry) => {
      if (entry.op === 'Read') {
        read += entry.value || 0;
        readAvailable = true;
      }

      if (entry.op === 'Write') {
        write += entry.value || 0;
        writeAvailable = true;
      }
    });

    return {
      read,
      write,
      readAvailable,
      writeAvailable,
    };
  }

  getStatusLabel(status) {
    const map = {
      running: 'Em execucao',
      exited: 'Parado',
      paused: 'Pausado',
      restarting: 'Reiniciando',
      created: 'Criado',
      dead: 'Falho',
      removing: 'Removendo',
    };

    return map[status] || status;
  }

  pushHistory(name, cpuPercent, memoryPercent) {
    const current = this.history.get(name) || [];
    const nextEntry = {
      timestamp: new Date().toISOString(),
      cpuPercent: Number(cpuPercent.toFixed(2)),
      memoryPercent: Number(memoryPercent.toFixed(2)),
    };

    const nextHistory = [...current, nextEntry].slice(-20);
    this.history.set(name, nextHistory);
  }

  async getContainerLogs(name) {
    if (!this.monitoredContainers.includes(name)) {
      const error = new Error('Container nao esta na lista de monitoramento.');
      error.statusCode = 404;
      throw error;
    }

    try {
      const container = this.docker.getContainer(name);
      const buffer = await container.logs({
        stdout: true,
        stderr: true,
        tail: this.logTail,
        timestamps: true,
      });

      return this.parseLogBuffer(buffer).slice(-this.logTail);
    } catch (error) {
      const notFound =
        error.statusCode === 404 || /no such container/i.test(error.message || '');

      if (notFound) {
        const notFoundError = new Error('Container nao encontrado no Docker.');
        notFoundError.statusCode = 404;
        throw notFoundError;
      }

      throw error;
    }
  }

  parseLogBuffer(buffer) {
    const lines = [];
    let offset = 0;

    while (offset + 8 <= buffer.length) {
      const payloadLength = buffer.readUInt32BE(offset + 4);
      const message = buffer
        .slice(offset + 8, offset + 8 + payloadLength)
        .toString('utf8')
        .trim();

      if (message) {
        lines.push(message);
      }

      offset += 8 + payloadLength;
    }

    if (lines.length > 0) {
      return lines;
    }

    return buffer
      .toString('utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  }
}

module.exports = DockerMonitorService;
