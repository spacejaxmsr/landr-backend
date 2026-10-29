const express = require('express');
const cors = require('cors');
const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// =========================================================================
// DISCORD BOT BAŞLATICI (0 TL 7/24 BOT)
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
  console.log(`🤖 Landr Discord Botu aktif edildi: ${discordClient.user.tag}`);
});

// Render.com'daki Environment Variables içerisindeki Token ile giriş yap
const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
if (DISCORD_BOT_TOKEN) {
  discordClient.login(DISCORD_BOT_TOKEN).catch(err => {
    console.error('⚠️ [DISCORD BOT GİRİŞ HATASI]:', err.message);
  });
} else {
  console.warn('⚠️ DISCORD_BOT_TOKEN ortam değişkeni tanımlı değil!');
}

// =========================================================================
// GEÇİCİ VERİ TABANI (Prototip & Canlı Test İçin)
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

// Kullanıcı Wishlist Havuzu
let userWishlists = {};

// =========================================================================
// API ENDPOINTLERİ
// =========================================================================

// 1. Sağlık Kontrolü
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Landr Core API & Discord Bot v1.0',
    botOnline: discordClient.isReady(),
    timestamp: new Date()
  });
});

// 2. HUD İlanları Listeleme
app.get('/api/parcels', (req, res) => {
  res.json({
    success: true,
    total: parcels.length,
    data: parcels
  });
});

// 3. Tekil Parsel Detayı
app.get('/api/parcels/:id', (req, res) => {
  const parcel = parcels.find(p => p.id === parseInt(req.params.id));
  if (!parcel) {
    return res.status(404).json({ success: false, message: "Parsel bulunamadı." });
  }
  res.json({ success: true, data: parcel });
});

// 4. Discord Bildirimi (Silver & Gold VIP Lead Sistemi)
app.post('/api/inquire', async (req, res) => {
  const {
    avatar_name,
    avatar_key,
    parcel_id,
    message,
    plan = 'silver',              // 'silver' veya 'gold'
    channel_id,                   // Bildirim atılacak Discord Kanal ID'si
    landlord_discord_id,          // Gold Paket için DM atılacak kullanıcının Discord ID'si
    webhook_url                   // Eski webhook desteği
  } = req.body;

  const parcel = parcels.find(p => p.id === parseInt(parcel_id)) || parcels[0];
  const isGold = (plan.toLowerCase() === 'gold');

  console.log(`[LEAD ALERT] [${plan.toUpperCase()}] ${avatar_name} -> ${parcel.sim_name} (Lot #${parcel.lot_number})`);

  let botSentStatus = { channel: false, dm: false, errors: [] };

  // DISCORD BOT İLE GÖNDERİM (SILVER & GOLD)
  if (discordClient.isReady()) {
    // Şık Embed Mesajı Tasarımı
    const embedColor = isGold ? 0xFFD700 : 0xC0C0C0; // Gold için Altın Sarısı, Silver için Gümüş
    const leadEmbed = new EmbedBuilder()
      .setColor(embedColor)
      .setTitle(`🏡 ${isGold ? '⚡ [VIP GOLD]' : '✨ [SILVER]'} Yeni Müşteri Talebi`)
      .setDescription(`**${avatar_name}** adlı Second Life kullanıcısı arsanızla ilgileniyor!`)
      .addFields(
        { name: "👤 Müşteri Avatarı", value: `\`${avatar_name}\`\n*(UUID: ${avatar_key || 'Bilinmiyor'})*`, inline: true },
        { name: "📍 Sim / Parsel", value: `${parcel.sim_name} (Lot #${parcel.lot_number})`, inline: true },
        { name: "📐 Boyut & Prim", value: `${parcel.size_sqm} m² • ${parcel.prims} Prim`, inline: true },
        { name: "💰 Haftalık Kira", value: `${parcel.weekly_price} L$ (${parcel.discount_tag || 'Normal'})`, inline: true },
        { name: "🎯 Konum (Koordinat)", value: `<${parcel.coords.x}, ${parcel.coords.y}, ${parcel.coords.z}>`, inline: true },
        { name: "📝 Müşteri Notu", value: message || "İletişime geçmek istiyor.", inline: false }
      )
      .setFooter({ text: "Landr Real Estate Network • Otomatik Bildirim Sistemi" })
      .setTimestamp();

    // 1. KANALA GÖNDERME (Hem Silver Hem Gold)
    if (channel_id) {
      try {
        const channel = await discordClient.channels.fetch(channel_id);
        if (channel && channel.isTextBased()) {
          await channel.send({ embeds: [leadEmbed] });
          botSentStatus.channel = true;
          console.log(`[DISCORD BOT] Kanal #${channel.name} içerisine mesaj gönderildi.`);
        }
      } catch (err) {
        console.error(`[DISCORD BOT KANAL HATA]: ${err.message}`);
        botSentStatus.errors.push(`Kanal: ${err.message}`);
      }
    }

    // 2. ARSA SAHİBİNE ÖZEL MESAJ (DM) (Sadece Gold VIP Paket)
    if (isGold && landlord_discord_id) {
      try {
        const user = await discordClient.users.fetch(landlord_discord_id);
        if (user) {
          await user.send({
            content: `🔔 **VIP BİLDİRİM:** **${avatar_name}** isimli müşteri **${parcel.sim_name}** arsanız için talep bıraktı!`,
            embeds: [leadEmbed]
          });
          botSentStatus.dm = true;
          console.log(`[DISCORD BOT DM] ${user.tag} kullanıcısına DM iletildi.`);
        }
      } catch (err) {
        console.error(`[DISCORD BOT DM HATA]: ${err.message}`);
        botSentStatus.errors.push(`DM: ${err.message}`);
      }
    }
  }

  // Eski Webhook Desteği (Varsa yedek olarak çalışmaya devam eder)
  if (webhook_url && webhook_url.startsWith('https://discord.com/api/webhooks/')) {
    try {
      await fetch(webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `[Yedek Webhook] Yeni talep: ${avatar_name}` })
      });
    } catch (e) {}
  }

  res.json({
    success: true,
    message: isGold 
      ? "Talebiniz arsa sahibine Discord DM ve satış kanalına başarıyla iletildi!" 
      : "Talebiniz satış kanalına başarıyla iletildi!",
    delivery: botSentStatus
  });
});

// 5. Wishlist Ekleme & Paylaşma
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
    message: "Parsel istek listenize (Wishlist) eklendi!",
    wishlist: userWishlists[user_avatar]
  });
});

// Sunucuyu Başlat
app.listen(PORT, () => {
  console.log(`========================================`);
  console.log(`  LANDR CORE API & DISCORD BOT AYAKTA!`);
  console.log(`  Port: ${PORT}`);
  console.log(`========================================`);
});
