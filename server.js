const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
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
app.use(express.json({ limit: '20kb' }));

// =========================================================================
// KALICI VERİTABANI MOTORU (BAN LİSTESİ DAHİL)
// =========================================================================
const DB_FILE = path.join(__dirname, 'landr_database.json');

const initialData = {
  subscriptions: [
    {
      id: 1,
      estate_name: "Victoria Chang Estates",
      owner_avatar: "Victoria Chang",
      plan: "gold",
      status: "active",
      monthly_price_linden: 10000,
      start_date: "2026-10-15",
      days_left: 17,
      discord_server: "Victoria Estates Discord",
      discord_channel: "1565338282412478475",
      landlord_discord_id: "343810560787480582"
    },
    {
      id: 2,
      estate_name: "Azure Cove Islands",
      owner_avatar: "Marcus Aurelius",
      plan: "silver",
      status: "active",
      monthly_price_linden: 5000,
      start_date: "2026-10-20",
      days_left: 22,
      discord_server: "Azure Cove Community",
      discord_channel: "1565338282412478475",
      landlord_discord_id: null
    },
    {
      id: 3,
      estate_name: "Serenity Palms",
      owner_avatar: "Elena Rostova",
      plan: "bronze",
      status: "active",
      monthly_price_linden: 2500,
      start_date: "2026-10-02",
      days_left: 3,
      discord_server: "Serenity Palms SL",
      discord_channel: "1565338282412478475",
      landlord_discord_id: null
    }
  ],
  leadHistory: [],
  blacklistedAvatars: [] // Kalıcı Ban Listesi
};

function loadData() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error("DB yükleme hatası:", err.message);
  }
  return JSON.parse(JSON.stringify(initialData));
}

function saveData() {
  try {
    const payload = { subscriptions, leadHistory, blacklistedAvatars };
    fs.writeFileSync(DB_FILE, JSON.stringify(payload, null, 2), 'utf-8');
  } catch (err) {
    console.error("DB kaydetme hatası:", err.message);
  }
}

const db = loadData();
let subscriptions = db.subscriptions || initialData.subscriptions;
let leadHistory = db.leadHistory || [];
let blacklistedAvatars = db.blacklistedAvatars || [];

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

let recentChatMessages = [];
const DEFAULT_CHANNEL_ID = '1565338282412478475';

discordClient.on('messageCreate', (message) => {
  if (!message.guild) return;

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
  if (recentChatMessages.length > 50) recentChatMessages.pop();
});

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
      saveData();
    }
  }
});

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
if (DISCORD_BOT_TOKEN) {
  discordClient.login(DISCORD_BOT_TOKEN).catch(err => {
    console.error('⚠️ [DISCORD BOT LOGIN ERROR]:', err.message);
  });
}

// Güvenlik & Ban Kalkanı
const requestTracker = new Map();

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

  // BAN KONTROLÜ
  const avatar = (req.body?.avatar_name || '').toLowerCase().trim();
  const avatarKey = (req.body?.avatar_key || '').toLowerCase().trim();

  const isBanned = blacklistedAvatars.some(b => 
    b.target.toLowerCase().trim() === avatar || 
    (avatarKey && b.target.toLowerCase().trim() === avatarKey)
  );

  if (isBanned) {
    console.warn(`[SECURITY BLOCKED] Blacklisted resident attempted inquiry: ${avatar}`);
    return res.status(403).json({ error: "Access denied. Your resident account is restricted on Landr." });
  }

  next();
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'Landr Core API v5.0', botOnline: discordClient.isReady() });
});

let parcels = [
  { id: 1, estate_name: "Victoria Chang Estates", sim_name: "Whimsical", lot_number: 1, size_sqm: 8128, prims: 682, weekly_price: 623, discount_tag: "10% off!", coords: { x: 128, y: 128, z: 25 } },
  { id: 2, estate_name: "Victoria Chang Estates", sim_name: "Brunswick", lot_number: 2, size_sqm: 4080, prims: 1369, weekly_price: 854, discount_tag: "4% off!", coords: { x: 64, y: 64, z: 22 } }
];

// =========================================================================
// ADMIN API (STATS, BAN, UNBAN, BROADCAST)
// =========================================================================
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "landr195306";

app.get('/api/admin/stats', async (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const activeSubs = subscriptions.filter(s => s.status === 'active');
  const totalMRR = activeSubs.reduce((sum, s) => sum + s.monthly_price_linden, 0);

  const connectedGuilds = discordClient.isReady() 
    ? discordClient.guilds.cache.map(g => ({ id: g.id, name: g.name }))
    : [];

  res.json({
    botOnline: discordClient.isReady(),
    ping: discordClient.ws.ping || 0,
    totalLeads: leadHistory.length,
    leads: [...leadHistory].reverse().slice(0, 50),
    messages: recentChatMessages,
    servers: connectedGuilds,
    blacklist: blacklistedAvatars,
    revenue: {
      totalMRR: totalMRR,
      goldCount: activeSubs.filter(s => s.plan === 'gold').length,
      silverCount: activeSubs.filter(s => s.plan === 'silver').length,
      bronzeCount: activeSubs.filter(s => s.plan === 'bronze').length,
      subscribers: subscriptions
    }
  });
});

// BAN ATMA (YASAKLAMA)
app.post('/api/admin/blacklist/add', (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const { target, reason } = req.body;
  if (!target) return res.status(400).json({ error: "Target name or UUID required!" });

  if (!blacklistedAvatars.some(b => b.target.toLowerCase() === target.toLowerCase())) {
    blacklistedAvatars.push({
      id: Date.now(),
      target: target.trim(),
      reason: reason || 'Trolling / Spamming',
      banned_at: new Date().toISOString()
    });
    saveData();
  }
  res.json({ success: true, blacklist: blacklistedAvatars });
});

// UNBAN (YASAĞI KALDIRMA)
app.post('/api/admin/blacklist/remove', (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const { target } = req.body;
  blacklistedAvatars = blacklistedAvatars.filter(b => b.target.toLowerCase() !== target.toLowerCase());
  saveData();
  res.json({ success: true, blacklist: blacklistedAvatars });
});

// LEAD SİLME
app.post('/api/admin/leads/delete', (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const { ids, all } = req.body;
  if (all) {
    leadHistory = [];
  } else if (Array.isArray(ids)) {
    leadHistory = leadHistory.filter(l => !ids.includes(l.id));
  }
  saveData();
  res.json({ success: true, totalLeads: leadHistory.length });
});

app.post('/api/admin/subscribers', (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const { estate_name, owner_avatar, plan, monthly_price_linden } = req.body;
  let defaultPrice = 2500;
  if (plan === 'silver') defaultPrice = 5000;
  if (plan === 'gold') defaultPrice = 10000;

  const newSub = {
    id: subscriptions.length > 0 ? Math.max(...subscriptions.map(s => s.id)) + 1 : 1,
    estate_name,
    owner_avatar,
    plan: plan || 'bronze',
    status: 'active',
    monthly_price_linden: parseInt(monthly_price_linden) || defaultPrice,
    start_date: new Date().toISOString().split('T')[0],
    days_left: 30,
    discord_server: "Direct Linked Estate",
    discord_channel: DEFAULT_CHANNEL_ID
  };
  subscriptions.push(newSub);
  saveData();
  res.json({ success: true, subscriber: newSub });
});

app.post('/api/admin/subscribers/:id/extend', (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const sub = subscriptions.find(s => s.id === parseInt(req.params.id));
  if (!sub) return res.status(404).json({ error: "Subscriber not found" });

  const { add_days } = req.body;
  sub.days_left += parseInt(add_days) || 7;
  if (sub.status === 'suspended') sub.status = 'active';
  saveData();
  res.json({ success: true, days_left: sub.days_left, status: sub.status });
});

app.post('/api/admin/subscribers/:id/suspend', (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const sub = subscriptions.find(s => s.id === parseInt(req.params.id));
  if (!sub) return res.status(404).json({ error: "Subscriber not found" });

  sub.status = sub.status === 'active' ? 'suspended' : 'active';
  saveData();
  res.json({ success: true, status: sub.status });
});

app.post('/api/admin/broadcast', async (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) return res.status(401).json({ error: "Unauthorized" });

  const { title, message, banner_url } = req.body;
  if (!title || !message) return res.status(400).json({ error: "Title and message required!" });
  if (!discordClient.isReady()) return res.status(500).json({ error: "Bot is offline!" });

  const broadcastEmbed = new EmbedBuilder()
    .setColor(0xF59E0B)
    .setTitle(`📢 [LANDR OFFICIAL ANNOUNCEMENT] ${title}`)
    .setDescription(message)
    .setFooter({ text: "Landr Real Estate Network • Official Broadcast" })
    .setTimestamp();

  if (banner_url && banner_url.startsWith('http')) {
    broadcastEmbed.setImage(banner_url);
  }

  try {
    const channel = await discordClient.channels.fetch(DEFAULT_CHANNEL_ID);
    if (channel && channel.isTextBased()) {
      await channel.send({ embeds: [broadcastEmbed] });
      return res.json({ success: true, message: "Announcement broadcasted successfully!" });
    }
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  res.status(500).json({ error: "Failed to send broadcast." });
});

// =========================================================================
// ADMIN DASHBOARD ARAYÜZÜ (BAN MANAGER DAHİL)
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

  <div id="dashboard" class="hidden max-w-7xl mx-auto p-4 sm:p-8">
    <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
      <div class="flex items-center gap-3">
        <span class="text-4xl">🏡</span>
        <div>
          <h1 class="text-2xl font-extrabold text-white">Landr Command Center</h1>
          <p class="text-sm text-gray-400">Security Shield, Bans & Multi-Server Engine</p>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2 sm:gap-3">
        <button onclick="toggleRevenueModal()" class="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-500 to-yellow-400 text-black shadow-lg shadow-yellow-500/20 hover:scale-105 transition flex items-center gap-1.5">
          <span>👑</span> Subscriptions & Days
        </button>
        <button onclick="toggleBanModal()" class="px-3.5 py-1.5 rounded-xl text-xs font-bold glass text-red-300 border border-red-500/30 hover:bg-red-500/20 transition flex items-center gap-1.5">
          <span>🚫</span> Ban Manager
        </button>
        <button onclick="toggleBroadcastModal()" class="px-3.5 py-1.5 rounded-xl text-xs font-bold glass text-amber-300 border border-amber-500/30 hover:bg-amber-500/20 transition flex items-center gap-1.5">
          <span>📢</span> Broadcast / Event
        </button>
        <button onclick="toggleSpyModal()" class="px-3.5 py-1.5 rounded-xl text-xs font-bold glass text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/20 transition flex items-center gap-1.5">
          <span>💬</span> Discord Spy
        </button>
        <button onclick="exportCSV()" class="px-3.5 py-1.5 rounded-xl text-xs font-bold glass text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20 transition flex items-center gap-1.5">
          <span>📥</span> Export Leads
        </button>
        <span id="bot-badge" class="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 bg-green-500/20 text-green-400 border border-green-500/30">
          <span class="w-2 h-2 rounded-full bg-green-400 animate-pulse"></span> Online
        </span>
        <button onclick="logout()" class="px-4 py-1.5 glass hover:bg-red-500/20 text-gray-400 hover:text-red-400 rounded-xl text-xs font-semibold transition">Logout</button>
      </div>
    </div>

    <!-- KÂR & KPI KARTLARI -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
      <div class="glass p-5 rounded-2xl border border-yellow-500/20">
        <p class="text-xs font-semibold text-yellow-400 uppercase">Monthly Revenue (MRR)</p>
        <h3 id="stat-mrr" class="text-2xl font-extrabold text-white mt-1">L$ 0</h3>
        <p class="text-[11px] text-gray-400 mt-1">100% Net Profit (Persistent DB)</p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Subscribed Estates</p>
        <h3 id="stat-sub-count" class="text-2xl font-bold text-white mt-1">0</h3>
        <p class="text-[11px] text-gray-400 mt-1">
          <span id="stat-gold-badge" class="text-yellow-400 font-bold">0 Gold</span> • 
          <span id="stat-silver-badge" class="text-gray-300 font-bold">0 Silver</span> • 
          <span id="stat-bronze-badge" class="text-amber-600 font-bold">0 Bronze</span>
        </p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Banned Avatars</p>
        <h3 id="stat-banned" class="text-2xl font-bold text-red-400 mt-1">0</h3>
        <p class="text-[11px] text-gray-500 mt-1">Blocked from submitting leads</p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Bot Latency & Shield</p>
        <h3 id="stat-ping" class="text-2xl font-bold text-emerald-400 mt-1">-- ms</h3>
        <p class="text-[11px] text-emerald-400 mt-1">DDoS Shield Active & 7/24 Live</p>
      </div>
    </div>

    <!-- TERTEMİZ LEADS TABLOSU (TOPLU SİLME, CHECKBOX VE HIZLI BAN) -->
    <div class="glass rounded-2xl p-6 mb-8">
      <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
        <div class="flex items-center gap-3">
          <h2 class="text-lg font-bold text-white flex items-center gap-2">
            <span>⚡</span> In-World Customer Leads
          </h2>
          <button id="del-selected-btn" onclick="deleteSelectedLeads()" class="hidden text-xs bg-red-500/20 hover:bg-red-500/40 text-red-300 border border-red-500/30 px-3 py-1 rounded-lg font-semibold transition">
            🗑️ Delete Selected (<span id="selected-count">0</span>)
          </button>
        </div>
        <div class="flex items-center gap-3 text-xs">
          <button onclick="clearAllLeads()" class="text-red-400 hover:text-red-300 hover:underline">Clear All History</button>
          <span class="text-gray-600">•</span>
          <button onclick="loadStats()" class="text-yellow-400 hover:underline">Refresh Feed</button>
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="text-xs uppercase text-gray-400 border-b border-white/5">
            <tr>
              <th class="py-3 px-3 w-8">
                <input type="checkbox" id="select-all-cb" onchange="toggleSelectAll()" class="rounded bg-gray-800 border-gray-700">
              </th>
              <th class="py-3 px-3">Time</th>
              <th class="py-3 px-3">Avatar Name</th>
              <th class="py-3 px-3">Package Tier</th>
              <th class="py-3 px-3">Parcel / Sim</th>
              <th class="py-3 px-3">Customer Note</th>
              <th class="py-3 px-3">Agent Status</th>
              <th class="py-3 px-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody id="leads-tbody" class="divide-y divide-white/5 text-gray-300">
            <tr><td colspan="8" class="py-6 text-center text-gray-500">No leads recorded yet.</td></tr>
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
          <option value="bronze">Bronze Tier (Basic Channel)</option>
          <option value="silver">Silver Tier (Rich Embed + Buttons)</option>
          <option value="gold">Gold VIP Tier (Channel + Instant DM)</option>
        </select>
        <button onclick="triggerTestLead(event)" class="bg-yellow-400 hover:bg-yellow-300 text-black font-bold py-2 rounded-xl text-sm transition">Dispatch Test Lead</button>
      </div>
      <p id="dispatch-msg" class="text-xs text-green-400 hidden"></p>
    </div>
  </div>

  <!-- 1. B2B REVENUE & MANAGE SUBSCRIPTIONS MODAL -->
  <div id="revenue-modal" class="fixed inset-0 bg-black/80 backdrop-blur-sm hidden flex items-center justify-center p-4 z-50">
    <div class="glass p-6 sm:p-8 rounded-3xl w-full max-w-5xl border border-yellow-500/20 max-h-[90vh] overflow-y-auto">
      <div class="flex items-center justify-between mb-6 border-b border-white/10 pb-4">
        <div>
          <h2 class="text-xl font-extrabold text-white flex items-center gap-2">
            <span>💎</span> Estate Subscriptions, Days Left & Controls
          </h2>
          <p class="text-xs text-gray-400">All changes are permanently saved and will never be lost</p>
        </div>
        <button onclick="toggleRevenueModal()" class="text-gray-400 hover:text-white text-lg">✕</button>
      </div>

      <div class="bg-white/[0.02] border border-white/10 p-4 rounded-2xl mb-6">
        <h3 class="text-xs font-bold uppercase text-yellow-400 mb-3">+ Register Paid Estate Subscription</h3>
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <input type="text" id="new-estate" placeholder="Estate/Sim Name" class="bg-[#12161F] border border-white/10 rounded-lg p-2.5 text-white">
          <input type="text" id="new-owner" placeholder="Owner Avatar Name" class="bg-[#12161F] border border-white/10 rounded-lg p-2.5 text-white">
          <select id="new-plan" class="bg-[#12161F] border border-white/10 rounded-lg p-2.5 text-white">
            <option value="bronze">Bronze (2,500 L$/mo)</option>
            <option value="silver">Silver (5,000 L$/mo)</option>
            <option value="gold">Gold VIP (10,000 L$/mo)</option>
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
              <th class="py-2.5 px-2">Days Left</th>
              <th class="py-2.5 px-2">Status</th>
              <th class="py-2.5 px-2 text-right">Quick Management Actions</th>
            </tr>
          </thead>
          <tbody id="subscribers-tbody" class="divide-y divide-white/5 text-gray-300"></tbody>
        </table>
      </div>
    </div>
  </div>

  <!-- 2. BAN MANAGER MODAL (YASAKLAMA VE GERİ AÇMA) -->
  <div id="ban-modal" class="fixed inset-0 bg-black/80 backdrop-blur-sm hidden flex items-center justify-center p-4 z-50">
    <div class="glass p-6 sm:p-8 rounded-3xl w-full max-w-2xl border border-red-500/30 max-h-[85vh] flex flex-col">
      <div class="flex items-center justify-between mb-4 border-b border-white/10 pb-4">
        <div>
          <h2 class="text-xl font-extrabold text-white flex items-center gap-2">
            <span class="text-red-400">🚫</span> Blacklist & Ban Manager
          </h2>
          <p class="text-xs text-gray-400">Block trolling avatars from submitting leads or revoke their bans anytime</p>
        </div>
        <button onclick="toggleBanModal()" class="text-gray-400 hover:text-white text-lg">✕</button>
      </div>

      <!-- Manuel Ban Ekle Formu -->
      <div class="bg-white/[0.02] border border-white/10 p-3.5 rounded-xl mb-4 flex gap-2 text-xs">
        <input type="text" id="ban-target" placeholder="Avatar Name or UUID to Ban" class="flex-1 bg-[#12161F] border border-white/10 rounded-lg px-3 py-2 text-white">
        <button onclick="submitManualBan()" class="bg-red-500/20 hover:bg-red-500/40 text-red-300 border border-red-500/30 font-bold px-4 py-2 rounded-lg transition">
          Ban Target
        </button>
      </div>

      <!-- Banlılar Tablosu -->
      <div class="flex-1 overflow-y-auto">
        <table class="w-full text-left text-xs">
          <thead class="uppercase text-gray-400 border-b border-white/10">
            <tr>
              <th class="py-2 px-2">Banned Target</th>
              <th class="py-2 px-2">Date</th>
              <th class="py-2 px-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody id="blacklist-tbody" class="divide-y divide-white/5 text-gray-300">
            <tr><td colspan="3" class="py-6 text-center text-gray-500">No active bans recorded.</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <!-- 3. BROADCAST MODAL -->
  <div id="broadcast-modal" class="fixed inset-0 bg-black/80 backdrop-blur-sm hidden flex items-center justify-center p-4 z-50">
    <div class="glass p-6 sm:p-8 rounded-3xl w-full max-w-xl border border-amber-500/30">
      <div class="flex items-center justify-between mb-4 border-b border-white/10 pb-4">
        <div>
          <h2 class="text-xl font-extrabold text-white flex items-center gap-2">
            <span>📢</span> Dispatch Event or Campaign Broadcast
          </h2>
          <p class="text-xs text-gray-400">Send an official embed announcement card to your Discord channel</p>
        </div>
        <button onclick="toggleBroadcastModal()" class="text-gray-400 hover:text-white text-lg">✕</button>
      </div>
      <div class="space-y-3 text-xs">
        <div>
          <label class="block text-gray-400 mb-1">Announcement Title</label>
          <input type="text" id="bc-title" placeholder="Weekend Land Sale! 20% Off" class="w-full bg-[#12161F] border border-white/10 rounded-xl px-3 py-2.5 text-white">
        </div>
        <div>
          <label class="block text-gray-400 mb-1">Announcement Message Body</label>
          <textarea id="bc-msg" rows="4" placeholder="Exciting news! We have added 5 new waterfront luxury parcels..." class="w-full bg-[#12161F] border border-white/10 rounded-xl px-3 py-2.5 text-white"></textarea>
        </div>
        <div>
          <label class="block text-gray-400 mb-1">Image Banner URL (Optional)</label>
          <input type="text" id="bc-banner" placeholder="https://i.imgur.com/example_banner.png" class="w-full bg-[#12161F] border border-white/10 rounded-xl px-3 py-2.5 text-white">
        </div>
        <button onclick="sendBroadcast()" class="w-full bg-amber-400 hover:bg-amber-300 text-black font-bold py-3 rounded-xl transition text-sm mt-2">Publish Announcement to Discord</button>
        <p id="bc-status" class="text-center text-green-400 hidden mt-2"></p>
      </div>
    </div>
  </div>

  <!-- 4. MULTI-SERVER DISCORD SPY MODAL -->
  <div id="spy-modal" class="fixed inset-0 bg-black/80 backdrop-blur-sm hidden flex items-center justify-center p-4 z-50">
    <div class="glass p-6 sm:p-8 rounded-3xl w-full max-w-3xl border border-indigo-500/30 max-h-[85vh] flex flex-col">
      <div class="flex items-center justify-between mb-4 border-b border-white/10 pb-4">
        <div>
          <h2 class="text-xl font-extrabold text-white flex items-center gap-2">
            <span class="text-indigo-400">💬</span> Multi-Server Discord Spy
          </h2>
          <p class="text-xs text-gray-400">Live chatter stream from all connected Discord servers</p>
        </div>
        <button onclick="toggleSpyModal()" class="text-gray-400 hover:text-white text-lg">✕</button>
      </div>

      <div class="flex items-center justify-between mb-3 text-xs">
        <span class="text-gray-400">Filter by Discord Server:</span>
        <select id="server-filter" onchange="renderChat()" class="bg-[#12161F] border border-white/10 rounded-lg px-2.5 py-1 text-white">
          <option value="ALL">🌐 All Connected Servers</option>
        </select>
      </div>

      <div id="discord-chat" class="flex-1 overflow-y-auto space-y-2.5 pr-2 text-xs">
        <p class="text-gray-500 text-center py-8">Listening to connected Discord servers...</p>
      </div>
    </div>
  </div>

  <script>
    let token = localStorage.getItem('landr_admin_token') || '';
    let globalLeads = [];
    let allMessages = [];
    let selectedLeadIds = new Set();
    let globalBlacklist = [];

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
    function toggleBanModal() { document.getElementById('ban-modal').classList.toggle('hidden'); }
    function toggleBroadcastModal() { document.getElementById('broadcast-modal').classList.toggle('hidden'); }
    function toggleSpyModal() { document.getElementById('spy-modal').classList.toggle('hidden'); }

    async function loadStats() {
      try {
        const res = await fetch('/api/admin/stats', { headers: { 'Authorization': 'Bearer ' + token } });
        if (!res.ok) return logout();
        const data = await res.json();
        globalLeads = data.leads;
        allMessages = data.messages || [];
        globalBlacklist = data.blacklist || [];

        document.getElementById('stat-ping').innerText = data.ping + ' ms';
        document.getElementById('stat-mrr').innerText = 'L$ ' + data.revenue.totalMRR.toLocaleString();
        document.getElementById('stat-sub-count').innerText = data.revenue.subscribers.length + ' Estates';
        document.getElementById('stat-banned').innerText = globalBlacklist.length;
        
        document.getElementById('stat-gold-badge').innerText = data.revenue.goldCount + ' Gold';
        document.getElementById('stat-silver-badge').innerText = data.revenue.silverCount + ' Silver';
        document.getElementById('stat-bronze-badge').innerText = (data.revenue.bronzeCount || 0) + ' Bronze';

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
        subTbody.innerHTML = data.revenue.subscribers.map(s => {
          let badgeColor = 'bg-gray-400/20 text-gray-300';
          if (s.plan === 'gold') badgeColor = 'bg-yellow-400/20 text-yellow-300 border border-yellow-400/30';
          if (s.plan === 'bronze') badgeColor = 'bg-amber-700/20 text-amber-500 border border-amber-700/30';

          const isSuspended = s.status === 'suspended';

          return \`
            <tr class="hover:bg-white/[0.02]">
              <td class="py-3 px-2 font-bold text-white">\${s.estate_name}</td>
              <td class="py-3 px-2 text-gray-300">\${s.owner_avatar}</td>
              <td class="py-3 px-2">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold \${badgeColor}">
                  \${s.plan.toUpperCase()}
                </span>
              </td>
              <td class="py-3 px-2">
                <span class="font-bold \${s.days_left <= 3 ? 'text-amber-400 animate-pulse' : 'text-emerald-400'}">
                  \${s.days_left} Days
                </span>
              </td>
              <td class="py-3 px-2">
                <span class="\${isSuspended ? 'text-red-400 font-bold' : 'text-green-400'}">
                  \${isSuspended ? '🛑 Suspended' : '● Active'}
                </span>
              </td>
              <td class="py-3 px-2 text-right space-x-1.5">
                <button onclick="extendSubscription(\${s.id}, 1)" class="bg-blue-500/20 hover:bg-blue-500/40 text-blue-300 px-2 py-1 rounded text-[11px] font-semibold">+1 Day</button>
                <button onclick="extendSubscription(\${s.id}, 7)" class="bg-blue-500/20 hover:bg-blue-500/40 text-blue-300 px-2 py-1 rounded text-[11px] font-semibold">+7 Days</button>
                <button onclick="extendSubscription(\${s.id}, 30)" class="bg-emerald-500/20 hover:bg-emerald-500/40 text-emerald-300 px-2 py-1 rounded text-[11px] font-semibold">+30 Days</button>
                <button onclick="toggleSuspend(\${s.id})" class="\${isSuspended ? 'bg-green-500/20 text-green-300 hover:bg-green-500/40' : 'bg-red-500/20 text-red-300 hover:bg-red-500/40'} px-2 py-1 rounded text-[11px] font-semibold">
                  \${isSuspended ? 'Reactivate' : 'Suspend / Refund'}
                </button>
              </td>
            </tr>
          \`;
        }).join('');

        // Leads Tablosu (Hızlı Ban Butonlu)
        const tbody = document.getElementById('leads-tbody');
        if (data.leads.length === 0) {
          tbody.innerHTML = '<tr><td colspan="8" class="py-6 text-center text-gray-500">No leads recorded yet.</td></tr>';
        } else {
          tbody.innerHTML = data.leads.map(l => {
            let badgeColor = 'bg-gray-400/20 text-gray-300';
            if (l.plan === 'gold') badgeColor = 'bg-yellow-400/20 text-yellow-300';
            if (l.plan === 'bronze') badgeColor = 'bg-amber-700/20 text-amber-500';

            const isChecked = selectedLeadIds.has(l.id) ? 'checked' : '';

            return \`
              <tr class="hover:bg-white/[0.02]">
                <td class="py-3 px-3">
                  <input type="checkbox" \${isChecked} onchange="toggleSelectLead(\${l.id})" class="lead-cb rounded bg-gray-800 border-gray-700">
                </td>
                <td class="py-3 px-3 text-xs text-gray-400">\${new Date(l.timestamp).toLocaleTimeString()}</td>
                <td class="py-3 px-3 font-semibold text-white">\${l.avatar_name}</td>
                <td class="py-3 px-3">
                  <span class="px-2 py-0.5 rounded text-[10px] font-bold \${badgeColor}">
                    \${l.plan.toUpperCase()}
                  </span>
                </td>
                <td class="py-3 px-3 text-xs text-gray-300">\${l.parcel_name}</td>
                <td class="py-3 px-3 text-xs text-gray-400 truncate max-w-xs">\${l.message || '-'}</td>
                <td class="py-3 px-3 text-xs">
                  \${l.claimed_by ? '<span class="text-emerald-400 font-bold">✅ ' + l.claimed_by + '</span>' : '<span class="text-amber-400">🟡 Pending</span>'}
                </td>
                <td class="py-3 px-3 text-right space-x-1">
                  <button onclick="banAvatar('\${l.avatar_name}')" title="Ban this avatar" class="text-gray-500 hover:text-red-400 p-1 transition">
                    🚫
                  </button>
                  <button onclick="deleteSingleLead(\${l.id})" title="Delete record" class="text-gray-500 hover:text-red-400 p-1 transition">
                    🗑️
                  </button>
                </td>
              </tr>
            \`;
          }).join('');
        }

        // Ban Tablosu (Modal İçi)
        const banTbody = document.getElementById('blacklist-tbody');
        if (globalBlacklist.length === 0) {
          banTbody.innerHTML = '<tr><td colspan="3" class="py-6 text-center text-gray-500">No active bans recorded.</td></tr>';
        } else {
          banTbody.innerHTML = globalBlacklist.map(b => \`
            <tr class="hover:bg-white/[0.02]">
              <td class="py-2.5 px-2 font-bold text-red-300">\${b.target}</td>
              <td class="py-2.5 px-2 text-gray-500">\${new Date(b.banned_at).toLocaleDateString()}</td>
              <td class="py-2.5 px-2 text-right">
                <button onclick="unbanAvatar('\${b.target}')" class="bg-green-500/20 hover:bg-green-500/40 text-green-300 border border-green-500/30 px-3 py-1 rounded text-[11px] font-semibold transition">
                  Unban & Restore
                </button>
              </td>
            </tr>
          \`).join('');
        }

        renderChat();
      } catch (e) {}
    }

    // BAN VE UNBAN İŞLEMLERİ
    async function banAvatar(target) {
      if (!confirm(\`Are you sure you want to PERMANENTLY BAN \${target} from Landr?\`)) return;
      await fetch('/api/admin/blacklist/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ target: target })
      });
      alert(\`\${target} has been blacklisted!\`);
      loadStats();
    }

    async function unbanAvatar(target) {
      if (!confirm(\`Remove ban for \${target}?\`)) return;
      await fetch('/api/admin/blacklist/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ target: target })
      });
      loadStats();
    }

    async function submitManualBan() {
      const input = document.getElementById('ban-target');
      const val = input.value.trim();
      if (!val) return alert('Please enter avatar name or UUID');
      await banAvatar(val);
      input.value = '';
    }

    // CHECKBOX VE SİLME FONKSİYONLARI
    function toggleSelectLead(id) {
      if (selectedLeadIds.has(id)) selectedLeadIds.delete(id);
      else selectedLeadIds.add(id);
      updateDeleteBtn();
    }

    function toggleSelectAll() {
      const isCheckAll = document.getElementById('select-all-cb').checked;
      if (isCheckAll) globalLeads.forEach(l => selectedLeadIds.add(l.id));
      else selectedLeadIds.clear();
      document.querySelectorAll('.lead-cb').forEach(cb => cb.checked = isCheckAll);
      updateDeleteBtn();
    }

    function updateDeleteBtn() {
      const btn = document.getElementById('del-selected-btn');
      const countSpan = document.getElementById('selected-count');
      if (selectedLeadIds.size > 0) {
        countSpan.innerText = selectedLeadIds.size;
        btn.classList.remove('hidden');
      } else {
        btn.classList.add('hidden');
      }
    }

    async function deleteSingleLead(id) {
      if (!confirm('Delete this lead?')) return;
      await fetch('/api/admin/leads/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ ids: [id] })
      });
      selectedLeadIds.delete(id);
      loadStats();
    }

    async function deleteSelectedLeads() {
      if (selectedLeadIds.size === 0) return;
      if (!confirm(\`Delete \${selectedLeadIds.size} selected leads?\`)) return;

      await fetch('/api/admin/leads/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ ids: Array.from(selectedLeadIds) })
      });
      selectedLeadIds.clear();
      updateDeleteBtn();
      loadStats();
    }

    async function clearAllLeads() {
      if (!confirm('Completely clear ALL lead history?')) return;
      await fetch('/api/admin/leads/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ all: true })
      });
      selectedLeadIds.clear();
      updateDeleteBtn();
      loadStats();
    }

    async function extendSubscription(id, days) {
      await fetch('/api/admin/subscribers/' + id + '/extend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ add_days: days })
      });
      loadStats();
    }

    async function toggleSuspend(id) {
      if (!confirm('Change subscription status?')) return;
      await fetch('/api/admin/subscribers/' + id + '/suspend', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token }
      });
      loadStats();
    }

    async function sendBroadcast() {
      const title = document.getElementById('bc-title').value;
      const message = document.getElementById('bc-msg').value;
      const banner_url = document.getElementById('bc-banner').value;
      if (!title || !message) return alert('Title and message are required!');

      const res = await fetch('/api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ title, message, banner_url })
      });
      const data = await res.json();
      if (res.ok) {
        const stat = document.getElementById('bc-status');
        stat.innerText = '✅ ' + data.message;
        stat.classList.remove('hidden');
        setTimeout(() => { stat.classList.add('hidden'); toggleBroadcastModal(); }, 3000);
      } else { alert(data.error || 'Failed to broadcast'); }
    }

    function renderChat() {
      const chatBox = document.getElementById('discord-chat');
      const selectedServer = document.getElementById('server-filter').value;
      const filtered = selectedServer === 'ALL' ? allMessages : allMessages.filter(m => m.server_name === selectedServer);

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
  const isBronze = (plan.toLowerCase() === 'bronze');

  const newLeadEntry = {
    id: leadHistory.length > 0 ? Math.max(...leadHistory.map(l => l.id || 0)) + 1 : 1,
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
  saveData();

  console.log(`[LEAD ALERT] [${plan.toUpperCase()}] ${avatar_name} -> ${parcel.sim_name}`);

  let botSentStatus = { channel: false, dm: false, errors: [] };

  if (discordClient.isReady()) {
    let embedColor = 0xC0C0C0; 
    if (isGold) embedColor = 0xFFD700; 
    if (isBronze) embedColor = 0xCD7F32; 

    const parcelSlurl = slurl || `http://maps.secondlife.com/secondlife/${encodeURIComponent(parcel.sim_name)}/${parcel.coords.x}/${parcel.coords.y}/${parcel.coords.z}`;
    const profileUrl = avatar_key ? `https://my.secondlife.com/${encodeURIComponent(avatar_name.replace(' ', '.'))}` : null;

    const leadEmbed = new EmbedBuilder()
      .setColor(embedColor)
      .setTitle(`🏡 [${plan.toUpperCase()}] New Customer Inquiry`)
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

    if (!isBronze) {
      actionRow.addComponents(
        new ButtonBuilder().setCustomId('claim_lead').setLabel('Claim Lead 🙋‍♂️').setStyle(ButtonStyle.Primary)
      );
    }

    if (channel_id) {
      try {
        const channel = await discordClient.channels.fetch(channel_id);
        if (channel && channel.isTextBased()) {
          const sentMsg = await channel.send({ embeds: [leadEmbed], components: [actionRow] });
          newLeadEntry.message_id = sentMsg.id;
          saveData();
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
  console.log(`  LANDR PERSISTENT SAAS & BAN ENGINE ONLINE!`);
  console.log(`  Port: ${PORT}`);
  console.log(`========================================`);
});
