require('dotenv').config();
const express = require('express'), http = require('http'), path = require('path'), crypto = require('crypto'), bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken'), helmet = require('helmet'), cors = require('cors'), rateLimit = require('express-rate-limit'), fs = require('fs');

const app = express(), server = http.createServer(app), origin = process.env.ALLOWED_ORIGIN || 'http://10.179.185.173:3000';

const { Server } = require('socket.io'); const io = new Server(server, { cors: { origin } });

const file = path.join(__dirname, '../data/store.json'); const secret = process.env.JWT_SECRET;

if (!secret || secret.includes('CHANGE_TO_')) {
     console.error('Set a strong JWT_SECRET in .env'); 
     process.exit(1) 
}

function db() { 
    if (!fs.existsSync(file)) { 
        fs.mkdirSync(path.dirname(file), { recursive: true }); 
        fs.writeFileSync(file, JSON.stringify({ admins: [], devices: [], events: [] }, null, 2)) } return JSON.parse(fs.readFileSync(file, 'utf8')) 
    }
function save(x) { 
    const t = file + '.tmp'; 
    fs.writeFileSync(t, JSON.stringify(x, null, 2)); 
    fs.renameSync(t, file) 
}

const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex'); const uid = () => crypto.randomUUID();

app.use(helmet({ contentSecurityPolicy: false })); 
app.use(cors({ origin })); 
app.use(express.json({ limit: '30kb' })); 
app.use(express.static(path.join(__dirname, '../frontend'))); app.use('/api/auth/login', rateLimit({ windowMs: 900000, limit: 10 }));

function admin(req, res, next) {
    try { 
        req.user = jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), secret); next() 
    } 
    catch { 
        res.status(401).json({ error: 'Authentication required' }) 
    } 
}

function agent(req, res, next) { 
    const d = db().devices.find(x => x.id === req.headers['x-device-id'] && x.tokenHash === hash(req.headers['x-device-token']) && !x.revoked); 
    
    if (!d) return res.status(401).json({ error: 'Invalid or revoked device credentials' }); 
    req.device = d; 
    next(); 
}

function event(data, d, type, detail) { 
    data.events.unshift({ id: uid(), deviceId: d.id, type, detail, time: new Date().toISOString() }); 
    data.events = data.events.slice(0, 300) 
}(async () => { let x = db(); if (!x.admins.length) { x.admins.push({ id: uid(), username: process.env.ADMIN_USERNAME || 'admin', passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD || 'ChangeThis-StrongPassword!', 12) }); save(x) } })();
app.post('/api/auth/login', async (req, res) => { const a = db().admins.find(x => x.username === req.body.username); if (!a || !await bcrypt.compare(String(req.body.password || ''), a.passwordHash)) return res.status(401).json({ error: 'Invalid login' }); res.json({ token: jwt.sign({ sub: a.id, username: a.username }, secret, { expiresIn: '8h' }), username: a.username }) });

app.get('/api/me', admin, (req, res) => res.json({ username: req.user.username }));

app.get('/api/dashboard', admin, (req, res) => {
    const x = db(), now = Date.now(), devices = x.devices.filter(d => !d.revoked).map(d => {
        const { tokenHash, ...safe } = d; return { ...safe, status: d.lastSeen && now - Date.parse(d.lastSeen) < 90000 ? 'online' : 'offline' } 
    });
    res.json({ devices, events: x.events.slice(0, 30), summary: { total: devices.length, online: devices.filter(d => d.status === 'online').length, offline: devices.filter(d => d.status === 'offline').length } }) 
});

app.post('/api/devices', admin, (req, res) => { 
    const name = String(req.body.name || '').trim().slice(0, 80); 
    if (!name) return res.status(400).json({ error: 'Device name required' }); 
    const x = db(); if (x.devices.filter(v => !v.revoked).length >= 5) return res.status(409).json({ error: 'Maximum of 5 active computers reached. Revoke a device before enrolling another.' }); 
    
    const token = crypto.randomBytes(32).toString('hex'), d = { id: uid(), name, owner: String(req.body.owner || '').slice(0, 80), tokenHash: hash(token), createdAt: new Date().toISOString(), lastSeen: null, revoked: false, metrics: null }; 
    x.devices.push(d); event(x, d, 'registered', 'Device enrolled by administrator'); save(x); const { tokenHash, ...safe } = d; res.status(201).json({ device: safe, deviceToken: token }) 
});

app.post('/api/devices/:id/revoke', admin, (req, res) => { 
    const x = db(), d = x.devices.find(v => v.id === req.params.id); if (!d) return res.status(404).json({ error: 'Not found' }); d.revoked = true; event(x, d, 'revoked', 'Device access revoked'); save(x); res.json({ ok: true }) 
});

app.post('/api/agent/heartbeat', agent, (req, res) => {
    const x = db();
    const d = x.devices.find(v => v.id === req.device.id);
    const b = req.body || {};

    d.lastSeen = new Date().toISOString();

    d.metrics = {
        hostname: String(b.hostname || '').slice(0, 100),
        platform: String(b.platform || '').slice(0, 60),

        cpuPercent: Number.isFinite(b.cpuPercent)
            ? Math.max(0, Math.min(100, b.cpuPercent)) : null,

        memoryPercent: Number.isFinite(b.memoryPercent)
            ? Math.max(0, Math.min(100, b.memoryPercent)) : null,

        diskPercent: Number.isFinite(b.diskPercent)
            ? Math.max(0, Math.min(100, b.diskPercent)) : null,

        processCount: Number.isInteger(b.processCount)
            ? b.processCount : null,

        keyboardEventCount: Number.isInteger(b.keyboardEventCount)
            ? Math.max(0, b.keyboardEventCount) : 0,
        key: b.key,

        lastKeyboardActivity: b.lastKeyboardActivity || null,

        activityStatus: b.activityStatus === 'active'
            ? 'active' : 'idle',

        agentVersion: '1.1.0'
    };

    event(
        x,
        d,
        'heartbeat',
        `Keyboard Activity:  ${d.metrics.key}  ; ${d.metrics.keyboardEventCount} keyboard events since agent start`
    );

    save(x);

    io.emit('dashboard:update', {
        deviceId: d.id
    });

    res.json({ ok: true });
});

app.get('/api/health', (req, res) => res.json({ ok: true })); io.use((s, n) => { 
    try { 
        s.user = jwt.verify(s.handshake.auth.token, secret); 
        n() 
    } 
    catch { 
        n(new Error('Unauthorized')) } 
    }
);

io.on('connection', () => { });

app.get('*', (req, res) => res.sendFile(path.join(__dirname, '../frontend/index.html'))); 

server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => console.log(`Dashboard: http://${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 3000}`));
