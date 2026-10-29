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
app.use(express.json());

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

let leadHistory = []; // Gelen taleplerin canlı havuzu

// "Claim Lead" Butonu Dinleyicisi
discordClient.on('interactionCreate', async (interaction) => {
  if (!interaction.isButton()) return;

  if (interaction.customId === 'claim_lead') {
    const originalEmbed = interaction.message.embeds[0];
    if (!originalEmbed) return;

    const alreadyClaimed = originalEmbed.fields.some(f => f.name === '📌 Status');
    if (alreadyClaimed) {
      return interaction.reply({ 
        content: '⚠️ This lead has already been claimed by another agent!', 
        ephemeral: true 
      });
    }

    const claimerName = interaction.user.globalName || interaction.user.username;

    // Embed'i yeşile çevir
    const updatedEmbed = EmbedBuilder.from(originalEmbed)
      .setColor(0x00FF88)
      .addFields({ 
        name: '📌 Status', 
        value: `✅ **Claimed by:** <@${interaction.user.id}> (${claimerName})`, 
        inline: false 
      });

    const disabledRow = new ActionRowBuilder().addComponents(
      interaction.message.components[0].components.map(comp => {
        if (comp.customId === 'claim_lead') {
          return ButtonBuilder.from(comp)
            .setLabel(`Claimed by ${claimerName}`)
            .setStyle(ButtonStyle.Success)
            .setDisabled(true);
        }
        return ButtonBuilder.from(comp);
      })
    );

    await interaction.update({ embeds: [updatedEmbed], components: [disabledRow] });
    
    // Panel tablosundaki eşleşen lead'i BUL VE GÜNCELLE
    // Avatar ismini Embed'deki Resident Name alanından çıkarıyoruz:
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
      console.log(`[LEAD CLAIMED IN DB] Avatar: ${matchedLead.avatar_name} -> Claimed by ${claimerName}`);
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
// MOCK DATABASE & HEALTH CHECK
// =========================================================================
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Landr Core API & Discord Bot v1.3',
    botOnline: discordClient.isReady(),
    timestamp: new Date()
  });
});

let parcels = [
  {
    id: 1,
    estate_name: "Victoria Chang Estates",
    sim_name: "Whimsical",
    rating: "Adult",
    lot_number: 1,
    position: "Edge (Waterfront)",
    size_sqm: 8128,
    dimensions: "124 x 120",
    prims: 682,
    weekly_price: 623,
    discount_tag: "10% off!",
    rating_stars: 4.9,
    review_count: 38,
    coords: { x: 128, y: 128, z: 25 }
  },
  {
    id: 2,
    estate_name: "Victoria Chang Estates",
    sim_name: "Brunswick",
    rating: "Adult",
    lot_number: 2,
    position: "NE Corner",
    size_sqm: 4080,
    dimensions: "64 x 64",
    prims: 1369,
    weekly_price: 854,
    discount_tag: "4% off!",
    rating_stars: 5.0,
    review_count: 14,
    coords: { x: 64, y: 64, z: 22 }
  }
];

// =========================================================================
// ADMIN DASHBOARD
// =========================================================================
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "landr195306";

app.get('/api/admin/stats', (req, res) => {
  const auth = req.headers['authorization'];
  if (auth !== `Bearer ${ADMIN_PASSWORD}`) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  res.json({
    botOnline: discordClient.isReady(),
    botTag: discordClient.user?.tag || "Offline",
    ping: discordClient.ws.ping || 0,
    totalParcels: parcels.length,
    totalLeads: leadHistory.length,
    leads: [...leadHistory].reverse().slice(0, 20),
    parcels: parcels
  });
});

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
          <p class="text-xs text-gray-400">Admin Control Panel</p>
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
          <p class="text-sm text-gray-400">Second Life Real Estate & Lead Engine</p>
        </div>
      </div>
      <div class="flex items-center gap-3">
        <span id="bot-badge" class="px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-2 bg-green-500/20 text-green-400 border border-green-500/30">
          <span class="w-2 h-2 rounded-full bg-green-400 animate-pulse"></span>
          Bot Online
        </span>
        <button onclick="logout()" class="px-4 py-1.5 glass hover:bg-red-500/20 text-gray-400 hover:text-red-400 rounded-xl text-xs font-semibold transition">Logout</button>
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Bot Latency</p>
        <h3 id="stat-ping" class="text-2xl font-bold text-white mt-1">-- ms</h3>
        <p class="text-[11px] text-gray-500 mt-1">Discord WebSocket</p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Total Leads Captured</p>
        <h3 id="stat-leads" class="text-2xl font-bold text-yellow-400 mt-1">0</h3>
        <p class="text-[11px] text-gray-500 mt-1">Silver & Gold requests</p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Active Parcels</p>
        <h3 id="stat-parcels" class="text-2xl font-bold text-blue-400 mt-1">2</h3>
        <p class="text-[11px] text-gray-500 mt-1">In-world inventory</p>
      </div>
      <div class="glass p-5 rounded-2xl">
        <p class="text-xs font-semibold text-gray-400 uppercase">Server Status</p>
        <h3 class="text-2xl font-bold text-emerald-400 mt-1">7/24 Active</h3>
        <p class="text-[11px] text-gray-500 mt-1">Cron-job pinged</p>
      </div>
    </div>

    <div class="glass rounded-2xl p-6 mb-8">
      <div class="flex items-center justify-between mb-4">
        <h2 class="text-lg font-bold text-white flex items-center gap-2">
          <span>⚡</span> Recent Lead Inquiries
        </h2>
        <button onclick="loadStats()" class="text-xs text-yellow-400 hover:underline">Refresh Feed</button>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="text-xs uppercase text-gray-400 border-b border-white/5">
            <tr>
              <th class="py-3 px-2">Time</th>
              <th class="py-3 px-2">Avatar</th>
              <th class="py-3 px-2">Tier</th>
              <th class="py-3 px-2">Parcel / Region</th>
              <th class="py-3 px-2">Customer Note</th>
              <th class="py-3 px-2">Agent Status</th>
            </tr>
          </thead>
          <tbody id="leads-tbody" class="divide-y divide-white/5 text-gray-300">
            <tr><td colspan="6" class="py-6 text-center text-gray-500">No leads recorded yet. Try dispatching one below!</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="glass rounded-2xl p-6">
      <h2 class="text-lg font-bold text-white mb-2 flex items-center gap-2">
        <span>🚀</span> Manual Lead Test Dispatcher
      </h2>
      <p class="text-xs text-gray-400 mb-4">Send a simulation lead to your Discord channel and test bot buttons directly.</p>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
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

  <script>
    let token = localStorage.getItem('landr_admin_token') || '';

    if (token) {
      showDashboard();
    }

    async function login() {
      const pass = document.getElementById('pass-input').value;
      try {
        const res = await fetch('/api/admin/stats', {
          headers: { 'Authorization': 'Bearer ' + pass }
        });
        if (res.ok) {
          token = pass;
          localStorage.setItem('landr_admin_token', token);
          showDashboard();
        } else {
          document.getElementById('login-err').classList.remove('hidden');
        }
      } catch (e) {
        alert('Connection error');
      }
    }

    function logout() {
      localStorage.removeItem('landr_admin_token');
      location.reload();
    }

    function showDashboard() {
      document.getElementById('login-modal').classList.add('hidden');
      document.getElementById('dashboard').classList.remove('hidden');
      loadStats();
      setInterval(loadStats, 4000);
    }

    async function loadStats() {
      try {
        const res = await fetch('/api/admin/stats', {
          headers: { 'Authorization': 'Bearer ' + token }
        });
        if (!res.ok) return logout();
        const data = await res.json();

        document.getElementById('stat-ping').innerText = data.ping + ' ms';
        document.getElementById('stat-leads').innerText = data.totalLeads;
        document.getElementById('stat-parcels').innerText = data.totalParcels;

        const tbody = document.getElementById('leads-tbody');
        if (data.leads.length === 0) {
          tbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-gray-500">No leads recorded yet. Try dispatching one below!</td></tr>';
        } else {
          tbody.innerHTML = data.leads.map(l => \`
            <tr class="hover:bg-white/[0.02]">
              <td class="py-3 px-2 text-xs text-gray-400">\${new Date(l.timestamp).toLocaleTimeString()}</td>
              <td class="py-3 px-2 font-semibold text-white">\${l.avatar_name}</td>
              <td class="py-3 px-2">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold \${l.plan === 'gold' ? 'bg-yellow-400/20 text-yellow-300 border border-yellow-400/30' : 'bg-gray-400/20 text-gray-300'}">
                  \${l.plan.toUpperCase()}
                </span>
              </td>
              <td class="py-3 px-2 text-xs text-gray-300">\${l.parcel_name}</td>
              <td class="py-3 px-2 text-xs text-gray-400 truncate max-w-xs">\${l.message || '-'}</td>
              <td class="py-3 px-2 text-xs">
                \${l.claimed_by ? '<span class="text-emerald-400 font-bold">✅ ' + l.claimed_by + '</span>' : '<span class="text-amber-400 animate-pulse">🟡 Pending</span>'}
              </td>
            </tr>
          \`).join('');
        }
      } catch (e) {
        console.error(e);
      }
    }

    async function triggerTestLead(event) {
      const avatar = document.getElementById('test-avatar').value;
      const tier = document.getElementById('test-tier').value;
      const btn = event.target;
      btn.innerText = 'Dispatching...';
      btn.disabled = true;

      try {
        const res = await fetch('/api/inquire', {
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
      } catch (err) {
        alert('Failed to dispatch test lead');
      } finally {
        btn.innerText = 'Dispatch Test Lead';
        btn.disabled = false;
      }
    }
  </script>
</body>
</html>
  `);
});

// =========================================================================
// API ENDPOINTS
// =========================================================================

app.get('/api/parcels', (req, res) => {
  res.json({ success: true, total: parcels.length, data: parcels });
});

app.get('/api/parcels/:id', (req, res) => {
  const parcel = parcels.find(p => p.id === parseInt(req.params.id));
  if (!parcel) return res.status(404).json({ success: false, message: "Parcel not found." });
  res.json({ success: true, data: parcel });
});

app.post('/api/inquire', async (req, res) => {
  const {
    avatar_name,
    avatar_key,
    parcel_id,
    message,
    plan = 'silver',              
    channel_id,                   
    landlord_discord_id,          
    slurl
  } = req.body;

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
  console.log(`  LANDR CORE API, BOT & ADMIN PANEL ONLINE!`);
  console.log(`  Admin URL: http://localhost:${PORT}/admin`);
  console.log(`========================================`);
});
