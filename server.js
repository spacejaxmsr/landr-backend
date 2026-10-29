const express = require('express');
const cors = require('cors');
const { 
  Client, 
  GatewayIntentBits, 
  EmbedBuilder, 
  ActionRowBuilder, 
  ButtonBuilder, 
  ButtonStyle 
} = require('discord.js');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10kb' }));

// =========================================================================
// DISCORD BOT INITIALIZATION
// =========================================================================
const discordClient = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages
  ]
});

discordClient.once('ready', () => {
  console.log(`🤖 Landr Discord Bot online: ${discordClient.user.tag}`);
});

let leadHistory = [];
let recentChatMessages = []; // Çoklu sunuculardan yakalanan canlı sohbetler

// CANLI TÜM SUNUCULARI DİNLEME (MULTI-SERVER SPY)
discordClient.on('messageCreate', (message) => {
  if (!message.guild) return; // DM'leri dahil etme

  const entry = {
    id: message.id,
    server_name: message.guild.name,
    server_id: message.guild.id,
    channel_name: message.channel.name,
    author: message.author.username,
    isBot: message.author.bot,
    content: message.content || (message.embeds[0] ? `[Embed Card: ${message.embeds[0].title || 'Lead'}]` : ''),
    time: message.createdAt
  };

  recentChatMessages.unshift(entry);
  if (recentChatMessages.length > 50) recentChatMessages.pop(); // Son 50 mesajı tut
});

// "Claim Lead" Buton Dinleyicisi
discordClient.on('interactionCreate', async (interaction) => {
  if (!interaction.isButton()) return;

  if (interaction.customId === 'claim_lead') {
    const originalEmbed = interaction.message.embeds[0];
    if (!originalEmbed) return;

    const alreadyClaimed = originalEmbed.fields.some(f => f.name === '📌 Status');
    if (alreadyClaimed) {
      return interaction.reply({ content: '⚠️ This lead has already been claimed by another agent!', ephemeral: true });
    }

    const claimerName = interaction.user.globalName || interaction.user.username;

    const updatedEmbed = EmbedBuilder.from(originalEmbed)
      .setColor(0x00FF88)
      .addFields({ name: '📌 Status', value: `✅ **Claimed by:** <@${interaction.user.id}> (${claimerName})`, inline: false });

    const disabledRow = new ActionRowBuilder().addComponents(
      interaction.message.components[0].components.map(comp => {
        if (comp.customId === 'claim_lead') {
          return ButtonBuilder.from(comp).setLabel(`Claimed by ${claimerName}`).setStyle(ButtonStyle.Success).setDisabled(true);
        }
        return ButtonBuilder.from(comp);
      })
    );

    await interaction.update({ embeds: [updatedEmbed], components: [disabledRow] });
    
    const residentField = originalEmbed.fields.find(f => f.name === '👤 Resident Name');
    let extractedAvatar = '';
    if (residentField) {
      const match = residentField.value.match(/`([^`]+)`/);
      if (match) extractedAvatar = match[1];
    }

    const matchedLead = leadHistory.slice().reverse().find(l => 
      (l.message_id && l.message_id === interaction.message.id) ||
      (extractedAvatar && l.avatar_name === extractedAvatar) ||
      (l.claimed_by === null)
    );

    if (matchedLead) {
      matchedLead.claimed_by = claimerName;
    }
  }
});

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
if (DISCORD_BOT_TOKEN) {
  discordClient.login(DISCORD_BOT_TOKEN).catch(err => {
    console.error('⚠️ [DISCORD BOT LOGIN ERROR]:', err.message);
  });
}

// =========================================================================
// B2B REVENUE & ESTATE OWNER SUBSCRIPTIONS
// =========================================================================
let subscriptions = [
  {
    id: 1,
    estate_name: "Victoria Chang Estates",
    owner_avatar: "Victoria Chang",
    plan: "gold",
    monthly_price_linden: 7500,
    joined_date: "2026-10-15",
    days_left: 17,
    discord_channel: "1565338282412478475",
    landlord_discord_id: "343810560787480582"
  },
  {
    id: 2,
    estate_name: "Azure Cove Islands",
    owner_avatar: "Marcus Aurelius",
    plan: "silver",
    monthly_price_linden: 3000,
    joined_date: "2026-10-20",
    days_left: 22,
    discord_channel: "1565338282412478475",
    landlord_discord_id: null
  }
];

// Güvenlik Kalkanı
const requestTracker = new Map();
const blacklistedAvatars = new Set();

function securityShield(req, res, next) {
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const ipData = requestTracker.get(ip) || { count: 0, resetTime: now + 60000 };
  if (now > ipData.resetTime) {
    ipData.count = 1;
    ipData.resetTime = now + 60000;
  } else {
    ipData.count++;
  }
  requestTracker.set(ip, ipData);

  if (ipData.count > 25) {
    return res.status(429).json({ error: "Too many requests. DDoS protection triggered." });
  }

  const avatar = req.body?.avatar_name || '';
  if (blacklistedAvatars.has(avatar.toLowerCase())) {
    return res.status(403).json({ error: "Access denied. Avatar is blacklisted." });
  }
  next();
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'Landr Core API v3.2', botOnline: discordClient.isReady() });
});

let parcels = [
  { id: 1, estate_name: "Victoria Chang Estates", sim_name: "Whimsical", lot_number: 1, size_sqm: 8128, prims: 682, weekly_price: 623, discount_tag: "10% off!", coords: { x: 128, y: 128, z: 25 } },
  { id: 2, estate_name: "Victoria Chang Estates", sim_name: "Brunswick", lot_number: 2, size_sqm: 4080, prims: 1369, weekly_price: 854, discount_tag: "4% off!", coords: { x: 64, y: 64, z: 22 } }
];

// =========================================================================
// ADMIN API
// =========================================================================
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "landr195306";

app.get('/api/admin/stats', async (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const totalMRR = subscriptions.reduce((sum, s) => sum + s.monthly_price_linden, 0);

  // Botun bağlı olduğu sunucuların listesi
  const connectedGuilds = discordClient.isReady() 
    ? discordClient.guilds.cache.map(g => ({ id: g.id, name: g.name }))
    : [];

  res.json({
    botOnline: discordClient.isReady(),
    ping: discordClient.ws.ping || 0,
    totalLeads: leadHistory.length,
    leads: [...leadHistory].reverse().slice(0, 30),
    messages: recentChatMessages,
    servers: connectedGuilds,
    revenue: {
      totalMRR: totalMRR,
      goldCount: subscriptions.filter(s => s.plan === 'gold').length,
      silverCount: subscriptions.filter(s => s.plan === 'silver').length,
      subscribers: subscriptions
    }
  });
});

app.post('/api/admin/subscribers', (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const { estate_name, owner_avatar, plan, monthly_price_linden } = req.body;
  const newSub = {
    id: subscriptions.length + 1,
    estate_name,
    owner_avatar,
    plan: plan || 'silver',
    monthly_price_linden: parseInt(monthly_price_linden) || (plan === 'gold' ? 7500 : 3000),
    joined_date: new Date().toISOString().split('T')[0],
    days_left: 30,
    discord_channel: "1565338282412478475"
  };
  subscriptions.push(newSub);
  res.json({ success: true, subscriber: newSub });
});

// =========================================================================
// ADMIN DASHBOARD ARAYÜZÜ (MULTI-SERVER SPY & B2B)
// =========================================================================
app.get('/admin', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Landr Control Hub</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
  <style>
    body { font-family: 'Plus Jakarta Sans', sans-serif; background: #0B0E14; color: #E2E8F0; }
    .glass { background: rgba(22, 27, 34, 0.7); backdrop-filter: blur(12px); border: 1px solid rgba(255, 255, 255, 0.08); }
    .glow-gold { box-shadow: 0 0 25px rgba(255, 215, 0, 0.15); }
  </style>
</head>
<body class="min-h-screen">
  <!-- GİRİŞ EKRANI -->
  <div id="login-modal" class="fixed inset-0 bg-black/90 flex items-center justify-center p-4 z-50">
    <div class="glass p-8 rounded-2xl w-full max-w-md border border-white/10 glow-gold">
      <div class="flex items-center gap-3 mb-6">
        <span class="text-3xl">🏡</span>
        <div>
          <h1 class="text-2xl font-bold bg-gradient-to-r from-yellow-400 to-amber-200 bg-clip-text text-transparent">Landr Hub</h1>
          <p class="text-xs text-gray-400">Master Control Center</p>
        </div>
      </div>
      <label class="block text-xs font-semibold text-gray-400 uppercase mb-2">Master Password</label>
      <input type="password" id="pass-input" placeholder="••••••••" class="w-full bg-[#12161F] border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-yellow-400 mb-4 text-white">
      <button onclick="login()" class="w-full bg-yellow-400 hover:bg-yellow-300 text-black font-bold py-3 rounded-xl transition duration-200">Access Hub</button>
      <p id="login-err" class="text-xs text-red-400 mt-3 text-center hidden">Invalid master password!</p>
    </div>
  </div>

  <!-- ANA DASHBOARD -->
  <div id="dashboard" class="hidden max-w-7xl mx-auto p-4 sm:p-8">
    <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
      <div class="flex items-center gap-3">
        <span class="text-4xl">🏡</span>
        <div>
          <h1 class="text-2xl font-extrabold text-white">Landr Command Center</h1>
          <p class="text-sm text-gray-400">Second Life Real Estate SaaS Engine</p>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2 sm:gap-3">
        <button onclick="toggleRevenueModal()" class="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-500 to-yellow-400 text-black shadow-lg shadow-yellow-500/20 hover:scale-105 transition flex items-center gap-1.5">
          <span>💰</span> B2B Revenue
        </button>
        <button onclick="toggleSpyModal()" class="px-3.5 py-1.5 rounded-xl text-xs font-bold glass text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/20 transition flex items-center gap-1.5">
          <span>💬</span> Multi-Server Spy
        </button>
        <button onclick="exportCSV()" class="px-3.5 py-1.5 rounded-xl text-xs font-bold glass text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20 transition flex items-center gap-1.5">
          <span>📥</span> Export Leads
        </button>
        <span id="bot-badge" class="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 bg-green-500/20 text-green-400 border border-green-500/30">
          <span class="w-2 h-2 rounded-full bg-green-400 animate-pulse"></span> Online
        </span>
        <button onclick="logout()" class="px-3 py-1.5 glass hover:bg-red-500/20 text-gray-400 hover:text-red-400 rounded-xl text-xs font-semibold transition">Logout</button>
      </div>
    </div>

    <!-- KÂR & KPI KARTLARI -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
      <div class="glass p-5 rounded-2xl border border-yellow-500/20">
        <p class="text-xs font-semibold text-yellow-400 uppercase">Monthly Revenue (MRR)</p>
        <h3 id="stat-mrr" class="text-2xl font-extrabold text-white mt-1">L$ 0</h3>
        <p class="text-[11px] text-gray-400 mt-1">100% Net Profit (0 TL Server Cost)</p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Subscribed Estates</p>
        <h3 id="stat-sub-count" class="text-2xl font-bold text-white mt-1">0</h3>
        <p class="text-[11px] text-gray-400 mt-1"><span id="stat-gold-badge" class="text-yellow-400">0 Gold</span> • <span id="stat-silver-badge" class="text-gray-300">0 Silver</span></p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Total Leads Captured</p>
        <h3 id="stat-leads" class="text-2xl font-bold text-blue-400 mt-1">0</h3>
        <p class="text-[11px] text-gray-500 mt-1">Free for residents</p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Bot Latency & Shield</p>
        <h3 id="stat-ping" class="text-2xl font-bold text-emerald-400 mt-1">-- ms</h3>
        <p class="text-[11px] text-emerald-400 mt-1">DDoS Shield Active & 7/24 Live</p>
      </div>
    </div>

    <!-- TERTEMİZ LEADS TABLOSU -->
    <div class="glass rounded-2xl p-6 mb-8">
      <div class="flex items-center justify-between mb-4">
        <h2 class="text-lg font-bold text-white flex items-center gap-2">
          <span>⚡</span> Recent In-World Customer Leads
        </h2>
        <button onclick="loadStats()" class="text-xs text-yellow-400 hover:underline">Refresh Feed</button>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="text-xs uppercase text-gray-400 border-b border-white/5">
            <tr>
              <th class="py-3 px-3">Time</th>
              <th class="py-3 px-3">Avatar Name</th>
              <th class="py-3 px-3">Package Tier</th>
              <th class="py-3 px-3">Parcel / Sim</th>
              <th class="py-3 px-3">Customer Note</th>
              <th class="py-3 px-3">Agent Status</th>
            </tr>
          </thead>
          <tbody id="leads-tbody" class="divide-y divide-white/5 text-gray-300">
            <tr><td colspan="6" class="py-6 text-center text-gray-500">No leads recorded yet.</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Hızlı Test Fırlatıcı -->
    <div class="glass rounded-2xl p-6">
      <h2 class="text-lg font-bold text-white mb-1 flex items-center gap-2">
        <span>🚀</span> Manual Lead Test Dispatcher
      </h2>
      <p class="text-xs text-gray-400 mb-4">Simulate an inquiry to verify Discord channel embeds and landlord DM notifications.</p>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
        <input type="text" id="test-avatar" placeholder="Avatar Name" value="Demo Resident" class="bg-[#12161F] border border-white/10 rounded-xl px-3 py-2 text-sm text-white">
        <select id="test-tier" class="bg-[#12161F] border border-white/10 rounded-xl px-3 py-2 text-sm text-white">
          <option value="silver">Silver Tier (Channel)</option>
          <option value="gold">Gold VIP Tier (Channel + DM)</option>
        </select>
        <button onclick="triggerTestLead(event)" class="bg-yellow-400 hover:bg-yellow-300 text-black font-bold py-2 rounded-xl text-sm transition">Dispatch Test Lead</button>
      </div>
      <p id="dispatch-msg" class="text-xs text-green-400 hidden"></p>
    </div>
  </div>

  <!-- 1. B2B REVENUE MODAL -->
  <div id="revenue-modal" class="fixed inset-0 bg-black/80 backdrop-blur-sm hidden flex items-center justify-center p-4 z-50">
    <div class="glass p-6 sm:p-8 rounded-3xl w-full max-w-4xl border border-yellow-500/20 max-h-[90vh] overflow-y-auto">
      <div class="flex items-center justify-between mb-6 border-b border-white/10 pb-4">
        <div>
          <h2 class="text-xl font-extrabold text-white flex items-center gap-2">
            <span>💎</span> Estate Owner Subscriptions (Landlords)
          </h2>
          <p class="text-xs text-gray-400">Track paid B2B packages and monthly Linden Dollar revenue</p>
        </div>
        <button onclick="toggleRevenueModal()" class="text-gray-400 hover:text-white text-lg">✕</button>
      </div>

      <div class="bg-white/[0.02] border border-white/10 p-4 rounded-2xl mb-6">
        <h3 class="text-xs font-bold uppercase text-yellow-400 mb-3">+ Register Paid Estate Subscription</h3>
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <input type="text" id="new-estate" placeholder="Estate/Sim Name" class="bg-[#12161F] border border-white/10 rounded-lg p-2.5 text-white">
          <input type="text" id="new-owner" placeholder="Owner Avatar Name" class="bg-[#12161F] border border-white/10 rounded-lg p-2.5 text-white">
          <select id="new-plan" class="bg-[#12161F] border border-white/10 rounded-lg p-2.5 text-white">
            <option value="silver">Silver (3,000 L$/mo)</option>
            <option value="gold">Gold VIP (7,500 L$/mo)</option>
          </select>
          <button onclick="addSubscriber()" class="bg-yellow-400 hover:bg-yellow-300 text-black font-bold rounded-lg p-2.5 transition">Save Subscription</button>
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-left text-xs">
          <thead class="uppercase text-gray-400 border-b border-white/10">
            <tr>
              <th class="py-2.5 px-2">Estate Name</th>
              <th class="py-2.5 px-2">Owner Avatar</th>
              <th class="py-2.5 px-2">Tier</th>
              <th class="py-2.5 px-2">Monthly Fee</th>
              <th class="py-2.5 px-2">Days Left</th>
              <th class="py-2.5 px-2">Status</th>
            </tr>
          </thead>
          <tbody id="subscribers-tbody" class="divide-y divide-white/5 text-gray-300"></tbody>
        </table>
      </div>
    </div>
  </div>

  <!-- 2. MULTI-SERVER DISCORD SPY MODAL -->
  <div id="spy-modal" class="fixed inset-0 bg-black/80 backdrop-blur-sm hidden flex items-center justify-center p-4 z-50">
    <div class="glass p-6 sm:p-8 rounded-3xl w-full max-w-3xl border border-indigo-500/30 max-h-[85vh] flex flex-col">
      <div class="flex items-center justify-between mb-4 border-b border-white/10 pb-4">
        <div>
          <h2 class="text-xl font-extrabold text-white flex items-center gap-2">
            <span class="text-indigo-400">💬</span> Multi-Server Discord Spy
          </h2>
          <p class="text-xs text-gray-400">See live chatter and see exactly which Discord server each message originated from</p>
        </div>
        <button onclick="toggleSpyModal()" class="text-gray-400 hover:text-white text-lg">✕</button>
      </div>

      <!-- Sunucu Filtreleme Çubuğu -->
      <div class="flex items-center justify-between mb-3 text-xs">
        <span class="text-gray-400">Filter by Discord Server:</span>
        <select id="server-filter" onchange="renderChat()" class="bg-[#12161F] border border-white/10 rounded-lg px-2.5 py-1 text-white">
          <option value="ALL">🌐 All Connected Servers</option>
        </select>
      </div>

      <!-- Sohbet Listesi -->
      <div id="discord-chat" class="flex-1 overflow-y-auto space-y-2.5 pr-2 text-xs">
        <p class="text-gray-500 text-center py-8">Listening to connected Discord servers...</p>
      </div>
    </div>
  </div>

  <script>
    let token = localStorage.getItem('landr_admin_token') || '';
    let globalLeads = [];
    let allMessages = [];

    if (token) showDashboard();

    async function login() {
      const pass = document.getElementById('pass-input').value;
      try {
        const res = await fetch('/api/admin/stats', { headers: { 'Authorization': 'Bearer ' + pass } });
        if (res.ok) {
          token = pass;
          localStorage.setItem('landr_admin_token', token);
          showDashboard();
        } else {
          document.getElementById('login-err').classList.remove('hidden');
        }
      } catch (e) { alert('Connection error'); }
    }

    function logout() { localStorage.removeItem('landr_admin_token'); location.reload(); }

    function showDashboard() {
      document.getElementById('login-modal').classList.add('hidden');
      document.getElementById('dashboard').classList.remove('hidden');
      loadStats();
      setInterval(loadStats, 4000);
    }

    function toggleRevenueModal() { document.getElementById('revenue-modal').classList.toggle('hidden'); }
    function toggleSpyModal() { document.getElementById('spy-modal').classList.toggle('hidden'); }

    async function loadStats() {
      try {
        const res = await fetch('/api/admin/stats', { headers: { 'Authorization': 'Bearer ' + token } });
        if (!res.ok) return logout();
        const data = await res.json();
        globalLeads = data.leads;
        allMessages = data.messages || [];

        document.getElementById('stat-ping').innerText = data.ping + ' ms';
        document.getElementById('stat-leads').innerText = data.totalLeads;
        document.getElementById('stat-mrr').innerText = 'L$ ' + data.revenue.totalMRR.toLocaleString();
        document.getElementById('stat-sub-count').innerText = data.revenue.subscribers.length + ' Estates';
        document.getElementById('stat-gold-badge').innerText = data.revenue.goldCount + ' Gold';
        document.getElementById('stat-silver-badge').innerText = data.revenue.silverCount + ' Silver';

        // Sunucu Filtresi Seçeneklerini Doldur
        const filterSelect = document.getElementById('server-filter');
        if (data.servers && filterSelect.options.length <= 1) {
          data.servers.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.name;
            opt.innerText = '🏢 ' + s.name;
            filterSelect.appendChild(opt);
          });
        }

        // Abone Tablosu
        const subTbody = document.getElementById('subscribers-tbody');
        subTbody.innerHTML = data.revenue.subscribers.map(s => \`
          <tr class="hover:bg-white/[0.02]">
            <td class="py-3 px-2 font-bold text-white">\${s.estate_name}</td>
            <td class="py-3 px-2 text-gray-300">\${s.owner_avatar}</td>
            <td class="py-3 px-2">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold \${s.plan === 'gold' ? 'bg-yellow-400/20 text-yellow-300 border border-yellow-400/30' : 'bg-gray-400/20 text-gray-300'}">
                \${s.plan.toUpperCase()}
              </span>
            </td>
            <td class="py-3 px-2 font-semibold text-emerald-400">L$ \${s.monthly_price_linden.toLocaleString()} / mo</td>
            <td class="py-3 px-2 text-gray-400">\${s.days_left} Days</td>
            <td class="py-3 px-2"><span class="text-green-400">● Active</span></td>
          </tr>
        \`).join('');

        // Leads Tablosu
        const tbody = document.getElementById('leads-tbody');
        tbody.innerHTML = data.leads.map(l => \`
          <tr class="hover:bg-white/[0.02]">
            <td class="py-3 px-3 text-xs text-gray-400">\${new Date(l.timestamp).toLocaleTimeString()}</td>
            <td class="py-3 px-3 font-semibold text-white">\${l.avatar_name}</td>
            <td class="py-3 px-3">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold \${l.plan === 'gold' ? 'bg-yellow-400/20 text-yellow-300' : 'bg-gray-400/20 text-gray-300'}">
                \${l.plan.toUpperCase()}
              </span>
            </td>
            <td class="py-3 px-3 text-xs text-gray-300">\${l.parcel_name}</td>
            <td class="py-3 px-3 text-xs text-gray-400 truncate max-w-xs">\${l.message || '-'}</td>
            <td class="py-3 px-3 text-xs">
              \${l.claimed_by ? '<span class="text-emerald-400 font-bold">✅ ' + l.claimed_by + '</span>' : '<span class="text-amber-400">🟡 Pending</span>'}
            </td>
          </tr>
        \`).join('');

        renderChat();
      } catch (e) {}
    }

    function renderChat() {
      const chatBox = document.getElementById('discord-chat');
      const selectedServer = document.getElementById('server-filter').value;

      const filtered = selectedServer === 'ALL' 
        ? allMessages 
        : allMessages.filter(m => m.server_name === selectedServer);

      if (filtered.length === 0) {
        chatBox.innerHTML = '<p class="text-gray-500 text-center py-8">No messages detected on this server yet.</p>';
        return;
      }

      chatBox.innerHTML = filtered.map(m => \`
        <div class="p-3 rounded-2xl bg-white/[0.02] border border-white/5 hover:border-white/10 transition">
          <div class="flex items-center justify-between mb-1.5">
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                🏢 \${m.server_name}
              </span>
              <span class="text-[10px] text-gray-400">#\${m.channel_name}</span>
            </div>
            <span class="text-[10px] text-gray-500">\${new Date(m.time).toLocaleTimeString()}</span>
          </div>
          <div class="flex items-baseline gap-2">
            <span class="font-bold text-white">\${m.author} \${m.isBot ? '<span class="text-[9px] bg-yellow-400/20 text-yellow-300 px-1 py-0.2 rounded">BOT</span>' : ''}:</span>
            <span class="text-gray-300 break-words">\${m.content}</span>
          </div>
        </div>
      \`).join('');
    }

    function exportCSV() {
      if (globalLeads.length === 0) return alert('No leads to export yet!');
      let csv = 'Time,Avatar,Plan,Parcel,Note,Status\\n';
      globalLeads.forEach(l => {
        csv += \`"\${new Date(l.timestamp).toLocaleString()}","\${l.avatar_name}","\${l.plan}","\${l.parcel_name}","\${(l.message||'').replace(/"/g, '""')}","\${l.claimed_by || 'Pending'}"\\n\`;
      });
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.setAttribute('download', 'landr_leads_export.csv');
      a.click();
    }

    async function addSubscriber() {
      const estate = document.getElementById('new-estate').value;
      const owner = document.getElementById('new-owner').value;
      const plan = document.getElementById('new-plan').value;
      if (!estate || !owner) return alert('Please enter estate and owner name!');

      await fetch('/api/admin/subscribers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ estate_name: estate, owner_avatar: owner, plan: plan })
      });
      document.getElementById('new-estate').value = '';
      document.getElementById('new-owner').value = '';
      loadStats();
    }

    async function triggerTestLead(event) {
      const avatar = document.getElementById('test-avatar').value;
      const tier = document.getElementById('test-tier').value;
      const btn = event.target;
      btn.innerText = 'Dispatching...';
      btn.disabled = true;

      try {
        await fetch('/api/inquire', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            avatar_name: avatar,
            plan: tier,
            channel_id: '1565338282412478475',
            landlord_discord_id: '343810560787480582',
            parcel_id: 1,
            message: 'Lead sent directly from Landr Web Control Hub!'
          })
        });
        const msg = document.getElementById('dispatch-msg');
        msg.innerText = '✅ Lead successfully sent to Discord!';
        msg.classList.remove('hidden');
        setTimeout(() => msg.classList.add('hidden'), 4000);
        loadStats();
      } catch (err) { alert('Failed'); } 
      finally { btn.innerText = 'Dispatch Test Lead'; btn.disabled = false; }
    }
  </script>
</body>
</html>
  `);
});

// Güvenlik Kalkanlı Lead Endpoint'i
app.post('/api/inquire', securityShield, async (req, res) => {
  const { avatar_name, avatar_key, parcel_id, message, plan = 'silver', channel_id, landlord_discord_id, slurl } = req.body;

  const parcel = parcels.find(p => p.id === parseInt(parcel_id)) || parcels[0];
  const isGold = (plan.toLowerCase() === 'gold');

  const newLeadEntry = {
    avatar_name,
    avatar_key,
    plan,
    parcel_name: `${parcel.sim_name} (Lot #${parcel.lot_number})`,
    message: message || "Requested contact via HUD.",
    timestamp: new Date(),
    claimed_by: null,
    message_id: null
  };
  leadHistory.push(newLeadEntry);

  console.log(`[LEAD ALERT] [${plan.toUpperCase()}] ${avatar_name} -> ${parcel.sim_name}`);

  let botSentStatus = { channel: false, dm: false, errors: [] };

  if (discordClient.isReady()) {
    const embedColor = isGold ? 0xFFD700 : 0xC0C0C0; 
    const parcelSlurl = slurl || `http://maps.secondlife.com/secondlife/${encodeURIComponent(parcel.sim_name)}/${parcel.coords.x}/${parcel.coords.y}/${parcel.coords.z}`;
    const profileUrl = avatar_key ? `https://my.secondlife.com/${encodeURIComponent(avatar_name.replace(' ', '.'))}` : null;

    const leadEmbed = new EmbedBuilder()
      .setColor(embedColor)
      .setTitle(`🏡 ${isGold ? '⚡ [VIP GOLD]' : '✨ [SILVER]'} New Customer Inquiry`)
      .setDescription(`A resident in Second Life has requested information about **${parcel.sim_name}**!`)
      .addFields(
        { name: "👤 Resident Name", value: `\`${avatar_name}\`\n*(UUID: ${avatar_key || 'Unknown'})*`, inline: true },
        { name: "📍 Region / Parcel", value: `${parcel.sim_name} (Lot #${parcel.lot_number})`, inline: true },
        { name: "📐 Size & Prims", value: `${parcel.size_sqm.toLocaleString()} m² • ${parcel.prims} Prims`, inline: true },
        { name: "💰 Weekly Rent", value: `L$ ${parcel.weekly_price.toLocaleString()} (${parcel.discount_tag || 'Standard'})`, inline: true },
        { name: "🔗 SLURL Location", value: `[Direct Teleport Link](${parcelSlurl})`, inline: true },
        { name: "📝 Resident Message", value: message || "Requested contact via Landr HUD.", inline: false }
      )
      .setFooter({ text: "Landr Real Estate Network • Interactive Lead Management" })
      .setTimestamp();

    const actionRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel('Teleport to Parcel').setURL(parcelSlurl).setStyle(ButtonStyle.Link)
    );

    if (profileUrl) {
      actionRow.addComponents(
        new ButtonBuilder().setLabel('View SL Profile').setURL(profileUrl).setStyle(ButtonStyle.Link)
      );
    }

    actionRow.addComponents(
      new ButtonBuilder().setCustomId('claim_lead').setLabel('Claim Lead 🙋‍♂️').setStyle(ButtonStyle.Primary)
    );

    if (channel_id) {
      try {
        const channel = await discordClient.channels.fetch(channel_id);
        if (channel && channel.isTextBased()) {
          const sentMsg = await channel.send({ embeds: [leadEmbed], components: [actionRow] });
          newLeadEntry.message_id = sentMsg.id;
          botSentStatus.channel = true;
        }
      } catch (err) {
        botSentStatus.errors.push(`Channel: ${err.message}`);
      }
    }

    if (isGold && landlord_discord_id) {
      try {
        const user = await discordClient.users.fetch(landlord_discord_id);
        if (user) {
          const dmRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel('Teleport to Parcel').setURL(parcelSlurl).setStyle(ButtonStyle.Link)
          );
          await user.send({
            content: `⚡ **VIP INSTANT LEAD:** **${avatar_name}** just submitted an inquiry for **${parcel.sim_name}**!`,
            embeds: [leadEmbed],
            components: [dmRow]
          });
          botSentStatus.dm = true;
        }
      } catch (err) {
        botSentStatus.errors.push(`DM: ${err.message}`);
      }
    }
  }

  res.json({
    success: true,
    message: isGold 
      ? "Inquiry sent to Discord channel and landlord via direct message!" 
      : "Inquiry sent to Discord channel successfully!",
    delivery: botSentStatus
  });
});

app.listen(PORT, () => {
  console.log(`========================================`);
  console.log(`  LANDR MULTI-SERVER B2B ENGINE ONLINE!`);
  console.log(`  Port: ${PORT}`);
  console.log(`========================================`);
});
