# JUST EGO · Just connect. Just send.
Fayl uzatishga ixtisoslashgan, o‘zi boshqariladigan messenjer. Native Windows EXE emas, kompyuter va telefon brauzerlarida ishlovchi PWA.

## Windows: ishga tushirish
1. ZIP arxivni papkaga ajrating.
2. Node.js 24 LTS (24.8 yoki yangiroq) mavjudligini `node -v` orqali tekshiring. [Rasmiy yuklash](https://nodejs.org/).
3. `START.bat` ni ikki marta bosing. Runtime kutubxonalari ZIPga kiradi, shuning uchun Node o‘rnatilgan bo‘lsa odatda internet talab qilinmaydi. Agar node_modules o‘chirilgan bo‘lsa npm orqali yuklanadi. Tayyor frontend dist/ da mavjud.
4. Brauzerda http://127.0.0.1:8787/ ochiladi. Brauzer server tayyor bo‘lgach ochiladi.
5. Birinchi ro‘yxatdan o‘tgan foydalanuvchi administrator bo‘ladi. Ikkinchi hisobni inkognito yoki alohida brauzer profilida oching. Birinchi hisobni ro‘yxatdan o‘tkazmaguncha dasturni tarmoqqa chiqarmang.

Linux/macOS: Node 24 bilan `./START.sh`. Ishlab chiqish: `npm ci`, `npm run build`, `npm start`. Server porti 8787. Ma’lumotlar data/ papkasida. 
`npm test` real server bilan API testni bajaradi. 1 GiB test uchun Linuxda `TEST_MIB=1024 npm test` (bo‘sh disk kerak). Windows PowerShell: `$env:TEST_MIB=1024; npm test`. 10 GiB test uchun alohida bo‘sh disk katalogini `TEST_DATA_PARENT` ga ko‘rsating. Browser testi uchun Python Playwright va Chromium o‘rnatilgan bo‘lishi kerak; alohida test serverda `python tests/browser.py` ishlating; `CHROMIUM_PATH` ixtiyoriy.

## Imkoniyatlar
- Ro‘yxatdan o‘tish, login, shaxsiy va 30 tagacha boshqa a’zoli guruh chatlari.
- WebSocket real vaqtli xabarlar va typing; qayta ulanish, o‘qilgan/yetkazilgan holati; tahrirlash, reply, o‘chirish, emoji, qidiruv, navbat.
- Juda katta fayllar: 20 GiB konfiguratsiya boshlang‘ich yuqori chegarasi; 50 GiB foydalanuvchi kvotasi; haqiqiy limit disk va serverga bog‘liq. Har qanday kengaytma ma’lumot sifatida qabul qilinadi, bajarilmaydi.
- 8 MiB qismli offset protokoli. Har qism diskda fsync bo‘lgandan keyin DB offset commit qilinadi. Sun’iy uzilishdan keyin avvalgi qism qayta yuklanmaydi. Yakunda server ham, brauzer ham SHA-256 hisoblaydi. So‘rov takrorlansa offset tekshiriladi. Bir vaqtning o‘zida ko‘p fayl tanlash mumkin; barqarorlik uchun navbat bilan uzatiladi. Uzatmani pauza/bekor qilish, brauzer yopilganda qayta ochib avvalgi aynan o‘sha faylni qayta tanlash.
- Saqlangan faylni HTTP Range orqali qisman yuklab olish; brauzer/download manager davom ettirishni qo‘llashi kerak.
- 24 MiB gacha mos media uchun foydalanuvchi bosganda oldindan ko‘rish (rasm, video, audio, PDF birinchi bet). Bajariladigan fayl, SVG, HTML va noma’lum format faqat yuklab olinadi.
- Administrator: disk, faol uzatmalar, limit va kvota, foydalanuvchi ro‘yxati va bloklash/ochish, audit va 7 kundan eski tugallanmagan uzatmalarni tasdiq bilan tozalash.
- O‘zbek, rus, ingliz tillaridagi asosiy navigatsiya; ba’zi xato, texnik va ma’muriy matnlar o‘zbekcha qolgan.
- Dark/light va moslashuvchan mobil interfeys. App shell oflayn keshlanadi, mavjud sessiyada yuborilmagan matn navbati lokal brauzerda saqlanadi. Brauzer to‘liq yopilgandan keyin avvalgi xabarlarni serverga ulanishsiz ko‘rish kafolatlanmaydi.

## LAN va tashqi ulanish
Default faqat 127.0.0.1; bu xavfsiz lokal ishlab chiqish rejimi, boshqa kompyuter kira olmaydi. Ikki fizik qurilmada ishlatish uchun server kompyuterga ishonchli TLS sertifikat, tarmoq va firewall sozlamalari kerak. `.env.example` ni `.env` sifatida nusxalang, HOST, TLS_CERT/TLS_KEY va taklif kodini sozlang, so‘ng `node --env-file=.env server.mjs`. Boshqa qurilmalar ishonadigan, hostname/IP mos keladigan sertifikat tanlang; sertifikat ogohlantirishini chetlab o‘tmang.
Internet uchun HTTPS reverse proxy (WebSocket upgrade, 8 MiB dan yuqori body limit, uzoq timeout), `PUBLIC_ORIGIN`, `SECURE_COOKIE=yes`, taklif kodi, disk zaxira, monitoring va firewall kerak. Xom HTTP portni ommaga ochmang. `docker compose up --build` faqat lokal loopback portga chiqadi. Birinchi admin xavfsiz lokal rejimda yaratilishi kerak. VPS/PaaS disk kvotasi va maksimal body limitini oldindan tekshiring. Bu paket bilan real hosting deploy qilinmagan.

## Xavfsizlik chegaralari
Argon2id (64 MiB RAM, 3 pass), tasodifiy, DBda xeshlangan HttpOnly SameSite sessiya tokenlari, suhbat a'zoligi, server tomonidagi fayl ruxsati, disk kvotasi, origin tekshiruvi, login rate-limit, CSP, parametrli SQLite, tasodifiy blob nomlari. SHA-256 faqat yaxlitlikni bildiradi, fayl zararli emasligini isbotlamaydi.
E2EE mavjud emas. Server operatori ma’lumotlarga texnik kirishi mumkin. Avtomatik antivirus skaneri va doimiy audit alerti mavjud emas; ommaga joylashdan oldin izolyatsiyalangan antivirus/quarantine xizmati, abuse nazorati, retention va mustaqil security audit qo‘shish kerak. Fayllarni avtomatik ochmang. Login/parollarni bir-biriga bermang. 
Protokol tus bilan mos emas: bu sinovdan o‘tgan maxsus, ketma-ket 8 MiB offset protokoli. SQLite, lokal disk bir server uchun. S3 va PostgreSQL adapterlari kelajakdagi kengaytirish, bu versiyada amalga oshirilmagan. Yagona server protsessi (worker yoki cluster ishlatilmasin). 
Zaxira: serverni to‘xtating, `node backup.mjs --server-stopped`. Backup papkasi maxfiy; uni tashqi shifrlangan saqlagichda saqlang. Tiklash: serverni to‘xtatib amaldagi data/ nusxasini alohida saqlang, so‘ng tekshirilgan backup nusxasini data/ sifatida joylashtiring.

## Tuzilma
- src/main.jsx, src/style.css — React UI (JavaScript/JSX; TypeScript migratsiya kelajakda)
- public/ — logo, PWA manifest va service worker
- server.mjs — Fastify, SQLite, WebSocket, session va streaming upload
- dist/ — tayyor frontend
- tests/ — haqiqiy API va Chromium testlari
- START.bat / START.sh — ishga tushirish
- Dockerfile / docker-compose.yml — lokal container
- TEST_REPORT.md — bajarilgan sinovlar va cheklovlar

Muhim: bu mustaqil boshqariladigan ishlab chiquvchi versiyasi, ommaviy ishlab chiqarish muhitiga mustaqil xavfsizlik tekshiruvisiz chiqarilmasin.

## Render bepul preview
Bepul Render diski vaqtinchalik: uyqu, restart yoki deploy natijasida hisoblar, xabarlar va fayllar yo'qoladi. Render preview rejimida hamma oddiy foydalanuvchilar kodsiz ro'yxatdan o'tadi (50 ta hisobgacha); birinchi administrator avtomatik berilmaydi, faqat mavjud administrator kodi bilan bir marta ochiladi. Fayl maksimal 100 MiB, foydalanuvchi kvotasi 300 MiB, umumiy kvota 1 GiB. Administrator kodini faqat Render Environment panelida saqlang; GitHubga yozmang. Faqat sinov fayllaridan foydalaning. Doimiy 20 GiB ishlatish uchun pullik disk yoki alohida object storage bilan integratsiya va xavfsizlik auditi kerak.


## Media va akademiya rejimi (v1.1)
- Ovozli va video xabar: mikrofon/kamera faqat foydalanuvchi Start tugmasini bosganda brauzer ruxsati bilan ochiladi. 60 soniya / 20 MiB. To'xtatish, ko'rib chiqish, qayta yozish, bekor qilish va yuborish. Yozuvlar avvalgi SHA-256 va uzilishni tiklaydigan fayl protokoli orqali uzatiladi.
- 96 ta vizual emoji-stiker, 6 toifa; xabar sifatida saqlanadi; offline navbat bilan ishlaydi.
- Administrator paneli: umumiy statistika, hisoblar, admin roli berish/bekor qilish, bloklash/ochish, ismni yangilash, sessiyani yopish, yangi ro'yxatdan o'tish/xabar/uzatma tugmalarini boshqarish, kvota, faol uzatmani bekor qilish, audit. O'z admin rolini bekor qilish va oxirgi faol administratorni olib tashlash himoyalangan.
- O'quv guruhi yaratishda Ustoz nazorati belgilansa, administrator ko'rinadigan ishtirokchi sifatida qo'shilishi va tartibni nazorat qilishi mumkin. Ustozning xabari uning haqiqiy nomi bilan chiqadi; moderatsiya qilingan xabar belgilanadi. Shaxsiy chatlar admin uchun ham a'zolik tekshiruvi bilan yopiq.
- Parollar xeshlangan; administrator parol yoki xeshni ko'rmaydi, boshqa shaxs nomidan yozmaydi. Foydalanuvchi joriy parolini bilgan holda parolini almashtirishi mumkin; sessiyalari bekor qilinadi. Unutilgan parolni verified recovery channel orqali tiklash keyingi bosqich.
- Preview administrator kodi faqat birinchi administrator huquqini olish uchun: Sozlamalar -> Administrator kodi. Agar admin allaqachon mavjud bo'lsa, u kerakli ustoz hisobiga admin rolini beradi. Oddiy signup kodsiz.
- Academy test: node --test tests/academy.test.mjs. Browser test: python tests/media-browser.py (Windows Chrome + Python Playwright). Browser test sun'iy kamera/mikrofon va vaqtinchalik lokal ma'lumotlar bilan; haqiqiy foydalanuvchi qurilmalarini ishlatmaydi.
