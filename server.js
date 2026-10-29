const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// =========================================================================
// GEÇİCİ VERİ TABANI (Prototip & Canlı Test İçin)
// İleride doğrudan Supabase / PostgreSQL'e bağlanacak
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

// 1. Sağlık Kontrolü (Sunucu Ayakta mı?)
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'Landr Core API v1.0', timestamp: new Date() });
});

// 2. HUD İlanları Listeleme
app.get('/api/parcels', (req, res) => {
  // İleride filtreleme (min_prims, max_price vb.) burada yapılacak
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

// 4. Discord Bildirimi (Contact Agent / Lead Generation)
app.post('/api/inquire', async (req, res) => {
  const { avatar_name, avatar_key, parcel_id, message, webhook_url } = req.body;

  const parcel = parcels.find(p => p.id === parseInt(parcel_id)) || parcels[0];

  console.log(`[LEAD ALERT] ${avatar_name} şu parselle ilgileniyor: ${parcel.sim_name} (Lot #${parcel.lot_number})`);

  // Eğer gerçek bir Discord Webhook URL verilmişse Discord'a fırlat
  if (webhook_url && webhook_url.startsWith('https://discord.com/api/webhooks/')) {
    try {
      const discordPayload = {
        embeds: [{
          title: "🔥 YENİ MÜŞTERİ TALEBİ (LANDR LEAD)",
          color: 0x00FF88, // Neon yeşil
          fields: [
            { name: "İlgilenen Avatar", value: `**${avatar_name}**`, inline: true },
            { name: "Sim / Parsel", value: `${parcel.sim_name} (Lot #${parcel.lot_number})`, inline: true },
            { name: "Boyut & Prim", value: `${parcel.size_sqm}m² | ${parcel.prims} Prims`, inline: true },
            { name: "Haftalık Kira", value: `${parcel.weekly_price} L$ (${parcel.discount_tag || 'Normal'})`, inline: true },
            { name: "Müşteri Notu", value: message || "Yetkiliyle görüşmek istiyor.", inline: false }
          ],
          footer: { text: "Landr Real Estate Network • Anlık Bildirim" },
          timestamp: new Date()
        }]
      };

      await fetch(webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(discordPayload)
      });
      console.log("[DISCORD] Webhook başarıyla gönderildi!");
    } catch (err) {
      console.error("[DISCORD HATA]", err);
    }
  }

  res.json({
    success: true,
    message: "Talebiniz emlakçıya ve Discord ekibine başarıyla iletildi!"
  });
});

// 5. Wishlist Ekleme & Paylaşma (Gift-Pay Desteği)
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
  console.log(`  LANDR CORE API AYAKTA! PORT: ${PORT}`);
  console.log(`  Health Check: http://localhost:${PORT}/api/health`);
  console.log(`  Parcels API:  http://localhost:${PORT}/api/parcels`);
  console.log(`========================================`);
});
