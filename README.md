# Mirage API

Backend API สำหรับ Private Server เขียนด้วย **Node.js + Express + MongoDB** (สำหรับเปิดพัฒนาใน **VS Code**, เก็บบน **GitHub**, และ Deploy บน **Render**)

> ฝั่ง **Launcher + Titanium Proxy** จะแยกเป็นอีกโปรเจกต์หนึ่งใน **Visual Studio 2026**

## โครงสร้างโปรเจกต์

```text
Mirage api/
├── data/
│   ├── serverinfo.example.json       # ตัวอย่างโครงสร้าง serverinfo สำหรับใส่ใน MongoDB
│   ├── static/                       # ไฟล์ static JSON/รูปภาพ (serve ผ่าน /static)
│   │   ├── exprk/
│   │   ├── gacha/
│   │   ├── images/
│   │   ├── inventory/
│   │   │   └── catalog.example.json  # ตัวอย่างรายการไอเท็ม (คัดลอกเป็น catalog.json เพื่อใส่ ID จริง)
│   │   ├── player/
│   │   ├── pots/
│   │   ├── store/
│   │   └── survive/
├── src/
│   ├── config/
│   │   └── db.js                     # ตัวเชื่อมต่อ MongoDB (Mongoose)
│   ├── controllers/
│   │   ├── authController.js         # จัดการ request/response ฝั่ง auth
│   │   ├── matchmakingController.js  # จัดการ request/response ฝั่ง matchmaking
│   │   └── serverInfoController.js   # จัดการ request/response ฝั่ง serverinfo
│   ├── middleware/
│   │   ├── authMiddleware.js         # ตรวจ x-admin-key และสถานะ DB
│   │   └── commonMiddleware.js       # request logger, 404, error handler
│   ├── models/
│   │   ├── MatchSession.js           # Model สำหรับห้องที่จับคู่แล้ว (`matchmaking_matches`)
│   │   ├── MatchTicket.js            # Model สำหรับคิวจับคู่ (`matchmaking_tickets`)
│   │   └── ServerInfo.js             # Model สำหรับ collection `serverinfo`
│   ├── routes/
│   │   ├── authRoutes.js             # Route /api/auth
│   │   ├── matchmakingRoutes.js      # Route /api/matchmaking
│   │   └── serverInfoRoutes.js       # Route /api/serverinfo
│   ├── services/
│   │   ├── authService.js            # Logic ฝั่ง auth (รอปรับตาม schema จาก FModel)
│   │   ├── matchmakingService.js     # Logic คิว + จับคู่ 4v1 + ดึง serverinfo
│   │   └── serverInfoService.js      # Logic จัดการ MongoDB serverinfo
│   ├── utils/
│   │   └── response.js               # Helper ส่ง JSON response มาตรฐาน
│   └── Health.js                     # Handler สำหรับ /health (Render)
├── .env.example                      # ตัวอย่างค่า environment variable
├── .gitignore
├── package.json
├── server.js                         # จุดเริ่มต้นเซิร์ฟเวอร์
└── README.md
```

## 1. ติดตั้ง Node.js (ถ้ายังไม่มีในเครื่อง)

```powershell
winget install OpenJS.NodeJS.LTS
```
ติดตั้งเสร็จแล้วปิดและเปิด VS Code ใหม่ แล้วเช็กด้วย `node -v` และ `npm -v`

## 2. ตั้งค่า MongoDB & `.env`

1. คัดลอก `.env.example` เป็นไฟล์ชื่อ `.env`
2. ใส่ค่า `MONGODB_URI` จาก MongoDB Atlas (หรือ MongoDB ในเครื่อง)
3. ตั้งค่า `ADMIN_API_KEY` เป็นรหัสผ่านยาวๆ สำหรับป้องกัน endpoint ที่แก้ไขข้อมูล (`POST` / `DELETE`)
4. **ห้ามอัปโหลดไฟล์ `.env` ขึ้น GitHub** (อยู่ใน `.gitignore` ให้แล้ว)

## 3. รันบนเครื่อง (VS Code Terminal)

```powershell
npm install
npm run dev
```

ทดสอบเปิดเบราว์เซอร์ที่ `http://localhost:3000/health`

## 4. ตัวอย่างการเพิ่ม `serverinfo` ผ่าน API

```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/serverinfo" `
  -Headers @{ "x-admin-key" = "your-admin-key"; "Content-Type" = "application/json" } `
  -Body '{
    "serverId": "sea-01",
    "name": "Mirage SEA #1",
    "region": "SEA",
    "status": "online",
    "host": "127.0.0.1",
    "port": 7777
  }'
```

## 5. Matchmaking (4v1)

ค่าเริ่มต้นใช้ `survivor` 4 คน + `hunter` 1 คน (ปรับได้ใน `.env` ด้วย `MATCH_SURVIVOR_COUNT` และ `MATCH_HUNTER_COUNT` เช่นตั้งเป็น `1` / `1` ตอนทดสอบ)

- `POST /api/matchmaking/queue` — เข้าคิว (`playerId`, `username`, `role`, `mode`, `region`)
- `GET /api/matchmaking/status/:ticketId` — เช็กสถานะคิว / ห้องที่ได้จับคู่
- `DELETE /api/matchmaking/queue/:ticketId` — ยกเลิกคิว
- `GET /api/matchmaking/matches` — ดูรายการห้องทั้งหมด
- `GET /api/matchmaking/matches/:matchId` — ดูรายละเอียดห้อง
- `PATCH /api/matchmaking/matches/:matchId/status` — เปลี่ยนสถานะห้อง (`ready`, `in_progress`, `ended`, `cancelled`) ต้องส่ง `x-admin-key`

ตัวอย่างเข้าคิว:
```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/matchmaking/queue" `
  -Headers @{ "Content-Type" = "application/json" } `
  -Body '{
    "playerId": "p001",
    "username": "TestSurvivor",
    "role": "survivor",
    "mode": "quickplay",
    "region": "SEA"
  }'
```

## 6. ให้ของทุกคนทั้งหมดแบบฟรี (Free All Items)

ตั้งค่าเริ่มต้นไว้ใน `.env.example` แล้ว:
- `FREE_ALL_ITEMS=true` — ผู้เล่นทุกคนจะได้รับไอเท็มทั้งหมดใน `data/static/inventory/catalog.json` (ถ้ายังไม่มีจะอ่านจาก `catalog.example.json`) ฟรี (`price: 0`, `unlocked: true`)
- `FREE_CONSUMABLE_QUANTITY=999` — จำนวนไอเท็มประเภท `consumable` ที่แจกฟรี

Endpoints:
- `GET /api/getall` — ดึงข้อมูลรวมทั้งหมด (`serverinfo`, `inventory` แบบปลดล็อกฟรีทั้งหมด, `matchmaking` config, และรายชื่อไฟล์ใน `data/static/*`)
- `GET /api/inventory/getall` — ดึงไอเท็มทั้งหมดแบบฟรี (ทั้งแบบรวม `items` และแยกหมวด `grouped`)
- `GET /api/inventory/catalog` — ดูรายการไอเท็มทั้งหมด
- `GET /api/inventory/:playerId` — ดึงของในคลังของผู้เล่น (ปลดล็อกทั้งหมดฟรีอัตโนมัติ)
- `POST /api/inventory/:playerId/unlock-all` — บันทึกปลดล็อกของฟรีทั้งหมดลง MongoDB (`player_inventories`)

> เมื่อได้รายชื่อ ID ตัวละคร / สกิน / perk จาก FModel แล้ว สามารถคัดลอก `data/static/inventory/catalog.example.json` เป็น `data/static/inventory/catalog.json` แล้วใส่ ID จริงได้เลยครับ

## 7. ระบบที่ใช้กับเกมจริง (`/live` และ `/logapi`)

Launcher จะ rewrite โดเมนของเกมมาที่ API นี้ (`http://localhost:5000`) รายการ endpoint ที่เกมเรียกจริงจาก log:

| Endpoint | รายละเอียด |
|---|---|
| `POST /live/player/authen` | Login ด้วย Steam ticket ออก `session_token` / `authToken` / `PlayerSessionID` พร้อม `PlayerBalance` (`Coin`, `Gem`, `Token`) และคลังไอเท็มเริ่มต้น |
| `POST /live/item/listall` | รายการ `shortCode` ของไอเท็มทั้งหมด (3429 รายการ) |
| `POST /live/player/inventory/getAll` | คลังไอเท็มแยกหมวด + ยอดเงินทุก alias |
| `POST /live/productlisting/list`, `/live/store/list`, `/live/store/ghostmarket/list` | รายการสินค้าในร้าน (ฟรีทุกชิ้น) |
| `POST /live/store/productlisting/list/tag` | กรองตาม tag จริงของเกม เช่น `["character","hunter"]`, `["effect","hunter"]`, `["perkhunter"]` |
| `POST /live/lootboxgo/api/banner`, `/live/lootboxgo/api/stat` | Banner และสถิติ Lootbox / Greedy Pot |
| `POST /live/webinflu/user/get`, `/live/store/amulet/list` | ร้าน Amulet / Web Influencer widget |
| `POST /live/player/characterslot/get`, `/live/player/characterslot/edit` | โหลด/บันทึก slot ตัวละคร (hunter/survivor) ลง MongoDB |
| `GET/POST /live/player/save`, `/live/player/data/get`, `/live/player/data/save`, `/live/player/gameplay/save` | **Save Data** เต็มรูปแบบ (slot, เงิน, profile, sticker, playerRecord, immortalData, saveData) บันทึกถาวรใน collection `players` |
| `POST /live/player/playerstat/get`, `/live/player/profile/get|edit`, `/live/player/sticker/get|edit`, `/live/player/curserelic/get` | ข้อมูลผู้เล่น / โปรไฟล์ / สติกเกอร์ / Curse Relic |
| `POST /live/immortal/player/get`, `/live/immortal/player/getmatch`, `/live/immortal/get` | โหมด Immortal |
| `POST /live/exprk/api/table`, `/live/treasure/api/progress/get`, `/live/bonus/api/get_bonus_data`, `/live/mailbox/get` | ตาราง EXP/Perk, Treasure, Bonus, กล่องจดหมาย |
| `POST /live/player/gameplay/checkversion`, `/endgameresult`, `/callback`, `/authenstatus` | เวอร์ชันเซิร์ฟเวอร์ `1.0.6.0` และผลการเล่น |
| `POST /logapi/v1/add/ingame`, `/matchlog`, `/errorlog` | รับ log จากเกม |

### การแก้ปัญหาหลัก
- **เงินเป็น 0 (`coin` / `amulet` / `amethyst`)**: `src/services/currencyService.js` จะแปลงค่า `0`, ติดลบ, `null` หรือค่าที่ไม่ใช่ตัวเลขเป็น `5000` ทุก response และซ่อมเอกสารผู้เล่นใน MongoDB อัตโนมัติตอนเปิดเซิร์ฟเวอร์ / ตอน login / ตอน resolve `session_token` พร้อมส่งครบทุก alias (`Coin`, `Gem`, `Token`, `coin`, `gem`, `token`, `amethyst`, `amulet`, `PlayerBalance`, `LootBoxBalance`)
- **ของ / widget โหลดไม่ครบ**: ใช้ `catalog.json` จริง 3429 รายการ ส่งทั้ง `shortCode` แบบกระชับและหมวดหมู่ทั้งแบบ lowercase และ capitalized (`Backs`, `Characters`, `Skins`, `Perks`, `Items`, ...) ที่ `HSURGameInstance` อ่าน พร้อมรองรับ combined tag (`perkhunter`, `characterhunter`, ...)
- **Save Data**: ทุกครั้งที่เกมส่ง `characterslot/edit`, `data/save`, `gameplay/save` หรือ `endgameresult` ข้อมูลจะถูกบันทึกลง MongoDB และโหลดกลับทาง `characterslot/get` / `player/save` โดยห้ามบันทึกยอดเงิน `0` ทับของเดิม
- **Render ไม่หนัก**: ตัด response ที่ซ้ำซ้อนให้เป็น `shortCode` และแคช JSON ของ `/live/item/listall`, รายการสินค้า และ default inventory ไว้ในหน่วยความจำ (ไม่สร้าง array ใหม่ทุก request) และลบไฟล์ขยะ `.vs/` ออกจากโปรเจกต์

## 8. Deploy ขึ้น Render จาก GitHub

1. Push โฟลเดอร์นี้ขึ้น GitHub repository
2. ใน Render สร้าง **New Web Service** แล้วเชื่อมกับ repo
3. ตั้งค่า:
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
4. เพิ่ม Environment Variables ในแท็บ **Environment**:
   - `MONGODB_URI`
   - `ADMIN_API_KEY`
   - `LOG_REQUESTS` (`true` หรือ `false`)
