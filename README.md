# Tactical Upgrade Chess (8-Bit Atari Edition)

React, TypeScript, Tailwind CSS ve `chess.js` kullanılarak geliştirilmiş; **Coin ekonomisi**, **Taktiksel Market güçlendirmeleri**, **16×16 pixel-art taşlar**, **Web Audio API 8-bit ses motoru** ve **Fil'e özel Sniper saldırı animasyonu** içeren yerel 2 kişilik (Pass & Play) satranç web uygulaması.

## Özellikler

- **Standart Satranç Altyapısı (`chess.js`):** Şah, şah mat, pat, rok, en passant ve piyon terfisi.
- **Coin Ekonomisi:** Rakip taşları ele geçirerek Coin kazan (`Piyon +1`, `At/Fil +3`, `Kale +5`, `Vezir +9`).
- **Taktiksel Market (Güçlendirmeler):**
  - **Kalkan (3 Coin):** 1 kez ele geçirilmeyi engeller, kalkan kırılır ve saldıran taş geri seker.
  - **Çift Adım (4 Coin — Piyon / Şah / Kale):** Aynı turda standart hareketini 2 kez üst üste yapabilir.
  - **Zırh Delici (5 Coin — At / Fil / Vezir):** Rakibin Kalkanını yok sayarak taşı doğrudan ele geçirir.
  - **Altın Madeni (2 Coin — Piyon):** Hayatta kaldığı her 2 tam turda `+1 Coin` üretir.
- **Retro 8-Bit Pixel Art & Animasyonlar:**
  - `16×16` `shapeRendering="crispEdges"` özel SVG satranç taşları ve piksel ikonlar.
  - `steps()` zamanlamalı Atari animasyonları (seçili taş zıplaması, ekran sarsıntısı, piksel partiküller, kalkan flaşı, Coin uçuşu).
  - **Fil Sniper Sekansı:** Fil rakip taş alırken lazer nişangahı, namlu alevi, mermi izi (kalkanlı hedefte mavi sekme) ve özel 8-bit tüfek sesi.
- **Web Audio API 8-Bit Ses Motoru (`src/utils/soundEngine.ts`):** Harici ses dosyası olmadan sentezlenen retro efektler ve piksel ses aç/kapat düğmesi.
- **Yapay Zeka Uyumlu Mimari:** Saf reducer (`src/logic/aiAdapter.ts`) ve `ChessAIStrategy` arayüzü ile gelecekte AI bot entegrasyonuna hazır.

## Kurulum & Çalıştırma

```bash
npm install
npm run dev
```

## Testler & Derleme

```bash
npm test
npm run build
```
