const state = {
    snapshot: null,
    selectedContainer: null,
    socketStatus: 'connecting',
    events: []
};

const elements = {
    loadingState: document.getElementById('loading-state'),
    dashboardLayout: document.getElementById('dashboard-layout'),
    publicZone: document.getElementById('public-zone'),
    privateZone: document.getElementById('private-zone'),
    observerZone: document.getElementById('observer-zone'),
    linesContainer: document.getElementById('architecture-lines'),
    summaryGrid: document.getElementById('summary-grid'),
    eventsList: document.getElementById('events-list'),
    socketStatus: document.getElementById('socket-status'),
    socketOrb: document.getElementById('socket-orb'),
    drawer: document.getElementById('details-drawer'),
    drawerContent: document.getElementById('drawer-content'),
    backdrop: document.getElementById('details-backdrop')
};

// --- Initialization ---
function init() {
    connectSocket();
    setupListeners();
}

function connectSocket() {
    const socket = io();

    socket.on('connect', () => updateStatus('connected', 'bg-mint'));
    socket.on('disconnect', () => updateStatus('disconnected', 'bg-rosealert'));
    socket.on('containers:update', (data) => render(data));
}

function updateStatus(label, colorClass) {
    elements.socketStatus.textContent = label.toUpperCase();
    elements.socketOrb.className = `h-2 w-2 rounded-full ${colorClass} animate-pulse`;
}

function render(snapshot) {
    state.snapshot = snapshot;
    elements.loadingState.classList.add('hidden');
    elements.dashboardLayout.classList.remove('hidden');
    
    document.getElementById('summary-updated').textContent = new Date().toLocaleTimeString();

    renderZones(snapshot.containers);
    renderSummary(snapshot.summary);
    renderEvents(snapshot.containers);
    renderLines();
}

// --- Renderers ---
function renderZones(containers) {
    const lb = containers.find(c => c.name.includes('lb')) || containers[0];
    const apps = containers.filter(c => c.name.includes('app'));
    const monitor = { name: 'Monitor', role: 'Observer', isOnline: true };

    elements.publicZone.innerHTML = createNodeHTML(lb, 'Public Entrance');
    elements.privateZone.innerHTML = apps.map(app => createNodeHTML(app, 'Worker Node')).join('');
    elements.observerZone.innerHTML = createNodeHTML(monitor, 'System Watcher', false);
}

function createNodeHTML(container, role, clickable = true) {
    const health = container.isOnline ? (container.cpuPercent > 80 ? 'warning' : 'good') : 'offline';
    return `
        <div class="infra-node ${clickable ? 'node-clickable' : ''}" onclick="${clickable ? `openDrawer('${container.name}')` : ''}">
            <div class="flex justify-between items-start mb-4">
                <div>
                    <span class="text-[10px] text-cyanlight/50 font-bold uppercase tracking-tighter">${role}</span>
                    <h4 class="text-white font-bold">${container.name}</h4>
                </div>
                <span class="h-2 w-2 rounded-full orb-${health}"></span>
            </div>
            <div class="space-y-3">
                ${container.cpuPercent !== undefined ? `
                    <div class="flex justify-between text-[10px] mb-1">
                        <span>CPU</span><span>${container.cpuPercent}%</span>
                    </div>
                    <div class="h-1 bg-white/5 rounded-full overflow-hidden">
                        <div class="h-full bg-cyanlight transition-all duration-500" style="width: ${container.cpuPercent}%"></div>
                    </div>
                ` : ''}
            </div>
        </div>
    `;
}

function renderSummary(summary) {
    if (!summary) return;
    const items = [
        { label: 'Total CPU', value: `${summary.totalCpuPercent || 0}%`, color: 'text-cyanlight' },
        { label: 'RAM Usage', value: summary.totalMemoryUsageFormatted || '0GB', color: 'text-mint' },
        { label: 'Online', value: summary.onlineContainers || 0, color: 'text-white' }
    ];

    elements.summaryGrid.innerHTML = items.map(item => `
        <div class="flex justify-between items-center p-3 rounded-xl bg-white/5 border border-white/5">
            <span class="text-xs text-slate-400 font-medium">${item.label}</span>
            <span class="text-sm font-bold ${item.color}">${item.value}</span>
        </div>
    `).join('');
}

function renderEvents(containers) {
    // Simulação de eventos baseada em status
    elements.eventsList.innerHTML = containers.slice(0, 5).map(c => `
        <div class="text-[11px] p-2 border-l-2 border-cyanlight/30 bg-white/5">
            <span class="text-slate-500">${new Date().toLocaleTimeString()}</span>
            <p class="text-white mt-1">Status <strong>${c.name}</strong> sincronizado.</p>
        </div>
    `).join('');
}

function renderLines() {
    const svg = elements.linesContainer;
    svg.innerHTML = '';
    const nodes = document.querySelectorAll('.infra-node');
    if (nodes.length < 2) return;

    // Lógica simples de conexão do primeiro para os outros
    const lb = nodes[0].getBoundingClientRect();
    const stage = svg.getBoundingClientRect();

    for (let i = 1; i < nodes.length; i++) {
        const target = nodes[i].getBoundingClientRect();
        const x1 = lb.right - stage.left;
        const y1 = lb.top + lb.height / 2 - stage.top;
        const x2 = target.left - stage.left;
        const y2 = target.top + target.height / 2 - stage.top;

        const path = `M ${x1} ${y1} C ${x1 + 40} ${y1}, ${x2 - 40} ${y2}, ${x2} ${y2}`;
        svg.innerHTML += `
            <path d="${path}" class="flow-line stroke-cyanlight" />
            <path d="${path}" class="flow-dash stroke-cyanlight" />
        `;
    }
}

// --- UI Actions ---
window.openDrawer = (name) => {
    const container = state.snapshot.containers.find(c => c.name === name);
    if (!container) return;

    elements.drawerTitle.textContent = container.name;
    elements.drawerContent.innerHTML = `
        <div class="grid grid-cols-2 gap-4">
            <div class="detail-box"><span class="eyebrow block mb-1">Status</span><span class="text-mint font-bold">${container.statusLabel}</span></div>
            <div class="detail-box"><span class="eyebrow block mb-1">ID</span><span class="text-white text-xs">${container.shortId}</span></div>
        </div>
        <div class="detail-box">
            <span class="eyebrow block mb-2">Imagem</span>
            <span class="text-slate-300 text-sm break-all">${container.image}</span>
        </div>
        <div class="space-y-4 pt-4">
            <h4 class="text-white font-bold border-b border-white/10 pb-2">Recursos</h4>
            <div class="flex justify-between"><span>CPU</span><span class="text-cyanlight">${container.cpuPercent}%</span></div>
            <div class="flex justify-between"><span>Memória</span><span class="text-mint">${container.memoryUsageFormatted}</span></div>
            <div class="flex justify-between"><span>Uptime</span><span class="text-slate-400">${container.uptime}</span></div>
        </div>
    `;

    elements.backdrop.classList.remove('hidden');
    setTimeout(() => {
        elements.backdrop.classList.add('opacity-100');
        elements.drawer.classList.remove('translate-x-full');
    }, 10);
};

function setupListeners() {
    document.getElementById('drawer-close').onclick = closeDrawer;
    elements.backdrop.onclick = closeDrawer;
    window.onresize = renderLines;
}

function closeDrawer() {
    elements.drawer.classList.add('translate-x-full');
    elements.backdrop.classList.remove('opacity-100');
    setTimeout(() => elements.backdrop.classList.add('hidden'), 300);
}

init();