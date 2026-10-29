const express = require('express');
const cors = require('cors');
const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');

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

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
if (DISCORD_BOT_TOKEN) {
  discordClient.login(DISCORD_BOT_TOKEN).catch(err => {
    console.error('⚠️ [DISCORD BOT LOGIN ERROR]:', err.message);
  });
} else {
  console.warn('⚠️ DISCORD_BOT_TOKEN environment variable is not defined!');
}

// =========================================================================
// MOCK DATABASE (Parcels & Listings)
// =========================================================================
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
    coords: { x: 128, y: 128, z: 25 },
    banner_url: "https://i.imgur.com/example_whimsical.png"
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
    coords: { x: 64, y: 64, z: 22 },
    banner_url: "https://i.imgur.com/example_brunswick.png"
  }
];

let userWishlists = {};

// =========================================================================
// API ENDPOINTS
// =========================================================================

// 1. Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Landr Core API & Discord Bot v1.0',
    botOnline: discordClient.isReady(),
    timestamp: new Date()
  });
});

// 2. HUD Listings
app.get('/api/parcels', (req, res) => {
  res.json({
    success: true,
    total: parcels.length,
    data: parcels
  });
});

// 3. Single Parcel Detail
app.get('/api/parcels/:id', (req, res) => {
  const parcel = parcels.find(p => p.id === parseInt(req.params.id));
  if (!parcel) {
    return res.status(404).json({ success: false, message: "Parcel not found." });
  }
  res.json({ success: true, data: parcel });
});

// 4. Discord Lead Notification (Silver & Gold VIP Tiers)
app.post('/api/inquire', async (req, res) => {
  const {
    avatar_name,
    avatar_key,
    parcel_id,
    message,
    plan = 'silver',              // 'silver' or 'gold'
    channel_id,                   // Discord Sales Channel ID
    landlord_discord_id,          // Gold Tier: Landlord Discord User ID for DM
    slurl,                        // In-world location link
    webhook_url                   // Legacy Webhook fallback
  } = req.body;

  const parcel = parcels.find(p => p.id === parseInt(parcel_id)) || parcels[0];
  const isGold = (plan.toLowerCase() === 'gold');

  console.log(`[LEAD ALERT] [${plan.toUpperCase()}] ${avatar_name} -> ${parcel.sim_name} (Lot #${parcel.lot_number})`);

  let botSentStatus = { channel: false, dm: false, errors: [] };

  if (discordClient.isReady()) {
    const embedColor = isGold ? 0xFFD700 : 0xC0C0C0; // Gold or Silver
    
    // Slurl oluştur (yoksa coords'tan üret)
    const parcelSlurl = slurl || `http://maps.secondlife.com/secondlife/${encodeURIComponent(parcel.sim_name)}/${parcel.coords.x}/${parcel.coords.y}/${parcel.coords.z}`;

    const leadEmbed = new EmbedBuilder()
      .setColor(embedColor)
      .setTitle(`🏡 ${isGold ? '⚡ [VIP GOLD]' : '✨ [SILVER]'} New Customer Inquiry`)
      .setDescription(`A resident in Second Life has requested information about **${parcel.sim_name}**!`)
      .addFields(
        { name: "👤 Resident Name", value: `\`${avatar_name}\`\n*(UUID: ${avatar_key || 'Unknown'})*`, inline: true },
        { name: "📍 Region / Parcel", value: `${parcel.sim_name} (Lot #${parcel.lot_number})`, inline: true },
        { name: "📐 Size & Prims", value: `${parcel.size_sqm.toLocaleString()} m² • ${parcel.prims} Prims`, inline: true },
        { name: "💰 Weekly Rent", value: `L$ ${parcel.weekly_price.toLocaleString()} (${parcel.discount_tag || 'Standard'})`, inline: true },
        { name: "🔗 Teleport Link", value: `[Visit Parcel in Second Life](${parcelSlurl})`, inline: true },
        { name: "📝 Resident Message", value: message || "Requested contact via Landr HUD.", inline: false }
      )
      .setFooter({ text: "Landr Real Estate Network • Automated Lead Delivery" })
      .setTimestamp();

    // 1. Send to Channel (Silver & Gold)
    if (channel_id) {
      try {
        const channel = await discordClient.channels.fetch(channel_id);
        if (channel && channel.isTextBased()) {
          await channel.send({ embeds: [leadEmbed] });
          botSentStatus.channel = true;
          console.log(`[DISCORD BOT] Lead sent to channel #${channel.name}`);
        }
      } catch (err) {
        console.error(`[DISCORD BOT CHANNEL ERROR]: ${err.message}`);
        botSentStatus.errors.push(`Channel: ${err.message}`);
      }
    }

    // 2. Send Direct Message to Landlord (Gold VIP Tier Only)
    if (isGold && landlord_discord_id) {
      try {
        const user = await discordClient.users.fetch(landlord_discord_id);
        if (user) {
          await user.send({
            content: `⚡ **VIP INSTANT LEAD:** **${avatar_name}** just submitted an inquiry for **${parcel.sim_name}**!`,
            embeds: [leadEmbed]
          });
          botSentStatus.dm = true;
          console.log(`[DISCORD BOT DM] DM sent to ${user.tag}`);
        }
      } catch (err) {
        console.error(`[DISCORD BOT DM ERROR]: ${err.message}`);
        botSentStatus.errors.push(`DM: ${err.message}`);
      }
    }
  }

  // Legacy Webhook fallback
  if (webhook_url && webhook_url.startsWith('https://discord.com/api/webhooks/')) {
    try {
      await fetch(webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `[Legacy Webhook] New lead from: ${avatar_name}` })
      });
    } catch (e) {}
  }

  res.json({
    success: true,
    message: isGold 
      ? "Inquiry sent to Discord channel and landlord via direct message!" 
      : "Inquiry sent to Discord channel successfully!",
    delivery: botSentStatus
  });
});

// 5. Wishlist
app.post('/api/wishlist', (req, res) => {
  const { user_avatar, parcel_id } = req.body;
  if (!userWishlists[user_avatar]) {
    userWishlists[user_avatar] = [];
  }
  
  if (!userWishlists[user_avatar].includes(parcel_id)) {
    userWishlists[user_avatar].push(parcel_id);
  }

  res.json({
    success: true,
    message: "Parcel added to wishlist!",
    wishlist: userWishlists[user_avatar]
  });
});

// Start Server
app.listen(PORT, () => {
  console.log(`========================================`);
  console.log(`  LANDR CORE API & DISCORD BOT ONLINE!`);
  console.log(`  Port: ${PORT}`);
  console.log(`========================================`);
});
