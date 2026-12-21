let allUsers = [];
let charts = {};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

document.addEventListener('DOMContentLoaded', () => {
    init();
    if(window.lucide) lucide.createIcons();
});

async function init() {
    try {
        await loadDashboard();
        loadSettings();
        
        document.getElementById('searchInput').addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase();
            const filtered = allUsers.filter(u => 
                u.email.toLowerCase().includes(term) || 
                u.nickname.toLowerCase().includes(term)
            );
            renderTable(filtered);
        });

    } catch (e) {
        console.error('Admin Init Error:', e);
    }
}

window.switchTab = function(tabName) {
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    document.querySelector(`.nav-item[data-tab="${tabName}"]`).classList.add('active');

    document.querySelectorAll('.tab-pane').forEach(el => el.classList.remove('active'));
    document.getElementById(`tab-${tabName}`).classList.add('active');

    if (tabName === 'dashboard') loadDashboard();
    if (tabName === 'site-control') loadSettings();
    if (tabName === 'security') loadSecurityLogs();
}

async function loadDashboard() {
    const res = await fetch('/api/admin/stats');
    if (res.status === 401 || res.status === 403) { window.location.href = '/'; return; }
    const data = await res.json();
    allUsers = data.users;
    
    renderStats(allUsers, data.totalRevenue);
    renderTable(allUsers);
    initCharts(allUsers);
}

function renderStats(users, totalRevenue = 0) {
    document.getElementById('statTotalUsers').textContent = users.length;
    document.getElementById('statTotalMoney').textContent = Number(totalRevenue).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' });
    document.getElementById('statTotalGames').textContent = users.filter(u => u.has_game).length;
    
    const oneDay = 24 * 60 * 60 * 1000;
    const newUsers = users.filter(u => (Date.now() - u.created_at) < oneDay).length;
    document.getElementById('statNewUsers').textContent = '+' + newUsers;
}

function renderTable(users) {
    const tbody = document.getElementById('usersTableBody');
    tbody.innerHTML = '';
    users.forEach(u => {
        const tr = document.createElement('tr');
        const roleBadge = u.role === 'admin' 
            ? '<span class="badge badge-admin">ADMIN</span>' 
            : '<span class="badge badge-user">USER</span>';
            
        const gameStatus = u.has_game 
            ? '<span style="color:var(--green); font-weight:600">Куплена</span>' 
            : '<span style="color:#444">Нет</span>';

        const dateStr = new Date(u.created_at).toLocaleDateString('ru-RU');

        tr.innerHTML = `
            <td><span style="color:#666">#${u.id}</span></td>
            <td>
                <div style="font-weight:600; color:#fff; font-size:14px">${escapeHtml(u.nickname)}</div>
                <div style="font-size:12px; color:#666">${escapeHtml(u.email)}</div>
            </td>
            <td>${roleBadge}</td>
            <td style="color:${u.balance>0?'var(--gold)':'#666'}; font-family:monospace">${Number(u.balance).toLocaleString('ru-RU')} ₽</td>
            <td>${gameStatus}</td>
            <td style="color:#888; font-size:13px">${dateStr}</td>
            <td>
                <div style="display:flex; gap:8px">
                    <button class="btn-icon" onclick="editUser(${u.id})" title="Редактировать">
                        <i data-lucide="edit-2" style="width:16px; height:16px"></i>
                    </button>
                    <button class="btn-icon del" onclick="banUser(${u.id})" title="Удалить">
                        <i data-lucide="trash-2" style="width:16px; height:16px"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
    if(window.lucide) lucide.createIcons();
}

async function loadSettings() {
    const res = await fetch('/api/admin/settings');
    const data = await res.json();
    document.getElementById('settingMaintenance').checked = data.maintenance;
    document.getElementById('settingRegDisabled').checked = data.reg_disabled;
}

window.saveSettings = async function() {
    const maintenance = document.getElementById('settingMaintenance').checked;
    const reg_disabled = document.getElementById('settingRegDisabled').checked;

    await fetch('/api/admin/settings', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ maintenance, reg_disabled })
    });
    alert('Настройки сохранены');
}

window.loadSecurityLogs = async function() {
    const res = await fetch('/api/admin/security_logs');
    const data = await res.json();
    const tbody = document.getElementById('securityTableBody');
    tbody.innerHTML = '';
    
    data.logs.forEach(log => {
        const tr = document.createElement('tr');
        const date = new Date(log.created_at).toLocaleString('ru-RU');
        
        let typeHtml = `<span class="badge" style="background:#222">${escapeHtml(log.type)}</span>`;
        if(log.type === 'rate_limit') typeHtml = `<span class="badge" style="background:rgba(251, 191, 36, 0.15); color:#fbbf24"><i data-lucide="zap" style="width:12px; vertical-align:middle"></i> DDoS BLOCK</span>`;
        if(log.type === 'auth_fail') typeHtml = `<span class="badge" style="background:rgba(244, 63, 94, 0.15); color:#f43f5e"><i data-lucide="lock" style="width:12px; vertical-align:middle"></i> AUTH FAIL</span>`;
        if(log.type === 'suspicious_nick') typeHtml = `<span class="badge" style="background:rgba(251, 146, 60, 0.15); color:#fb923c">BAD INPUT</span>`;

        tr.innerHTML = `
            <td><span style="color:#444">#${log.id}</span></td>
            <td>${typeHtml}</td>
            <td><code style="background:#18181b; padding:4px 6px; border-radius:4px; font-family:monospace; color:#a1a1aa; border:1px solid #333">${escapeHtml(log.ip)}</code></td>
            <td style="color:#a1a1aa; font-size:13px">${escapeHtml(log.details || '-')}</td>
            <td style="font-size:12px; color:#666">${date}</td>
        `;
        tbody.appendChild(tr);
    });
    if(window.lucide) lucide.createIcons();
}

function initCharts(users) {
    if (charts.reg) charts.reg.destroy();
    if (charts.game) charts.game.destroy();

    const days = 7; const labels = []; const counts = [];
    for (let i = days - 1; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        labels.push(d.toLocaleDateString('ru-RU', {day:'numeric', month:'short'}));
        const start = new Date(d.setHours(0,0,0,0)).getTime();
        const end = new Date(d.setHours(23,59,59,999)).getTime();
        counts.push(users.filter(u => u.created_at >= start && u.created_at <= end).length);
    }
    
    const ctx1 = document.getElementById('registrationChart').getContext('2d');
    const gradient = ctx1.createLinearGradient(0, 0, 0, 300);
    gradient.addColorStop(0, 'rgba(244, 63, 94, 0.2)');
    gradient.addColorStop(1, 'rgba(244, 63, 94, 0)');

    charts.reg = new Chart(ctx1, {
        type: 'line',
        data: {
            labels, 
            datasets: [{ 
                label: 'Регистрации', 
                data: counts, 
                borderColor: '#f43f5e', 
                backgroundColor: gradient, 
                fill: true, tension: 0.4, pointRadius: 4, pointBackgroundColor: '#f43f5e'
            }]
        },
        options: { 
            responsive: true, 
            maintainAspectRatio: false,
            plugins: { legend: {display: false} }, 
            scales: { 
                x: {grid:{display:false}, ticks:{color:'#666'}}, 
                y: {grid:{color:'#222', borderDash:[5,5]}, ticks:{color:'#666'}, beginAtZero:true} 
            } 
        }
    });

    const hasGame = users.filter(u => u.has_game).length;
    const ctx2 = document.getElementById('gameChart').getContext('2d');
    
    charts.game = new Chart(ctx2, {
        type: 'doughnut',
        data: {
            labels: ['Купили', 'Без игры'],
            datasets: [{ 
                data: [hasGame, users.length - hasGame], 
                backgroundColor: ['#f43f5e', '#27272a'], 
                borderWidth: 0, hoverOffset: 4
            }]
        },
        options: { 
            responsive: true, 
            maintainAspectRatio: false,
            cutout: '80%', 
            plugins: { legend: {position:'bottom', labels:{color:'#888', usePointStyle:true, padding:20}} } 
        }
    });
}

let currentEditId = null;
window.editUser = function(id) {
    const user = allUsers.find(u => u.id === id);
    if(!user) return;
    currentEditId = id;
    document.getElementById('editEmail').value = user.email;
    document.getElementById('editNick').value = user.nickname;
    document.getElementById('editBalance').value = user.balance;
    document.getElementById('editRole').value = user.role;
    
    const gameCheckbox = document.getElementById('editHasGame');
    if (gameCheckbox) {
        gameCheckbox.checked = !!user.has_game;
    }

    document.getElementById('editModal').hidden = false;
}
window.closeModal = () => document.getElementById('editModal').hidden = true;

window.saveUser = async function() {
    const gameCheckbox = document.getElementById('editHasGame');
    
    const body = {
        id: currentEditId,
        email: document.getElementById('editEmail').value,
        nickname: document.getElementById('editNick').value,
        balance: parseFloat(document.getElementById('editBalance').value),
        role: document.getElementById('editRole').value,
        has_game: gameCheckbox && gameCheckbox.checked ? 1 : 0
    };
    const res = await fetch('/api/admin/update_user', {
        method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)
    });
    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Не удалось сохранить пользователя');
        return;
    }
    closeModal();
    loadDashboard();
}

window.banUser = async function(id) {
    if(!confirm('Удалить пользователя навсегда?')) return;
    const res = await fetch('/api/admin/ban', {
        method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({id})
    });
    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Не удалось удалить пользователя');
        return;
    }
    loadDashboard();
}
