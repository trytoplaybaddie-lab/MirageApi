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

## 7. Deploy ขึ้น Render จาก GitHub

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
