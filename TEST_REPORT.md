# JUST EGO — sinov hisoboti
Muhit: Linux cloud development; Node.js 24.24.0, Chromium 158 headless, ikkita alohida brauzer konteksti. Windows START.bat mavjud, ammo Windows operatsion tizimida ishga tushirish tekshiruvi hali o'tkazilmagan.

## Asosiy natijalar (2026-12-24)
| Sinov | Natija |
| --- | --- |
| 100 MiB real fayl oqimi, server restart, yuklash yakunida SHA-256 va to'liq download hash | PASS; 2.18 s transfer/restart/hash/download dastlabki sinov |
| 1,024 MiB (1 GiB) xuddi shu jarayon | PASS; 14.20 s |
| 10,240 MiB (10 GiB) xuddi shu jarayon | PASS; 219.70 s |
| 20 GiB konfiguratsiya | Konfiguratsiya mavjud; 20 GiB to'liq end-to-end sinov o'tkazilmadi, muhit diski yetmaydi. |
| Disk yetarli bo'lmaganda uzatmani boshlash | PASS: 10 GiB hajm 4.4 GiB bo'sh /tmp diskda rad etildi; keyin mos diskda sinov muvaffaqiyatli. |
| Browser — ikki alohida account | PASS, xabarlar ikki yo'nalishda |
| Browser — 17 MiB sintetik ISO nomli faylda ikkinchi PATCH so'rovini uzish | PASS, qayta urinish va download baytlari mos |
| Browser — haqiqiy ZIP arxivi, 1.2 MiB | PASS, mobil yuklab olish baytma-bayt mos |
| Browser — oflayn matn navbati | PASS, tarmoq qaytgach qabul qilindi |
| Browser — haqiqiy PDF birinchi sahifasini render qilish | PASS, mobil ekran canvas ko'rildi |
| Shaxsiy/guruh chat, tahrirlash, reply, qayta yuborish dublikatsiyasi | PASS |
| Begona accountning chat/faylga kirishi, kvota/offset, noto'g'ri SHA, CSRF, logout | PASS |
| HTTP Range 206 va attachment header | PASS |
| NPM runtime dependencies audit | NPM audit 0 ta xabar qilingan zaiflik; bu to'liq xavfsizlik auditi emas. |

10 GiB sinovi real diskka 8 MiB qismlar yozdi; dastlabki qismlardan keyin server to'xtatildi va qayta boshlandi. Offset saqlangan, qolgan qismlar yuborilgan, server va mijoz SHA-256 xeshi solishtirilgan, to'liq fayl qayta oqim orqali yuklab olingan. Test sintetik baytlar bilan; real tarmoq tezligiga kafolat bermaydi. 10 GiB test admin foydalanuvchini bloklash qo'shilishidan avval o'tgan, keyingi final versiya 100 MiB test orqali regressiya tekshiriladi.
 
## Tekshirilmagan yoki cheklangan
- Ishlab chiqarish VPS, haqiqiy ikki fizik qurilma, TLS sertifikat konfiguratsiyasi, Docker va Windows launch tekshirilmagan.
- 20 GiB maksimal limit haqiqiy disk bo'sh joyiga bog'liq.
- PDF preview tekshirildi; barcha video/audio kodeklar va barcha rasm formatlari alohida test qilinmagan.
- To'liq TypeScript, tus standarti, S3, PostgreSQL adapter, antivirus, E2EE va native EXE mavjud emas; kengaytirish uchun alohida ish.
- Xotira/CPU uchun to'liq benchmark yo'q. Transfer faylni butunlay RAMga yuklamaydi, 8 MiB qismlar ishlatiladi.
- Mustaqil penetration test va xavfsizlik auditi talab qilinadi.

Final release: production-only runtime bilan 100 MiB regressiya testi (3.00 s), admin bloklash/ochish va sessiya bekor qilish PASS.


## 2026-12-25 — v1.1
- Windows Node 26: 100 MiB regressive upload/restart/download SHA-256, group, membership, authentication: PASS.
- Academy API: supervised class membership, teacher sender identity, ordinary moderation denied, teacher classroom moderation, private conversation no access, admin role grant/revoke, maintenance, own password change: PASS.
- Real local Chrome in two isolated browser contexts: sticker delivered, synthetic browser mic/camera voice and video recording, review, upload, recipient media metadata: PASS. No page errors. Real microphones/cameras not used.
- Vite production build: PASS.
